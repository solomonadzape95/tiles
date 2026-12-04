/**
 * fiche-codec.property.test.ts
 *
 * Property-based tests for the TILES codec using fast-check + Vitest.
 *
 * P1 — Round-Trip Invariance
 * P2 — Order Independence
 * P3 — Tamper Sensitivity
 * P4 — Duplicate Idempotence
 * P5 — Incomplete Safety
 * P6 — Issuer-Key Tamper
 */

import { describe, it } from 'vitest';
import fc from 'fast-check';
import { createHash, createHmac } from 'node:crypto';

import {
  encode,
  decode,
  type Manifest,
  type CryptoOps,
  type CompressionOps,
  type DecodeVerified,
  type DecodeIncomplete,
} from '../fiche-codec';
import { base45Decode, base45Encode } from '../base45';
import { crc16 } from '../crc16';

// ---------------------------------------------------------------------------
// Test doubles — no Web Crypto API required
// ---------------------------------------------------------------------------

const TEST_SECRET = Buffer.from('tiles-pbt-secret-32bytes-padding!!');
const TEST_ISSUER = new Uint8Array(32).fill(0xab);

async function testSign(data: Uint8Array, privateKey: CryptoKey): Promise<Uint8Array> {
  const issuer = (privateKey as unknown as { issuer?: Uint8Array }).issuer ?? new Uint8Array(0);
  const hmac = createHmac('sha256', TEST_SECRET).update(issuer).update(data).digest();
  const sig = new Uint8Array(64);
  sig.set(hmac, 0);
  sig.set(hmac, 32);
  return sig;
}

async function testVerify(
  data: Uint8Array,
  sig: Uint8Array,
  publicKey: CryptoKey
): Promise<boolean> {
  const raw = (publicKey as unknown as { raw?: Uint8Array }).raw ?? new Uint8Array(0);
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
// Arbitraries
// ---------------------------------------------------------------------------

const arbFicheType = fc.constantFrom(
  'zine' as const,
  'dossier' as const,
  'manual' as const,
  'archive' as const
);

const arbPageFormat = fc.constantFrom(
  'md' as const,
  'svg' as const,
  'json' as const,
  'text' as const,
  'midi' as const
);

const arbPage = fc.record({
  id: fc
    .string({ minLength: 1, maxLength: 10 })
    .filter((s) => s.trim().length > 0),
  format: arbPageFormat,
  body: fc.string({ maxLength: 500 }),
});

const arbManifest = fc.record({
  v: fc.constant(1 as const),
  type: arbFicheType,
  meta: fc.record({
    title: fc
      .string({ minLength: 1, maxLength: 80 })
      .filter((s) => s.trim().length > 0),
    author: fc
      .string({ minLength: 1, maxLength: 60 })
      .filter((s) => s.trim().length > 0),
    created: fc
      .date({ min: new Date('2000-01-01'), max: new Date('2099-12-31') })
      .map((d) => d.toISOString()),
  }),
  pages: fc.uniqueArray(arbPage, {
    minLength: 1,
    maxLength: 3,
    selector: (page) => page.id,
  }),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function manifestsEqual(a: Manifest, b: Manifest): boolean {
  return (
    a.v === b.v &&
    a.type === b.type &&
    a.meta.title === b.meta.title &&
    a.meta.author === b.meta.author &&
    a.meta.created === b.meta.created &&
    a.pages.length === b.pages.length &&
    a.pages.every(
      (p, i) =>
        p.id === b.pages[i].id &&
        p.format === b.pages[i].format &&
        p.body === b.pages[i].body
    )
  );
}

function permutations<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr.slice()];
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1));
    for (const perm of permutations(rest)) {
      result.push([arr[i], ...perm]);
    }
  }
  return result;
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

function tamperPayload(payload: Uint8Array, index: number, mask: number): Uint8Array {
  const out = new Uint8Array(payload);
  out[index % out.length] ^= mask;
  return out;
}

// ---------------------------------------------------------------------------
// P1 — Round-Trip Invariance
// ---------------------------------------------------------------------------

