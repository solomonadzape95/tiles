/**
 * fiche-codec.test.ts — Unit test suite for the TILES codec v2.
 *
 * Uses injected test doubles so tests are deterministic and require no
 * browser Web Crypto or fflate — the codec's injectable design means no
 * mocking is needed.
 */

import { createHash, createHmac } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  validateManifest,
  encode,
  decode,
  issuerFingerprint,
  ManifestVersionError,
  ManifestTypeError,
  PageFormatError,
  ManifestEmptyPagesError,
  ManifestShapeError,
  PayloadTooLargeError,
  ChunkCorruptError,
  ChunkLimitExceededError,
  ChunkMixedError,
  MAX_TOTAL_FRAMES,
  IssuerKeyError,
  SignatureError,
  type Manifest,
  type CryptoOps,
  type CompressionOps,
  type DecodeVerified,
  type DecodeAnonymous,
  type DecodeTampered,
  type DecodeIncomplete,
} from '../fiche-codec';
import { base45Encode, base45Decode } from '../base45';
import { crc16 } from '../crc16';

// ---------------------------------------------------------------------------
// Test doubles
// ---------------------------------------------------------------------------

const TEST_SECRET = Buffer.from('tiles-test-secret-32bytes-padding!!');
const TEST_ISSUER = new Uint8Array(32).fill(0xab);

type TestPrivateKey = { issuer: Uint8Array };
type TestPublicKey = { raw: Uint8Array };

/** Deterministic "sign": HMAC-SHA256 padded to 64 bytes, bound to the issuer. */
async function testSign(data: Uint8Array, privateKey: CryptoKey): Promise<Uint8Array> {
  const issuer = (privateKey as unknown as TestPrivateKey).issuer ?? new Uint8Array(0);
  const hmac = createHmac('sha256', TEST_SECRET).update(issuer).update(data).digest();
  const sig = new Uint8Array(64);
  sig.set(hmac, 0);
  sig.set(hmac, 32);
  return sig;
}

/** Deterministic "verify": recompute HMAC with the public key bytes. */
async function testVerify(
  data: Uint8Array,
  sig: Uint8Array,
  publicKey: CryptoKey
): Promise<boolean> {
  const raw = (publicKey as unknown as TestPublicKey).raw ?? new Uint8Array(0);
  const hmac = createHmac('sha256', TEST_SECRET).update(raw).update(data).digest();
  const expected = new Uint8Array(64);
  expected.set(hmac, 0);
  expected.set(hmac, 32);
  return sig.length === expected.length && sig.every((b, i) => b === expected[i]);
}

async function testHash(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(createHash('sha256').update(data).digest());
}

async function testImportPublicKey(raw: Uint8Array): Promise<CryptoKey> {
  return { raw } as unknown as CryptoKey;
}

/** Identity compression — passes bytes through unchanged. */
const testCompress = (data: Uint8Array): Uint8Array => data;
const testDecompress = (data: Uint8Array): Uint8Array => data;

const testOps: CryptoOps & CompressionOps = {
  sign: testSign,
  verify: testVerify,
  hash: testHash,
  importPublicKey: testImportPublicKey,
  compress: testCompress,
  decompress: testDecompress,
};

const fakePrivKey = { issuer: TEST_ISSUER } as unknown as CryptoKey;

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const minimalManifest: Manifest = {
  v: 1,
  type: 'zine',
  meta: { title: 'Test', author: 'Author', created: '2024-01-01T00:00:00Z' },
  pages: [{ id: 'p1', format: 'md', body: 'hello world' }],
};

const largeManifest: Manifest = {
  v: 1,
  type: 'dossier',
  meta: { title: 'Large Doc', author: 'Bot', created: '2024-06-01T00:00:00Z' },
  pages: Array.from({ length: 5 }, (_, i) => ({
    id: `page-${i}`,
    format: 'text' as const,
    body: `Page ${i} content: ${'x'.repeat(200)}`,
  })),
};

function validManifest(overrides: Partial<Manifest> = {}): Manifest {
  return { ...minimalManifest, ...overrides };
}

