/**
 * crypto-utils.test.ts — Web Crypto wrapper tests.
 *
 * Node 18+ exposes Ed25519 through globalThis.crypto.subtle, so these tests
 * exercise the real browser implementation rather than a mock.
 */

import { describe, it, expect } from 'vitest';
import {
  exportKeypairJWK,
  exportRawPublicKey,
  generateKeypair,
  importKeypairJWK,
  importRawPublicKey,
  issuerFingerprint,
  sha256,
  sha256Hex,
  signBytes,
  verifyBytes,
} from '../crypto-utils';

describe('crypto-utils', () => {
  it('signs and verifies Ed25519 bytes', async () => {
    const keypair = await generateKeypair();
    const data = new TextEncoder().encode('tiles');
    const sig = await signBytes(data, keypair.privateKey);
    expect(sig).toHaveLength(64);
    expect(await verifyBytes(data, sig, keypair.publicKey)).toBe(true);
  });

  it('rejects tampered data and tampered signatures', async () => {
    const keypair = await generateKeypair();
    const data = new TextEncoder().encode('tiles');
    const sig = await signBytes(data, keypair.privateKey);

    const tamperedData = new Uint8Array(data);
    tamperedData[0] ^= 0x01;
    expect(await verifyBytes(tamperedData, sig, keypair.publicKey)).toBe(false);

    const tamperedSig = new Uint8Array(sig);
    tamperedSig[0] ^= 0x01;
    expect(await verifyBytes(data, tamperedSig, keypair.publicKey)).toBe(false);
  });

  it('exports and imports a raw 32-byte public key', async () => {
    const keypair = await generateKeypair();
    const raw = await exportRawPublicKey(keypair.publicKey);
    expect(raw).toHaveLength(32);

    const imported = await importRawPublicKey(raw);
    const data = new TextEncoder().encode('raw-key');
    const sig = await signBytes(data, keypair.privateKey);
    expect(await verifyBytes(data, sig, imported)).toBe(true);
  });

  it('round-trips JWK keypairs', async () => {
    const keypair = await generateKeypair();
    const { privateJWK, publicJWK } = await exportKeypairJWK(keypair);
    expect(privateJWK).toContain('"kty"');
    expect(publicJWK).toContain('"kty"');

    const imported = await importKeypairJWK(privateJWK, publicJWK);
    const data = new TextEncoder().encode('jwk');
    const sig = await signBytes(data, imported.privateKey);
    expect(await verifyBytes(data, sig, imported.publicKey)).toBe(true);
  });

  it('hashes with SHA-256', async () => {
    const data = new TextEncoder().encode('abc');
    expect(await sha256Hex(data)).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
    expect(await sha256(data)).toHaveLength(32);
  });

  it('computes a 16-hex issuer fingerprint', async () => {
    const keypair = await generateKeypair();
    const raw = await exportRawPublicKey(keypair.publicKey);
    const fingerprint = await issuerFingerprint(raw);
    expect(fingerprint).toMatch(/^[0-9a-f]{16}$/);
  });
});
