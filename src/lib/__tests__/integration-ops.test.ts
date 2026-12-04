/**
 * integration-ops.test.ts — real fflate + Web Crypto round-trip.
 *
 * This is the first end-to-end proof that the browser ops compose with the
 * pure codec, not just the deterministic test doubles.
 */

import { describe, expect, it } from 'vitest';
import { encode, decode, ChunkCorruptError, type Manifest } from '../fiche-codec';
import { webCryptoOps, exportRawPublicKey, generateKeypair } from '../crypto-utils';
import { webCompressionOps } from '../compression-ops';

const ops = { ...webCryptoOps, ...webCompressionOps };

const manifest: Manifest = {
  v: 1,
  type: 'dossier',
  meta: {
    title: 'Emergency Medical Summary',
    author: 'Field Clinic',
    created: '2026-12-01T00:00:00.000Z',
  },
  pages: [
    {
      id: 'summary',
      format: 'text',
      body: 'Blood type: O-. Allergies: penicillin. Emergency contact: +1 555 0100.',
    },
    {
      id: 'notes',
      format: 'md',
      body: '# Notes\n\nPatient is stable. Review in 48 hours.',
    },
  ],
};

describe('codec integration with real ops', () => {
  it('round-trips through fflate + Web Crypto Ed25519', async () => {
    const keypair = await generateKeypair();
    const rawPublicKey = await exportRawPublicKey(keypair.publicKey);

    const encoded = await encode(manifest, keypair.privateKey, rawPublicKey, ops);
    expect(encoded.anonymous).toBe(false);
    expect(encoded.issuerFingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(encoded.stats.compressedBytes).toBeLessThan(encoded.stats.rawBytes);

    const decoded = await decode(encoded.chunks, ops);
    expect(decoded.status).toBe('verified');
    if (decoded.status === 'verified') {
      expect(decoded.manifest).toEqual(manifest);
      expect(decoded.trust).toBe('self-signed');
    }
  });

  it('rejects a tampered payload even with real Ed25519', async () => {
    const keypair = await generateKeypair();
    const rawPublicKey = await exportRawPublicKey(keypair.publicKey);
    const encoded = await encode(manifest, keypair.privateKey, rawPublicKey, ops);

    const raw = encoded.chunks[0];
    const decodedOnce = await decode([raw], ops);
    // A one-chunk fiche should decode; if not, the fixture is too large for this test.
    expect(decodedOnce.status === 'verified' || decodedOnce.status === 'incomplete').toBe(true);

    // Flip a Base45 character in the last chunk; the chunk CRC rejects it
    // before signature verification can run.
    const last = encoded.chunks[encoded.chunks.length - 1];
    const flipped = last.slice(0, -1) + (last.endsWith('A') ? 'B' : 'A');
    const tamperedChunks = [...encoded.chunks.slice(0, -1), flipped];
    await expect(decode(tamperedChunks, ops)).rejects.toThrow(ChunkCorruptError);
  });
});