// ---------------------------------------------------------------------------
// Tamper / re-chunk helpers
// ---------------------------------------------------------------------------

function rebuildChunk(
  raw: Uint8Array,
  overrides: { ficheId?: number; frameIndex?: number; totalFrames?: number; body?: Uint8Array }
): string {
  const body = overrides.body ?? raw.slice(6);
  const ficheId = overrides.ficheId ?? ((raw[0] << 8) | raw[1]);
  const frameIndex = overrides.frameIndex ?? raw[2];
  const totalFrames = overrides.totalFrames ?? raw[3];
  const ficheIdHi = (ficheId >> 8) & 0xff;
  const ficheIdLo = ficheId & 0xff;
  const crcInput = new Uint8Array([
    ficheIdHi,
    ficheIdLo,
    frameIndex,
    totalFrames,
    ...body,
  ]);
  const crc = crc16(crcInput);
  const header = new Uint8Array([
    ficheIdHi,
    ficheIdLo,
    frameIndex,
    totalFrames,
    (crc >> 8) & 0xff,
    crc & 0xff,
  ]);
  const out = new Uint8Array(6 + body.length);
  out.set(header, 0);
  out.set(body, 6);
  return base45Encode(out);
}

function tamperPayload(payload: Uint8Array, index: number, mask = 0x01): Uint8Array {
  const out = new Uint8Array(payload);
  out[index % out.length] ^= mask;
  return out;
}

