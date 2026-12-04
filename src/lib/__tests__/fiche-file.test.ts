/**
 * fiche-file.test.ts — .fiche container and chunk <-> payload helpers.
 */

import { describe, expect, it } from 'vitest';
import {
  FICHE_FILE_MAGIC,
  FICHE_FILE_VERSION,
  FicheFileError,
  chunksToPayload,
  decodeFicheFile,
  encodeFicheFile,
  isFicheFile,
  payloadToChunks,
} from '../fiche-file';
import { sha256 } from '../crypto-utils';

const PAYLOAD = new Uint8Array(400);
for (let i = 0; i < PAYLOAD.length; i++) PAYLOAD[i] = i % 251;

describe('.fiche container', () => {
  it('round-trips a signed payload', () => {
    const file = encodeFicheFile(PAYLOAD);
    expect(isFicheFile(file)).toBe(true);
    expect(Array.from(file.slice(0, FICHE_FILE_MAGIC.length))).toEqual(
      Array.from(FICHE_FILE_MAGIC).map((c) => c.charCodeAt(0))
    );
    expect(file[FICHE_FILE_MAGIC.length]).toBe(FICHE_FILE_VERSION);
    expect(Array.from(decodeFicheFile(file))).toEqual(Array.from(PAYLOAD));
  });

  it('rejects bad magic, version, truncation, and length mismatch', () => {
    const file = encodeFicheFile(PAYLOAD);

    const badMagic = new Uint8Array(file);
    badMagic[0] = 0x58;
    expect(() => decodeFicheFile(badMagic)).toThrow(FicheFileError);

    const badVersion = new Uint8Array(file);
    badVersion[FICHE_FILE_MAGIC.length] = 9;
    expect(() => decodeFicheFile(badVersion)).toThrow(/version/i);

    expect(() => decodeFicheFile(file.slice(0, 4))).toThrow(FicheFileError);

    const truncated = file.slice(0, file.length - 1);
    expect(() => decodeFicheFile(truncated)).toThrow(/length/i);
  });

  it('rejects an empty payload', () => {
    const file = encodeFicheFile(new Uint8Array(0));
    expect(() => decodeFicheFile(file)).toThrow(/empty/i);
  });

  it('converts chunks to payload and back', async () => {
    const chunks = await payloadToChunks(PAYLOAD, sha256, 100);
    expect(chunks.length).toBeGreaterThan(1);
    const payload = chunksToPayload(chunks);
    expect(Array.from(payload)).toEqual(Array.from(PAYLOAD));
  });

  it('rejects incomplete or inconsistent chunks', async () => {
    const chunks = await payloadToChunks(PAYLOAD, sha256, 100);
    expect(() => chunksToPayload([])).toThrow(FicheFileError);
    expect(() => chunksToPayload(chunks.slice(0, -1))).toThrow(/expected/i);
  });
});
