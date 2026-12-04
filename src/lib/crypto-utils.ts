/**
 * crypto-utils.ts — Browser Web Crypto wrappers for TILES.
 *
 * Browser-only: this module is passed into the pure codec as `ops`; the codec
 * itself never imports it. All functions access `globalThis.crypto.subtle`
 * lazily so the module can be imported during static export without a browser.
 */

const ED25519 = { name: 'Ed25519' } as unknown as AlgorithmIdentifier;

function subtle(): SubtleCrypto {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('Web Crypto is unavailable in this environment');
  }
  return globalThis.crypto.subtle;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Copy a view into a plain ArrayBuffer that satisfies the stricter DOM typings. */
function bufferOf(data: Uint8Array): ArrayBuffer {
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

export async function generateKeypair(): Promise<CryptoKeyPair> {
  return (await subtle().generateKey(ED25519, true, ['sign', 'verify'])) as CryptoKeyPair;
}

export async function signBytes(
  data: Uint8Array,
  privateKey: CryptoKey
): Promise<Uint8Array> {
  const signature = await subtle().sign(ED25519, privateKey, bufferOf(data));
  return new Uint8Array(signature);
}

export async function verifyBytes(
  data: Uint8Array,
  signature: Uint8Array,
  publicKey: CryptoKey
): Promise<boolean> {
  return subtle().verify(ED25519, publicKey, bufferOf(signature), bufferOf(data));
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await subtle().digest('SHA-256', bufferOf(data)));
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  return toHex(await sha256(data));
}

export async function exportRawPublicKey(publicKey: CryptoKey): Promise<Uint8Array> {
  const raw = await subtle().exportKey('raw', publicKey);
  const bytes = new Uint8Array(raw);
  if (bytes.length !== 32) {
    throw new Error(`Expected a 32-byte Ed25519 public key, got ${bytes.length}`);
  }
  return bytes;
}

export async function importRawPublicKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.length !== 32) {
    throw new Error(`Expected a 32-byte Ed25519 public key, got ${raw.length}`);
  }
  return subtle().importKey('raw', bufferOf(raw), ED25519, true, ['verify']);
}

export async function exportKeypairJWK(
  keypair: CryptoKeyPair
): Promise<{ privateJWK: string; publicJWK: string }> {
  const [privateJwk, publicJwk] = await Promise.all([
    subtle().exportKey('jwk', keypair.privateKey),
    subtle().exportKey('jwk', keypair.publicKey),
  ]);
  return {
    privateJWK: JSON.stringify(privateJwk),
    publicJWK: JSON.stringify(publicJwk),
  };
}

export async function importKeypairJWK(
  privateJWK: string,
  publicJWK: string
): Promise<CryptoKeyPair> {
  const [privateKey, publicKey] = await Promise.all([
    subtle().importKey('jwk', JSON.parse(privateJWK), ED25519, true, ['sign']),
    subtle().importKey('jwk', JSON.parse(publicJWK), ED25519, true, ['verify']),
  ]);
  return { privateKey, publicKey };
}

export async function issuerFingerprint(rawPublicKey: Uint8Array): Promise<string> {
  return toHex(await sha256(rawPublicKey)).slice(0, 16);
}

/**
 * Build the CryptoOps object consumed by `fiche-codec.ts`.
 */
export const webCryptoOps = {
  sign: signBytes,
  verify: verifyBytes,
  hash: sha256,
  importPublicKey: importRawPublicKey,
};
