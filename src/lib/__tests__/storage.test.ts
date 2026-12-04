/**
 * storage.test.ts — keypair-store + pin-store tests with an in-memory
 * localStorage shim.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  KEYPAIR_STORAGE_KEYS,
  exportPublicKeyText,
  getPublicKeyHex16,
  importPublicKeyText,
  loadOrGenerateKeypair,
  persistKeypair,
} from '../keypair-store';
import {
  PIN_STORAGE_KEY,
  isPinned,
  listPins,
  pinIssuer,
  unpinIssuer,
} from '../pin-store';
import { exportRawPublicKey, verifyBytes, signBytes } from '../crypto-utils';

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
  });
});

afterEach(() => {
  delete (globalThis as { localStorage?: Storage }).localStorage;
});

describe('keypair-store', () => {
  it('generates and persists a keypair on first load', async () => {
    const keypair = await loadOrGenerateKeypair();
    expect(storage.getItem(KEYPAIR_STORAGE_KEYS.PRIV_KEY)).not.toBeNull();
    expect(storage.getItem(KEYPAIR_STORAGE_KEYS.PUB_KEY)).not.toBeNull();

    const data = new TextEncoder().encode('persisted');
    const sig = await signBytes(data, keypair.privateKey);
    expect(await verifyBytes(data, sig, keypair.publicKey)).toBe(true);
  });

  it('reloads the same public key on subsequent calls', async () => {
    const first = await loadOrGenerateKeypair();
    const firstRaw = await exportRawPublicKey(first.publicKey);
    const second = await loadOrGenerateKeypair();
    const secondRaw = await exportRawPublicKey(second.publicKey);
    expect(Array.from(secondRaw)).toEqual(Array.from(firstRaw));
  });

  it('returns a 16-hex fingerprint and a 64-hex public key export', async () => {
    expect(await getPublicKeyHex16()).toMatch(/^[0-9a-f]{16}$/);
    expect(await exportPublicKeyText()).toMatch(/^[0-9a-f]{64}\n$/);
  });

  it('imports a raw public key from text', async () => {
    const keypair = await loadOrGenerateKeypair();
    const text = await exportPublicKeyText();
    const imported = await importPublicKeyText(text);
    const data = new TextEncoder().encode('text-import');
    const sig = await signBytes(data, keypair.privateKey);
    expect(await verifyBytes(data, sig, imported)).toBe(true);
  });

  it('rejects partial stored keypairs', async () => {
    storage.setItem(KEYPAIR_STORAGE_KEYS.PRIV_KEY, '{}');
    await expect(loadOrGenerateKeypair()).rejects.toThrow(/partial keypair/i);
  });

  it('rejects corrupt stored keypairs', async () => {
    storage.setItem(KEYPAIR_STORAGE_KEYS.PRIV_KEY, '{"kty":"not-a-key"}');
    storage.setItem(KEYPAIR_STORAGE_KEYS.PUB_KEY, '{"kty":"not-a-key"}');
    await expect(loadOrGenerateKeypair()).rejects.toThrow(/invalid keypair/i);
  });

  it('persists an explicitly supplied keypair', async () => {
    const keypair = await loadOrGenerateKeypair();
    storage.clear();
    await persistKeypair(keypair);
    expect(storage.getItem(KEYPAIR_STORAGE_KEYS.PRIV_KEY)).not.toBeNull();
    expect(storage.getItem(KEYPAIR_STORAGE_KEYS.PUB_KEY)).not.toBeNull();
  });
});

describe('pin-store', () => {
  it('pins, lists, checks, and unpins an issuer', () => {
    const fingerprint = 'a1b2c3d4e5f60718';
    const pin = pinIssuer(fingerprint, 'Demo Clinic');
    expect(pin.fingerprint).toBe(fingerprint);
    expect(pin.label).toBe('Demo Clinic');
    expect(listPins()).toHaveLength(1);
    expect(isPinned(fingerprint)).toBe(true);
    expect(isPinned('0000000000000000')).toBe(false);

    unpinIssuer(fingerprint);
    expect(listPins()).toHaveLength(0);
    expect(isPinned(fingerprint)).toBe(false);
  });

  it('replaces an existing pin without duplicating it', () => {
    const fingerprint = 'a1b2c3d4e5f60718';
    pinIssuer(fingerprint, 'First');
    pinIssuer(fingerprint, 'Second');
    const pins = listPins();
    expect(pins).toHaveLength(1);
    expect(pins[0].label).toBe('Second');
  });

  it('rejects malformed fingerprints', () => {
    expect(() => pinIssuer('not-a-fingerprint', 'x')).toThrow(/16 hex/i);
  });

  it('persists pins under the versioned storage key', () => {
    pinIssuer('a1b2c3d4e5f60718', 'Clinic');
    expect(storage.getItem(PIN_STORAGE_KEY)).toContain('Clinic');
  });
});

describe('storage unavailable', () => {
  function removeStorage(): void {
    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
    });
  }

  it('keypair-store throws a descriptive error', async () => {
    removeStorage();
    await expect(loadOrGenerateKeypair()).rejects.toThrow(/localStorage/i);
  });

  it('pin reads are empty and writes throw', () => {
    removeStorage();
    expect(listPins()).toEqual([]);
    expect(isPinned('a1b2c3d4e5f60718')).toBe(false);
    expect(() => pinIssuer('a1b2c3d4e5f60718', 'Clinic')).toThrow(/localStorage/i);
  });

  it('rejects malformed public key text', async () => {
    await expect(importPublicKeyText('not-a-key')).rejects.toThrow(/64 hex/i);
  });
});