async function rechunk(
  payload: Uint8Array,
  options: { chunkBodySize?: number; ficheId?: number } = {}
): Promise<string[]> {
  const chunkBodySize = options.chunkBodySize ?? 2000;
  const digest = await testHash(payload);
  const ficheId = options.ficheId ?? ((digest[0] << 8) | digest[1]);
  const slices: Uint8Array[] = [];
  for (let offset = 0; offset < payload.length; offset += chunkBodySize) {
    slices.push(payload.slice(offset, offset + chunkBodySize));
  }
  return slices.map((slice, i) => {
    const ficheIdHi = (ficheId >> 8) & 0xff;
    const ficheIdLo = ficheId & 0xff;
    const crcInput = new Uint8Array([ficheIdHi, ficheIdLo, i, slices.length, ...slice]);
    const crc = crc16(crcInput);
    const header = new Uint8Array([
      ficheIdHi,
      ficheIdLo,
      i,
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

function payloadFromChunks(chunks: string[]): Uint8Array {
  const parsed = chunks
    .map((chunk) => {
      const raw = base45Decode(chunk);
      return { frameIndex: raw[2], body: raw.slice(6) };
    })
    .sort((a, b) => a.frameIndex - b.frameIndex);
  const total = parsed.reduce((sum, c) => sum + c.body.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of parsed) {
    out.set(c.body, offset);
    offset += c.body.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// validateManifest
// ---------------------------------------------------------------------------

describe('validateManifest', () => {
  it('accepts a fully valid manifest', () => {
    expect(() => validateManifest(minimalManifest)).not.toThrow();
  });

  it('accepts the midi page format', () => {
    expect(() =>
      validateManifest(
        validManifest({ pages: [{ id: 'track', format: 'midi', body: 'MThd' }] })
      )
    ).not.toThrow();
  });

  it('throws ManifestVersionError for v: 2', () => {
    expect(() => validateManifest({ ...minimalManifest, v: 2 })).toThrow(ManifestVersionError);
  });

  it('throws ManifestVersionError for null and string input', () => {
    expect(() => validateManifest(null)).toThrow(ManifestVersionError);
    expect(() => validateManifest('a string')).toThrow(ManifestVersionError);
  });

  it('throws ManifestTypeError for an unknown type', () => {
    expect(() => validateManifest({ ...minimalManifest, type: 'blog' })).toThrow(
      ManifestTypeError
    );
  });

  it('throws ManifestEmptyPagesError for an empty pages array', () => {
    expect(() => validateManifest({ ...minimalManifest, pages: [] })).toThrow(
      ManifestEmptyPagesError
    );
  });

  it('throws PageFormatError for an invalid page format', () => {
    expect(() =>
      validateManifest({
        ...minimalManifest,
        pages: [{ id: 'p1', format: 'html', body: '<b>hi</b>' }],
      })
    ).toThrow(PageFormatError);
  });

  it('throws ManifestShapeError for missing meta.title', () => {
    expect(() =>
      validateManifest({ ...minimalManifest, meta: { author: 'A', created: '2024-01-01' } })
    ).toThrow(ManifestShapeError);
  });

  it('throws ManifestShapeError for empty author', () => {
    expect(() =>
      validateManifest({ ...minimalManifest, meta: { ...minimalManifest.meta, author: '' } })
    ).toThrow(ManifestShapeError);
  });

  it('throws ManifestShapeError for an invalid created date', () => {
    expect(() =>
      validateManifest({ ...minimalManifest, meta: { ...minimalManifest.meta, created: 'now' } })
    ).toThrow(ManifestShapeError);
  });

  it('throws ManifestShapeError for a duplicate page id', () => {
    expect(() =>
      validateManifest({
        ...minimalManifest,
        pages: [
          { id: 'dup', format: 'md', body: 'a' },
          { id: 'dup', format: 'text', body: 'b' },
        ],
      })
    ).toThrow(ManifestShapeError);
  });

  it('throws ManifestShapeError for a non-string body', () => {
    expect(() =>
      validateManifest({
        ...minimalManifest,
        pages: [{ id: 'p1', format: 'md', body: 42 as unknown as string }],
      })
    ).toThrow(ManifestShapeError);
  });

  it('throws ManifestShapeError for a null page', () => {
    expect(() =>
      validateManifest({ ...minimalManifest, pages: [null as unknown as never] })
    ).toThrow(ManifestShapeError);
  });

  it('throws PayloadTooLargeError for more than 255 pages', () => {
    const pages = Array.from({ length: 256 }, (_, i) => ({
      id: `p${i}`,
      format: 'text' as const,
      body: 'x',
    }));
    expect(() => validateManifest({ ...minimalManifest, pages })).toThrow(PayloadTooLargeError);
  });

  it('throws PayloadTooLargeError for a page body over 1 MB', () => {
    expect(() =>
      validateManifest({
        ...minimalManifest,
        pages: [{ id: 'p1', format: 'text', body: 'x'.repeat(1024 * 1024 + 1) }],
      })
    ).toThrow(PayloadTooLargeError);
  });

  it('exposes typed error codes', () => {
    try {
      validateManifest({ ...minimalManifest, meta: { ...minimalManifest.meta, title: '' } });
    } catch (e) {
      expect((e as ManifestShapeError).code).toBe('MANIFEST_SHAPE');
    }
  });
});

// ---------------------------------------------------------------------------
// Round-trips
// ---------------------------------------------------------------------------

describe('encode → decode round-trip', () => {
  const ficheTypes = ['zine', 'dossier', 'manual', 'archive'] as const;

  for (const type of ficheTypes) {
    it(`round-trips a '${type}' manifest`, async () => {
      const manifest = validManifest({ type });
      const result = await encode(manifest, fakePrivKey, TEST_ISSUER, testOps);
      const decoded = await decode(result.chunks, testOps);
      expect(decoded.status).toBe('verified');
      if (decoded.status === 'verified') {
        expect(decoded.manifest).toEqual(manifest);
        expect(decoded.trust).toBe('self-signed');
        expect(decoded.issuerFingerprint).toBe(result.issuerFingerprint);
      }
    });
  }

  const pageFormats = ['md', 'svg', 'json', 'text', 'midi'] as const;
  for (const format of pageFormats) {
    it(`round-trips a manifest with format '${format}'`, async () => {
      const manifest = validManifest({
        pages: [{ id: 'p1', format, body: `content in ${format}` }],
      });
      const result = await encode(manifest, fakePrivKey, TEST_ISSUER, testOps);
      const decoded = await decode(result.chunks, testOps);
      expect(decoded.status).toBe('verified');
      if (decoded.status === 'verified') {
        expect(decoded.manifest).toEqual(manifest);
      }
    });
  }

  it('decodes chunks supplied in reversed order', async () => {
    const result = await encode(largeManifest, fakePrivKey, TEST_ISSUER, testOps, {
      chunkBodySize: 100,
    });
    expect(result.totalFrames).toBeGreaterThan(1);
    const decoded = await decode([...result.chunks].reverse(), testOps);
    expect(decoded.status).toBe('verified');
    if (decoded.status === 'verified') {
      expect(decoded.manifest).toEqual(largeManifest);
    }
  });

  it('decodes chunks supplied in an arbitrary permutation', async () => {
    const result = await encode(largeManifest, fakePrivKey, TEST_ISSUER, testOps, {
      chunkBodySize: 150,
    });
    const shuffled = [
      result.chunks[result.chunks.length - 1],
      ...result.chunks.slice(1, -1),
      result.chunks[0],
    ];
    const decoded = await decode(shuffled, testOps);
    expect(decoded.status).toBe('verified');
    if (decoded.status === 'verified') {
      expect(decoded.manifest).toEqual(largeManifest);
    }
  });

  it('returns verified for duplicate chunks (P4)', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const decoded = await decode([...result.chunks, ...result.chunks], testOps);
    expect(decoded.status).toBe('verified');
    if (decoded.status === 'verified') {
      expect(decoded.manifest).toEqual(minimalManifest);
    }
  });
});

// ---------------------------------------------------------------------------
// EncodeResult
// ---------------------------------------------------------------------------

describe('encode result', () => {
  it('carries stats, fingerprint, and issuer key', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    expect(result.ficheId).toBeGreaterThanOrEqual(0);
    expect(result.ficheId).toBeLessThanOrEqual(0xffff);
    expect(result.docHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.issuerPublicKey).toBe(
      Array.from(TEST_ISSUER)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    );
    expect(result.issuerFingerprint).toBe(await issuerFingerprint(TEST_ISSUER, testHash));
    expect(result.anonymous).toBe(false);
    expect(result.stats.rawBytes).toBeGreaterThan(0);
    expect(result.stats.compressedBytes).toBe(result.stats.rawBytes);
    expect(result.stats.payloadBytes).toBe(
      result.stats.compressedBytes + 32 + 64
    );
    expect(result.totalFrames).toBe(result.chunks.length);
  });

  it('creates an anonymous result with zero key/signature', async () => {
    const result = await encode(minimalManifest, null, null, testOps);
    expect(result.anonymous).toBe(true);
    expect(result.issuerPublicKey).toBe('0'.repeat(64));
    expect(result.issuerFingerprint).toBeNull();
    const decoded = await decode(result.chunks, testOps);
    expect(decoded.status).toBe('anonymous');
    if (decoded.status === 'anonymous') {
      expect(decoded.manifest).toEqual(minimalManifest);
      expect(decoded.issuerFingerprint).toBeNull();
    }
  });

  it('throws IssuerKeyError for a wrong-length issuer key', async () => {
    await expect(
      encode(minimalManifest, fakePrivKey, new Uint8Array(31), testOps)
    ).rejects.toThrow(IssuerKeyError);
  });

  it('throws SignatureError when sign returns the wrong length', async () => {
    const badOps = { ...testOps, sign: async () => new Uint8Array(10) };
    await expect(
      encode(minimalManifest, fakePrivKey, TEST_ISSUER, badOps)
    ).rejects.toThrow(SignatureError);
  });

  it('allows exactly 255 frames and rejects 256', async () => {
    const empty = validManifest({
      pages: [{ id: 'p', format: 'text', body: '' }],
    });
    const overhead = new TextEncoder().encode(JSON.stringify(empty)).length + 96;
    const atLimit = validManifest({
      pages: [
        {
          id: 'p',
          format: 'text',
          body: 'x'.repeat(MAX_TOTAL_FRAMES - overhead),
        },
      ],
    });
    const result = await encode(atLimit, fakePrivKey, TEST_ISSUER, testOps, {
      chunkBodySize: 1,
    });
    expect(result.totalFrames).toBe(MAX_TOTAL_FRAMES);

    const overLimit = validManifest({
      pages: [
        {
          id: 'p',
          format: 'text',
          body: 'x'.repeat(MAX_TOTAL_FRAMES - overhead + 1),
        },
      ],
    });
    await expect(
      encode(overLimit, fakePrivKey, TEST_ISSUER, testOps, { chunkBodySize: 1 })
    ).rejects.toThrow(ChunkLimitExceededError);
  });

  it('throws ChunkLimitExceededError when the payload exceeds 255 frames', async () => {
    const bigManifest = validManifest({
      pages: Array.from({ length: 10 }, (_, i) => ({
        id: `p${i}`,
        format: 'text' as const,
        body: 'x'.repeat(300),
      })),
    });
    await expect(
      encode(bigManifest, fakePrivKey, TEST_ISSUER, testOps, { chunkBodySize: 1 })
    ).rejects.toThrow(ChunkLimitExceededError);
  });
});

// ---------------------------------------------------------------------------
// Decode states and integrity failures
// ---------------------------------------------------------------------------

describe('decode states', () => {
  it('returns incomplete when chunks are missing', async () => {
    const result = await encode(largeManifest, fakePrivKey, TEST_ISSUER, testOps, {
      chunkBodySize: 100,
    });
    const decoded = await decode(result.chunks.slice(0, -1), testOps);
    expect(decoded.status).toBe('incomplete');
    if (decoded.status === 'incomplete') {
      expect(decoded.collected).toBe(result.chunks.length - 1);
      expect(decoded.total).toBe(result.chunks.length);
    }
  });

  it('returns incomplete for no chunks', async () => {
    const decoded = await decode([], testOps);
    expect(decoded).toEqual({ status: 'incomplete', collected: 0, total: 0 });
  });

  it('throws ChunkCorruptError when a chunk body is mutated', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const raw = base45Decode(result.chunks[0]);
    const mutated = new Uint8Array(raw);
    mutated[6] ^= 0xff;
    await expect(decode([base45Encode(mutated)], testOps)).rejects.toThrow(ChunkCorruptError);
  });

  it('throws ChunkCorruptError for FrameIndex >= TotalFrames', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const raw = base45Decode(result.chunks[0]);
    const rebuilt = rebuildChunk(raw, { frameIndex: 5, totalFrames: 1 });
    await expect(decode([rebuilt], testOps)).rejects.toThrow(ChunkCorruptError);
  });

  it('throws ChunkMixedError when ficheIds differ', async () => {
    const result = await encode(largeManifest, fakePrivKey, TEST_ISSUER, testOps, {
      chunkBodySize: 100,
    });
    const raw = base45Decode(result.chunks[0]);
    const mutated = rebuildChunk(raw, {
      ficheId: ((raw[0] << 8) | raw[1]) ^ 0xffff,
    });
    await expect(decode([result.chunks[1], mutated], testOps)).rejects.toThrow(
      ChunkMixedError
    );
  });

  it('throws ChunkMixedError when TotalFrames differ', async () => {
    const result = await encode(largeManifest, fakePrivKey, TEST_ISSUER, testOps, {
      chunkBodySize: 100,
    });
    const raw = base45Decode(result.chunks[0]);
    const mutated = rebuildChunk(raw, { totalFrames: raw[3] + 1 });
    await expect(decode([result.chunks[1], mutated], testOps)).rejects.toThrow(
      ChunkMixedError
    );
  });

  it('returns tampered FICHE_ID when a payload byte is flipped and re-chunked with the old id', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const payload = payloadFromChunks(result.chunks);
    const tampered = tamperPayload(payload, 120);
    const chunks = await rechunk(tampered, { ficheId: result.ficheId });
    const decoded = await decode(chunks, testOps);
    expect(decoded).toEqual({ status: 'tampered', reason: 'FICHE_ID' });
  });

  it('returns tampered SIGNATURE when a compressed byte is flipped and re-chunked with a new id', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const payload = payloadFromChunks(result.chunks);
    const tampered = tamperPayload(payload, 120);
    const chunks = await rechunk(tampered);
    const decoded = await decode(chunks, testOps);
    expect(decoded).toEqual({ status: 'tampered', reason: 'SIGNATURE' });
  });

  it('returns tampered SIGNATURE when the issuer key is flipped and re-chunked', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const payload = payloadFromChunks(result.chunks);
    const tampered = tamperPayload(payload, 0);
    const chunks = await rechunk(tampered);
    const decoded = await decode(chunks, testOps);
    expect(decoded).toEqual({ status: 'tampered', reason: 'SIGNATURE' });
  });

  it('returns tampered SIGNATURE for an all-zero signature with a non-zero issuer', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const payload = payloadFromChunks(result.chunks);
    const tampered = new Uint8Array(payload);
    tampered.fill(0, 32, 96);
    const chunks = await rechunk(tampered);
    const decoded = await decode(chunks, testOps);
    expect(decoded).toEqual({ status: 'tampered', reason: 'SIGNATURE' });
  });

  it('returns tampered SIGNATURE for an all-zero issuer with a non-zero signature', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const payload = payloadFromChunks(result.chunks);
    const tampered = new Uint8Array(payload);
    tampered.fill(0, 0, 32);
    const chunks = await rechunk(tampered);
    const decoded = await decode(chunks, testOps);
    expect(decoded).toEqual({ status: 'tampered', reason: 'SIGNATURE' });
  });

  it('returns tampered DECOMPRESS when the payload is signed but not decompressible', async () => {
    const badOps = {
      ...testOps,
      decompress: () => {
        throw new Error('nope');
      },
    };
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, badOps);
    const decoded = await decode(result.chunks, badOps);
    expect(decoded).toEqual({ status: 'tampered', reason: 'DECOMPRESS' });
  });

  it('throws PayloadTooLargeError when the reassembled payload exceeds the limit', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    await expect(decode(result.chunks, testOps, { maxPayloadBytes: 10 })).rejects.toThrow(
      PayloadTooLargeError
    );
  });

  it('sets trust to pinned when the expected fingerprint matches', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const decoded = await decode(result.chunks, testOps, {
      expectedIssuerFingerprint: result.issuerFingerprint ?? undefined,
    });
    expect(decoded.status).toBe('verified');
    if (decoded.status === 'verified') {
      expect(decoded.trust).toBe('pinned');
    }
  });

  it('returns tampered ISSUER_MISMATCH when the pinned fingerprint differs', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const decoded = await decode(result.chunks, testOps, {
      expectedIssuerFingerprint: '0000000000000000',
    });
    expect(decoded).toEqual({ status: 'tampered', reason: 'ISSUER_MISMATCH' });
  });

  it('never returns manifest data on a tampered result', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const payload = payloadFromChunks(result.chunks);
    const tampered = tamperPayload(payload, 120);
    const chunks = await rechunk(tampered);
    const decoded = await decode(chunks, testOps);
    expect(decoded.status).toBe('tampered');
    expect((decoded as DecodeTampered).reason).toBe('SIGNATURE');
    expect((decoded as unknown as { manifest?: unknown }).manifest).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Type narrowing smoke checks
// ---------------------------------------------------------------------------

describe('DecodeResult narrowing', () => {
  it('narrows verified, anonymous, tampered, and incomplete results', async () => {
    const result = await encode(minimalManifest, fakePrivKey, TEST_ISSUER, testOps);
    const verified = (await decode(result.chunks, testOps)) as DecodeVerified;
    expect(verified.status).toBe('verified');

    const anonymous = (await decode(
      (await encode(minimalManifest, null, null, testOps)).chunks,
      testOps
    )) as DecodeAnonymous;
    expect(anonymous.status).toBe('anonymous');

    const tampered = (await decode(
      await rechunk(tamperPayload(payloadFromChunks(result.chunks), 120)),
      testOps
    )) as DecodeTampered;
    expect(tampered.status).toBe('tampered');

    const incomplete = (await decode([], testOps)) as DecodeIncomplete;
    expect(incomplete.status).toBe('incomplete');
  });
});
