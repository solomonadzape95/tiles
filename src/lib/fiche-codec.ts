/**
 * fiche-codec.ts — Core encode/decode pipeline for TILES QR microfiche.
 *
 * Rules:
 * - Pure module: no browser globals at top level.
 * - Compression, hashing, signing, verification, and key import are injected
 *   via `ops`.
 * - Signed payload v2 is self-contained:
 *     [ issuerPubKey(32B) | signature(64B) | compressedBytes ]
 * - Only imports from ./crc16 and ./base45.
 */

import { crc16 } from './crc16';
import { base45Encode, base45Decode } from './base45';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type FicheType = 'zine' | 'dossier' | 'manual' | 'archive';
export type PageFormat = 'md' | 'svg' | 'json' | 'text' | 'midi';
export type SheetSize = '3x4-A6' | '4x6-A4';
export type TrustState = 'pinned' | 'self-signed' | 'anonymous' | 'tampered' | 'incomplete';
export type TamperReason =
  | 'SIGNATURE'
  | 'ISSUER_MISMATCH'
  | 'FICHE_ID'
  | 'DECOMPRESS'
  | 'PARSE'
  | 'PAYLOAD_TOO_LARGE';

export interface ManifestPage {
  id: string;
  format: PageFormat;
  body: string;
}

export interface Manifest {
  v: 1;
  type: FicheType;
  meta: { title: string; author: string; created: string };
  pages: ManifestPage[];
}

export interface EncodeStats {
  rawBytes: number;
  compressedBytes: number;
  payloadBytes: number;
}

export interface EncodeResult {
  /** Base45-encoded QR strings (6-byte header prepended to each body slice) */
  chunks: string[];
  /** uint16 BE: first 2 bytes of SHA-256 of signed payload */
  ficheId: number;
  totalFrames: number;
  /** hex SHA-256 of signed payload */
  docHash: string;
  /** 64 hex chars (32 raw bytes); all-zero for anonymous */
  issuerPublicKey: string;
  /** first 16 hex chars of SHA-256(issuerPublicKey); null for anonymous */
  issuerFingerprint: string | null;
  anonymous: boolean;
  stats: EncodeStats;
}

export type DecodeVerified = {
  status: 'verified';
  trust: 'self-signed' | 'pinned';
  manifest: Manifest;
  ficheId: number;
  docHash: string;
  issuerFingerprint: string;
};

export type DecodeAnonymous = {
  status: 'anonymous';
  manifest: Manifest;
  ficheId: number;
  docHash: string;
  issuerFingerprint: null;
};

export type DecodeTampered = {
  status: 'tampered';
  reason: TamperReason;
};

export type DecodeIncomplete = {
  status: 'incomplete';
  collected: number;
  total: number;
};

export type DecodeResult =
  | DecodeVerified
  | DecodeAnonymous
  | DecodeTampered
  | DecodeIncomplete;

// ---------------------------------------------------------------------------
// Injectable dependency interfaces
// ---------------------------------------------------------------------------

export interface CryptoOps {
  sign(data: Uint8Array, privateKey: CryptoKey): Promise<Uint8Array>;
  verify(data: Uint8Array, signature: Uint8Array, publicKey: CryptoKey): Promise<boolean>;
  hash(data: Uint8Array): Promise<Uint8Array>;
  importPublicKey(raw: Uint8Array): Promise<CryptoKey>;
}

export interface CompressionOps {
  compress(data: Uint8Array): Uint8Array;
  decompress(data: Uint8Array): Uint8Array;
}

export interface EncodeOptions {
  /** default 850 */
  chunkBodySize?: number;
}

