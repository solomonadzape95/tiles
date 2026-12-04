/**
 * keypair-store.ts — local Ed25519 keypair persistence for TILES.
 *
 * The private key is stored as a JWK in localStorage for MVP portability. This
 * is only acceptable because the app has no server and a strict CSP; it is not
 * XSS-proof. See the security note in TILES-CONTRIBUTING/README.
 */

import {
  exportKeypairJWK,
  exportRawPublicKey,
  generateKeypair,
  importKeypairJWK,
  importRawPublicKey,
  issuerFingerprint as fingerprintRaw,
} from './crypto-utils';

const PRIV_KEY = 'tiles_v1_private_jwk';
const PUB_KEY = 'tiles_v1_public_jwk';

function storage(): Storage {
  try {
    if (typeof globalThis.localStorage === 'undefined') {
      throw new Error('localStorage is unavailable');
    }
    return globalThis.localStorage;
  } catch {
    throw new Error(
      'TILES cannot access localStorage. Enable site storage or use a browser that permits local persistence.'
    );
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function persistKeypair(keypair: CryptoKeyPair): Promise<void> {
  const { privateJWK, publicJWK } = await exportKeypairJWK(keypair);
  const store = storage();
  store.setItem(PRIV_KEY, privateJWK);
  store.setItem(PUB_KEY, publicJWK);
}

export async function loadOrGenerateKeypair(): Promise<CryptoKeyPair> {
  const store = storage();
  const privateJWK = store.getItem(PRIV_KEY);
  const publicJWK = store.getItem(PUB_KEY);

  if (privateJWK !== null || publicJWK !== null) {
    if (privateJWK === null || publicJWK === null) {
      throw new Error(
        'TILES found a partial keypair in localStorage. Export or clear the stored keys before continuing.'
      );
    }
    try {
      return await importKeypairJWK(privateJWK, publicJWK);
    } catch {
      throw new Error(
        'TILES found an invalid keypair in localStorage. Export or clear the stored keys before continuing.'
      );
    }
  }

  const keypair = await generateKeypair();
  await persistKeypair(keypair);
  return keypair;
}

export async function getPublicKeyHex16(): Promise<string> {
  const keypair = await loadOrGenerateKeypair();
  const raw = await exportRawPublicKey(keypair.publicKey);
  return fingerprintRaw(raw);
}

export async function exportPublicKeyText(): Promise<string> {
  const keypair = await loadOrGenerateKeypair();
  const raw = await exportRawPublicKey(keypair.publicKey);
  return `${toHex(raw)}\n`;
}

export async function importPublicKeyText(text: string): Promise<CryptoKey> {
  const normalized = text.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    throw new Error('Public key must be 64 hex characters (32 raw bytes)');
  }
  const raw = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    raw[i] = Number.parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return importRawPublicKey(raw);
}

export const KEYPAIR_STORAGE_KEYS = { PRIV_KEY, PUB_KEY } as const;