describe('fiche-codec — property-based tests', () => {
  it('P1: round-trip invariance — decode(encode(m)) equals m with verified status', async () => {
    await fc.assert(
      fc.asyncProperty(arbManifest, async (manifest) => {
        const result = await encode(manifest, fakePrivKey, TEST_ISSUER, testOps, {
          chunkBodySize: 2000,
        });
        const decoded = await decode(result.chunks, testOps);

        if (decoded.status !== 'verified') return false;
        return manifestsEqual((decoded as DecodeVerified).manifest, manifest);
      }),
      { numRuns: 100 }
    );
  });

  // -------------------------------------------------------------------------
  // P2 — Order Independence
  // -------------------------------------------------------------------------

  it('P2: order independence — shuffled chunks decode to same manifest', async () => {
    await fc.assert(
      fc.asyncProperty(arbManifest, async (manifest) => {
        const result = await encode(manifest, fakePrivKey, TEST_ISSUER, testOps, {
          chunkBodySize: 2000,
        });
        const { chunks } = result;

        const decodedOriginal = await decode(chunks, testOps);
        if (decodedOriginal.status !== 'verified') return false;
        const original = (decodedOriginal as DecodeVerified).manifest;

        if (chunks.length <= 8) {
          for (const perm of permutations(chunks)) {
            const decoded = await decode(perm, testOps);
            if (decoded.status !== 'verified') return false;
            if (!manifestsEqual((decoded as DecodeVerified).manifest, original)) return false;
          }
        } else {
          for (let trial = 0; trial < 50; trial++) {
            const shuffled = chunks.slice().sort(() => Math.random() - 0.5);
            const decoded = await decode(shuffled, testOps);
            if (decoded.status !== 'verified') return false;
            if (!manifestsEqual((decoded as DecodeVerified).manifest, original)) return false;
          }
        }
        return true;
      }),
      { numRuns: 100 }
    );
  });

  // -------------------------------------------------------------------------
  // P3 — Tamper Sensitivity
  // -------------------------------------------------------------------------

  it('P3: any flipped payload byte yields tampered, never verified', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbManifest,
        fc.integer({ min: 0, max: 99 }),
        fc.integer({ min: 1, max: 255 }),
        async (manifest, relPos, flipMask) => {
          const result = await encode(manifest, fakePrivKey, TEST_ISSUER, testOps, {
            chunkBodySize: 2000,
          });
          const payload = payloadFromChunks(result.chunks);
          const tampered = tamperPayload(payload, relPos, flipMask);
          const chunks = await rechunk(tampered);
          const decoded = await decode(chunks, testOps);
          return decoded.status === 'tampered';
        }
      ),
      { numRuns: 200 }
    );
  });

  // -------------------------------------------------------------------------
  // P4 — Duplicate Idempotence
  // -------------------------------------------------------------------------

  it('P4: duplicate chunks are idempotent', async () => {
    await fc.assert(
      fc.asyncProperty(arbManifest, async (manifest) => {
        const result = await encode(manifest, fakePrivKey, TEST_ISSUER, testOps, {
          chunkBodySize: 2000,
        });
        const plain = await decode(result.chunks, testOps);
        const duplicated = await decode([...result.chunks, ...result.chunks], testOps);
        if (plain.status !== 'verified' || duplicated.status !== 'verified') return false;
        return manifestsEqual(
          (plain as DecodeVerified).manifest,
          (duplicated as DecodeVerified).manifest
        );
      }),
      { numRuns: 100 }
    );
  });

  // -------------------------------------------------------------------------
  // P5 — Incomplete Safety
  // -------------------------------------------------------------------------

  it('P5: a proper subset yields incomplete, never tampered or manifest data', async () => {
    await fc.assert(
      fc.asyncProperty(arbManifest, async (manifest) => {
        const result = await encode(manifest, fakePrivKey, TEST_ISSUER, testOps, {
          chunkBodySize: 100,
        });
        if (result.chunks.length < 2) return true;
        const subset = result.chunks.slice(0, -1);
        const decoded = await decode(subset, testOps);
        if (decoded.status !== 'incomplete') return false;
        const incomplete = decoded as DecodeIncomplete;
        if (incomplete.collected !== subset.length) return false;
        if (incomplete.total !== result.chunks.length) return false;
        return !('manifest' in incomplete);
      }),
      { numRuns: 100 }
    );
  });

  // -------------------------------------------------------------------------
  // P6 — Issuer-Key Tamper
  // -------------------------------------------------------------------------

  it('P6: any flipped issuer-key byte yields tampered, never verified', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbManifest,
        fc.integer({ min: 0, max: 31 }),
        fc.integer({ min: 1, max: 255 }),
        async (manifest, issuerIndex, flipMask) => {
          const result = await encode(manifest, fakePrivKey, TEST_ISSUER, testOps, {
            chunkBodySize: 2000,
          });
          const payload = payloadFromChunks(result.chunks);
          const tampered = tamperPayload(payload, issuerIndex, flipMask);
          const chunks = await rechunk(tampered);
          const decoded = await decode(chunks, testOps);
          return decoded.status === 'tampered';
        }
      ),
      { numRuns: 200 }
    );
  });
});