export interface DecodeOptions {
  /** 16 hex chars; enables the `pinned` trust state */
  expectedIssuerFingerprint?: string;
  /** default 2 MB */
  maxPayloadBytes?: number;
  /** default 10 MB */
  maxDecompressedBytes?: number;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const MAX_TOTAL_FRAMES = 255;
const DEFAULT_CHUNK_BODY_SIZE = 850;
const ISSUER_KEY_BYTES = 32;
const SIGNATURE_BYTES = 64;
const PAYLOAD_OVERHEAD = ISSUER_KEY_BYTES + SIGNATURE_BYTES;
const DEFAULT_MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_DECOMPRESSED_BYTES = 10 * 1024 * 1024;
const MAX_PAGES = 255;
const MAX_PAGE_BODY_BYTES = 1024 * 1024;
const MAX_TITLE_CHARS = 200;
const MAX_AUTHOR_CHARS = 120;
const MAX_PAGE_ID_CHARS = 128;

const FICHE_TYPES: ReadonlySet<string> = new Set(['zine', 'dossier', 'manual', 'archive']);
const PAGE_FORMATS: ReadonlySet<string> = new Set(['md', 'svg', 'json', 'text', 'midi']);

// ---------------------------------------------------------------------------
// Error classes
// ---------------------------------------------------------------------------

export class ManifestVersionError extends Error {
  code = 'MANIFEST_VERSION' as const;
  constructor(message = 'Invalid or missing manifest version') {
    super(message);
    this.name = 'ManifestVersionError';
  }
}

export class ManifestTypeError extends Error {
  code = 'MANIFEST_TYPE' as const;
  constructor(message = 'Invalid manifest type') {
    super(message);
    this.name = 'ManifestTypeError';
  }
}

export class PageFormatError extends Error {
  code = 'PAGE_FORMAT' as const;
  constructor(message = 'Invalid page format') {
    super(message);
    this.name = 'PageFormatError';
  }
}

export class ManifestEmptyPagesError extends Error {
  code = 'MANIFEST_EMPTY_PAGES' as const;
  constructor(message = 'Manifest must have at least one page') {
    super(message);
    this.name = 'ManifestEmptyPagesError';
  }
}

export class ManifestShapeError extends Error {
  code = 'MANIFEST_SHAPE' as const;
  constructor(message = 'Invalid manifest shape') {
    super(message);
    this.name = 'ManifestShapeError';
  }
}

export class PayloadTooLargeError extends Error {
  code = 'PAYLOAD_TOO_LARGE' as const;
  constructor(message = 'Payload exceeds the configured size limit') {
    super(message);
    this.name = 'PayloadTooLargeError';
  }
}

export class ChunkCorruptError extends Error {
  code = 'CHUNK_CORRUPT' as const;
  constructor(message = 'Chunk CRC16 validation failed') {
    super(message);
    this.name = 'ChunkCorruptError';
  }
}

export class ChunkLimitExceededError extends Error {
  code = 'CHUNK_LIMIT' as const;
  constructor(message = 'Encoded payload exceeds 255 chunks') {
    super(message);
    this.name = 'ChunkLimitExceededError';
  }
}

export class ChunkMixedError extends Error {
  code = 'CHUNK_MIXED' as const;
  constructor(message = 'Chunks belong to different documents (header mismatch)') {
    super(message);
    this.name = 'ChunkMixedError';
  }
}

export class DecompressError extends Error {
  code = 'DECOMPRESS' as const;
  constructor(message = 'Failed to decompress payload') {
    super(message);
    this.name = 'DecompressError';
  }
}

export class ManifestParseError extends Error {
  code = 'MANIFEST_PARSE' as const;
  constructor(message = 'Failed to parse manifest JSON') {
    super(message);
    this.name = 'ManifestParseError';
  }
}

export class IssuerKeyError extends Error {
  code = 'ISSUER_KEY' as const;
  constructor(message = 'Invalid issuer public key') {
    super(message);
    this.name = 'IssuerKeyError';
  }
}

export class SignatureError extends Error {
  code = 'SIGNATURE' as const;
  constructor(message = 'Invalid signature') {
    super(message);
    this.name = 'SignatureError';
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function concatUint8Arrays(...arrays: Uint8Array[]): Uint8Array {
  const totalLen = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isAllZero(bytes: Uint8Array): boolean {
  for (const b of bytes) {
    if (b !== 0) return false;
  }
  return true;
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

function isIso8601(value: string): boolean {
  if (typeof value !== 'string' || value.trim() === '') return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ---------------------------------------------------------------------------
// validateManifest
// ---------------------------------------------------------------------------

/**
 * Validate a manifest object, throwing a typed error for each invalid field.
 *
 * Validation order deliberately checks version, type, pages, and page formats
 * before meta/page shape so the historical error taxonomy stays stable.
 */
export function validateManifest(m: unknown): Manifest {
  if (!isPlainObject(m)) {
    throw new ManifestVersionError('Manifest must be a non-null object');
  }

  if (m['v'] !== 1) {
    throw new ManifestVersionError(`Expected manifest version 1, got ${String(m['v'])}`);
  }

  if (typeof m['type'] !== 'string' || !FICHE_TYPES.has(m['type'])) {
    throw new ManifestTypeError(
      `Invalid fiche type "${String(m['type'])}"; must be one of: ${[...FICHE_TYPES].join(', ')}`
    );
  }

  if (!Array.isArray(m['pages']) || m['pages'].length === 0) {
    throw new ManifestEmptyPagesError();
  }

  if (m['pages'].length > MAX_PAGES) {
    throw new PayloadTooLargeError(`Manifest has ${m['pages'].length} pages; maximum is ${MAX_PAGES}`);
  }

  const pages = m['pages'] as unknown[];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (!isPlainObject(page)) {
      throw new ManifestShapeError(`pages[${i}] must be an object`);
    }
    if (typeof page['format'] !== 'string' || !PAGE_FORMATS.has(page['format'])) {
      throw new PageFormatError(
        `Page "${String(page['id'])}" has invalid format "${String(page['format'])}"; must be one of: ${[...PAGE_FORMATS].join(', ')}`
      );
    }
  }

  if (!isPlainObject(m['meta'])) {
    throw new ManifestShapeError('meta must be an object');
  }
  const meta = m['meta'];
  if (typeof meta['title'] !== 'string' || meta['title'].trim() === '') {
    throw new ManifestShapeError('meta.title must be a non-empty string');
  }
  if (meta['title'].length > MAX_TITLE_CHARS) {
    throw new ManifestShapeError(`meta.title must be ≤ ${MAX_TITLE_CHARS} characters`);
  }
  if (typeof meta['author'] !== 'string' || meta['author'].trim() === '') {
    throw new ManifestShapeError('meta.author must be a non-empty string');
  }
  if (meta['author'].length > MAX_AUTHOR_CHARS) {
    throw new ManifestShapeError(`meta.author must be ≤ ${MAX_AUTHOR_CHARS} characters`);
  }
  if (typeof meta['created'] !== 'string' || !isIso8601(meta['created'])) {
    throw new ManifestShapeError('meta.created must be a valid ISO-8601 timestamp');
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i] as Record<string, unknown>;
    if (typeof page['id'] !== 'string' || page['id'].trim() === '') {
      throw new ManifestShapeError(`pages[${i}].id must be a non-empty string`);
    }
    if (page['id'].length > MAX_PAGE_ID_CHARS) {
      throw new ManifestShapeError(`pages[${i}].id must be ≤ ${MAX_PAGE_ID_CHARS} characters`);
    }
    if (seenIds.has(page['id'])) {
      throw new ManifestShapeError(`Duplicate page id "${page['id']}"`);
    }
    seenIds.add(page['id']);
    if (typeof page['body'] !== 'string') {
      throw new ManifestShapeError(`pages[${i}].body must be a string`);
    }
    if (utf8Length(page['body']) > MAX_PAGE_BODY_BYTES) {
      throw new PayloadTooLargeError(`pages[${i}].body exceeds 1 MB`);
    }
  }

  return m as unknown as Manifest;
}

export async function issuerFingerprint(
  publicKey: Uint8Array,
  hash: CryptoOps['hash']
): Promise<string> {
  const digest = await hash(publicKey);
  return toHex(digest).slice(0, 16);
}

// ---------------------------------------------------------------------------
// encode
// ---------------------------------------------------------------------------

/**
 * Encode a Manifest into an array of Base45-encoded QR chunk strings.
 *
 * Payload v2:
 *   [ issuerPubKey(32B) | signature(64B) | compressedBytes ]
 */
export async function encode(
  manifest: Manifest,
  privateKey: CryptoKey | null,
  issuerPublicKey: Uint8Array | null,
  ops: CryptoOps & CompressionOps,
  options?: EncodeOptions
): Promise<EncodeResult> {
  validateManifest(manifest);

  const chunkBodySize = options?.chunkBodySize ?? DEFAULT_CHUNK_BODY_SIZE;
  if (!Number.isInteger(chunkBodySize) || chunkBodySize < 1) {
    throw new ChunkLimitExceededError(`Invalid chunkBodySize: ${chunkBodySize}`);
  }

  const utf8 = new TextEncoder().encode(JSON.stringify(manifest));
  const compressed = ops.compress(utf8);

  let issuer: Uint8Array;
  let sig: Uint8Array;
  let anonymous: boolean;

  if (privateKey === null) {
    issuer = new Uint8Array(ISSUER_KEY_BYTES);
    sig = new Uint8Array(SIGNATURE_BYTES);
    anonymous = true;
  } else {
    if (!(issuerPublicKey instanceof Uint8Array) || issuerPublicKey.length !== ISSUER_KEY_BYTES) {
      throw new IssuerKeyError(
        `issuerPublicKey must be ${ISSUER_KEY_BYTES} bytes, got ${issuerPublicKey?.length ?? 'null'}`
      );
    }
    issuer = new Uint8Array(issuerPublicKey);
    sig = await ops.sign(compressed, privateKey);
    if (!(sig instanceof Uint8Array) || sig.length !== SIGNATURE_BYTES) {
      throw new SignatureError(`sign must return ${SIGNATURE_BYTES} bytes, got ${sig?.length ?? 'null'}`);
    }
    anonymous = false;
  }

  const signedPayload = concatUint8Arrays(issuer, sig, compressed);
  const digest = await ops.hash(signedPayload);
  if (digest.length < 2) {
    throw new SignatureError('hash must return at least 2 bytes');
  }

  const ficheId = (digest[0] << 8) | digest[1];
  const docHash = toHex(digest);
  const fingerprint = anonymous ? null : await issuerFingerprint(issuer, ops.hash);

  const bodySlices: Uint8Array[] = [];
  for (let offset = 0; offset < signedPayload.length; offset += chunkBodySize) {
    bodySlices.push(signedPayload.slice(offset, offset + chunkBodySize));
  }

  const totalFrames = bodySlices.length;
  if (totalFrames > MAX_TOTAL_FRAMES) {
    throw new ChunkLimitExceededError(
      `Payload requires ${totalFrames} chunks, maximum is ${MAX_TOTAL_FRAMES}`
    );
  }

  const ficheIdHi = (ficheId >> 8) & 0xff;
  const ficheIdLo = ficheId & 0xff;
  const chunks: string[] = new Array(totalFrames);

  for (let i = 0; i < totalFrames; i++) {
    const slice = bodySlices[i];
    const crcInput = concatUint8Arrays(
      new Uint8Array([ficheIdHi, ficheIdLo, i, totalFrames]),
      slice
    );
    const crc = crc16(crcInput);
    const crcHi = (crc >> 8) & 0xff;
    const crcLo = crc & 0xff;
    const header = new Uint8Array([ficheIdHi, ficheIdLo, i, totalFrames, crcHi, crcLo]);
    chunks[i] = base45Encode(concatUint8Arrays(header, slice));
  }

  return {
    chunks,
    ficheId,
    totalFrames,
    docHash,
    issuerPublicKey: toHex(issuer),
    issuerFingerprint: fingerprint,
    anonymous,
    stats: {
      rawBytes: utf8.length,
      compressedBytes: compressed.length,
      payloadBytes: signedPayload.length,
    },
  };
}

// ---------------------------------------------------------------------------
// decode
// ---------------------------------------------------------------------------

type ParsedPayload = {
  manifest: Manifest;
};

function parsePayload(
  compressed: Uint8Array,
  ops: CompressionOps,
  maxDecompressedBytes: number
): ParsedPayload | { error: 'DECOMPRESS' | 'PARSE' } {
  let decompressed: Uint8Array;
  try {
    decompressed = ops.decompress(compressed);
  } catch {
    return { error: 'DECOMPRESS' };
  }

  if (decompressed.length > maxDecompressedBytes) {
    throw new PayloadTooLargeError(
      `Decompressed payload is ${decompressed.length} bytes; maximum is ${maxDecompressedBytes}`
    );
  }

  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(decompressed));
    return { manifest: validateManifest(parsed) };
  } catch (error) {
    if (error instanceof PayloadTooLargeError) throw error;
    return { error: 'PARSE' };
  }
}

/**
 * Decode Base45-encoded QR chunks. Accepts chunks in any order, deduplicates
 * by FrameIndex, and returns a discriminated result.
 *
 * An incomplete scan is a first-class state; it is never reported as tampered.
 */
export async function decode(
  chunks: string[],
  ops: CryptoOps & CompressionOps,
  options?: DecodeOptions
): Promise<DecodeResult> {
  const maxPayloadBytes = options?.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const maxDecompressedBytes = options?.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;

  const collected = new Map<number, Uint8Array>();
  let firstFicheId: number | null = null;
  let totalFrames = 0;

  for (let ci = 0; ci < chunks.length; ci++) {
    let raw: Uint8Array;
    try {
      raw = base45Decode(chunks[ci]);
    } catch {
      throw new ChunkCorruptError(`Chunk ${ci} is not valid Base45`);
    }

    if (raw.length < 6) {
      throw new ChunkCorruptError(`Chunk ${ci} is too short (${raw.length} bytes)`);
    }

    const ficheId = (raw[0] << 8) | raw[1];
    const frameIndex = raw[2];
    const tf = raw[3];
    const storedCrc = (raw[4] << 8) | raw[5];
    const body = raw.slice(6);

    const crcInput = concatUint8Arrays(
      new Uint8Array([raw[0], raw[1], raw[2], raw[3]]),
      body
    );
    const computedCrc = crc16(crcInput);
    if (computedCrc !== storedCrc) {
      throw new ChunkCorruptError(
        `CRC16 mismatch in frame ${frameIndex}: expected 0x${storedCrc.toString(16).toUpperCase().padStart(4, '0')}, got 0x${computedCrc.toString(16).toUpperCase().padStart(4, '0')}`
      );
    }

    if (tf === 0) {
      throw new ChunkCorruptError(`Frame ${frameIndex} declares TotalFrames=0`);
    }
    if (frameIndex >= tf) {
      throw new ChunkCorruptError(`FrameIndex ${frameIndex} is outside TotalFrames ${tf}`);
    }

    if (firstFicheId === null) {
      firstFicheId = ficheId;
      totalFrames = tf;
    } else if (ficheId !== firstFicheId) {
      throw new ChunkMixedError(
        `Frame ${frameIndex} has ficheId 0x${ficheId.toString(16).toUpperCase().padStart(4, '0')} but expected 0x${firstFicheId.toString(16).toUpperCase().padStart(4, '0')}`
      );
    } else if (tf !== totalFrames) {
      throw new ChunkMixedError(
        `Frame ${frameIndex} declares TotalFrames=${tf} but expected ${totalFrames}`
      );
    }

    if (!collected.has(frameIndex)) {
      collected.set(frameIndex, body);
    }
  }

  if (collected.size !== totalFrames) {
    return { status: 'incomplete', collected: collected.size, total: totalFrames };
  }

  if (firstFicheId === null) {
    return { status: 'incomplete', collected: 0, total: 0 };
  }

  const sortedBodies: Uint8Array[] = [];
  for (let i = 0; i < totalFrames; i++) {
    const body = collected.get(i);
    if (!body) {
      return { status: 'incomplete', collected: collected.size, total: totalFrames };
    }
    sortedBodies.push(body);
  }

  const signedPayload = concatUint8Arrays(...sortedBodies);
  if (signedPayload.length > maxPayloadBytes) {
    throw new PayloadTooLargeError(
      `Signed payload is ${signedPayload.length} bytes; maximum is ${maxPayloadBytes}`
    );
  }

  if (signedPayload.length < PAYLOAD_OVERHEAD) {
    return { status: 'tampered', reason: 'PARSE' };
  }

  const digest = await ops.hash(signedPayload);
  if (digest.length < 2) {
    throw new SignatureError('hash must return at least 2 bytes');
  }
  const ficheId = (digest[0] << 8) | digest[1];
  const docHash = toHex(digest);

  if (ficheId !== firstFicheId) {
    return { status: 'tampered', reason: 'FICHE_ID' };
  }

  const issuer = signedPayload.slice(0, ISSUER_KEY_BYTES);
  const sig = signedPayload.slice(ISSUER_KEY_BYTES, PAYLOAD_OVERHEAD);
  const compressed = signedPayload.slice(PAYLOAD_OVERHEAD);
  const issuerIsZero = isAllZero(issuer);
  const sigIsZero = isAllZero(sig);

  if (issuerIsZero) {
    if (!sigIsZero) {
      return { status: 'tampered', reason: 'SIGNATURE' };
    }
    const parsed = parsePayload(compressed, ops, maxDecompressedBytes);
    if ('error' in parsed) {
      return { status: 'tampered', reason: parsed.error };
    }
    return {
      status: 'anonymous',
      manifest: parsed.manifest,
      ficheId,
      docHash,
      issuerFingerprint: null,
    };
  }

  if (sigIsZero) {
    return { status: 'tampered', reason: 'SIGNATURE' };
  }

  let publicKey: CryptoKey;
  try {
    publicKey = await ops.importPublicKey(issuer);
  } catch {
    return { status: 'tampered', reason: 'SIGNATURE' };
  }

  let verified = false;
  try {
    verified = await ops.verify(compressed, sig, publicKey);
  } catch {
    verified = false;
  }
  if (!verified) {
    return { status: 'tampered', reason: 'SIGNATURE' };
  }

  const fingerprint = await issuerFingerprint(issuer, ops.hash);
  if (
    options?.expectedIssuerFingerprint !== undefined &&
    options.expectedIssuerFingerprint !== fingerprint
  ) {
    return { status: 'tampered', reason: 'ISSUER_MISMATCH' };
  }

  const parsed = parsePayload(compressed, ops, maxDecompressedBytes);
  if ('error' in parsed) {
    return { status: 'tampered', reason: parsed.error };
  }

  return {
    status: 'verified',
    trust: options?.expectedIssuerFingerprint !== undefined ? 'pinned' : 'self-signed',
    manifest: parsed.manifest,
    ficheId,
    docHash,
    issuerFingerprint: fingerprint,
  };
}
