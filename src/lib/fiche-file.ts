/**
 * fiche-file.ts — optional `.fiche` binary container.
 *
 * Layout:
 *   [ "FICHE1" (6B) | version (1B) | payloadLength (uint32 BE) | signedPayload ]
 *
 * The signed payload is exactly the bytes that are chunked for QR tiles. The
 * container is not signed separately; the embedded payload carries the issuer
 * key and signature.
 */

import { base45Decode, base45Encode } from './base45';
import { crc16 } from './crc16';

export const FICHE_FILE_MAGIC = 'FICHE1';
export const FICHE_FILE_VERSION = 1;
const HEADER_BYTES = FICHE_FILE_MAGIC.length + 1 + 4;

export class FicheFileError extends Error {
  code = 'FICHE_FILE' as const;
  constructor(message = 'Invalid .fiche container') {
    super(message);
    this.name = 'FicheFileError';
  }
}

function writeUint32BE(value: number): Uint8Array {
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

export function encodeFicheFile(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(HEADER_BYTES + payload.length);
  for (let i = 0; i < FICHE_FILE_MAGIC.length; i++) {
    out[i] = FICHE_FILE_MAGIC.charCodeAt(i);
  }
  out[FICHE_FILE_MAGIC.length] = FICHE_FILE_VERSION;
  out.set(writeUint32BE(payload.length), FICHE_FILE_MAGIC.length + 1);
  out.set(payload, HEADER_BYTES);
  return out;
}

export function isFicheFile(bytes: Uint8Array): boolean {
  if (bytes.length < HEADER_BYTES) return false;
  for (let i = 0; i < FICHE_FILE_MAGIC.length; i++) {
    if (bytes[i] !== FICHE_FILE_MAGIC.charCodeAt(i)) return false;
  }
  return bytes[FICHE_FILE_MAGIC.length] === FICHE_FILE_VERSION;
}

export function decodeFicheFile(bytes: Uint8Array): Uint8Array {
  if (bytes.length < HEADER_BYTES) {
    throw new FicheFileError('File is shorter than the .fiche header');
  }
  for (let i = 0; i < FICHE_FILE_MAGIC.length; i++) {
    if (bytes[i] !== FICHE_FILE_MAGIC.charCodeAt(i)) {
      throw new FicheFileError('Bad .fiche magic; expected FICHE1');
    }
  }
  const version = bytes[FICHE_FILE_MAGIC.length];
  if (version !== FICHE_FILE_VERSION) {
    throw new FicheFileError(`Unsupported .fiche version ${version}`);
  }
  const declared = readUint32BE(bytes, FICHE_FILE_MAGIC.length + 1);
  const actual = bytes.length - HEADER_BYTES;
  if (declared !== actual) {
    throw new FicheFileError(
      `Declared payload length ${declared} does not match file length ${actual}`
    );
  }
  if (declared === 0) {
    throw new FicheFileError('Empty .fiche payload');
  }
  return bytes.slice(HEADER_BYTES);
}

/**
 * Reassemble the signed payload from QR chunk strings.
 * Useful for exporting a `.fiche` file from a Studio EncodeResult.
 */
export function chunksToPayload(chunks: string[]): Uint8Array {
  if (chunks.length === 0) throw new FicheFileError('No chunks supplied');

  const parsed = chunks.map((chunk, index) => {
    let raw: Uint8Array;
    try {
      raw = base45Decode(chunk);
    } catch {
      throw new FicheFileError(`Chunk ${index} is not valid Base45`);
    }
    if (raw.length < 6) throw new FicheFileError(`Chunk ${index} is too short`);
    return { frameIndex: raw[2], totalFrames: raw[3], body: raw.slice(6) };
  });

  const totalFrames = parsed[0].totalFrames;
  if (parsed.some((chunk) => chunk.totalFrames !== totalFrames)) {
    throw new FicheFileError('Chunks declare inconsistent TotalFrames');
  }
  if (parsed.length !== totalFrames) {
    throw new FicheFileError(`Expected ${totalFrames} chunks, got ${parsed.length}`);
  }

  parsed.sort((a, b) => a.frameIndex - b.frameIndex);
  const total = parsed.reduce((sum, chunk) => sum + chunk.body.length, 0);
  const payload = new Uint8Array(total);
  let offset = 0;
  for (const chunk of parsed) {
    payload.set(chunk.body, offset);
    offset += chunk.body.length;
  }
  return payload;
}

/**
 * Re-chunk a signed payload using the same header format as the codec.
 * The FicheID is derived from the payload, so the result is directly decodable.
 */
export async function payloadToChunks(
  payload: Uint8Array,
  hash: (data: Uint8Array) => Promise<Uint8Array>,
  chunkBodySize = 850
): Promise<string[]> {
  if (payload.length < 96) throw new FicheFileError('Payload is shorter than 96 bytes');
  if (!Number.isInteger(chunkBodySize) || chunkBodySize < 1) {
    throw new FicheFileError(`Invalid chunkBodySize ${chunkBodySize}`);
  }

  const digest = await hash(payload);
  if (digest.length < 2) throw new FicheFileError('Hash returned fewer than 2 bytes');
  const ficheId = (digest[0] << 8) | digest[1];
  const slices: Uint8Array[] = [];
  for (let offset = 0; offset < payload.length; offset += chunkBodySize) {
    slices.push(payload.slice(offset, offset + chunkBodySize));
  }
  if (slices.length > 255) {
    throw new FicheFileError(`Payload requires ${slices.length} chunks; maximum is 255`);
  }

  return slices.map((slice, index) => {
    const ficheIdHi = (ficheId >> 8) & 0xff;
    const ficheIdLo = ficheId & 0xff;
    const crcInput = new Uint8Array([
      ficheIdHi,
      ficheIdLo,
      index,
      slices.length,
      ...slice,
    ]);
    const crc = crc16(crcInput);
    const header = new Uint8Array([
      ficheIdHi,
      ficheIdLo,
      index,
      slices.length,
      (crc >> 8) & 0xff,
      crc & 0xff,
    ]);
    const raw = new Uint8Array(6 + slice.length);
    raw.set(header, 0);
    raw.set(slice, 6);
    return base45Encode(raw);
  });
}
