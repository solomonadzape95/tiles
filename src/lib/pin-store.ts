/**
 * pin-store.ts — local issuer pins for TILES.
 *
 * A pin changes the trust label from "self-signed" to "pinned". It never
 * changes the cryptographic result and never triggers a network call.
 */

export interface IssuerPin {
  fingerprint: string;
  label: string;
  pinnedAt: string;
}

const PIN_KEY = 'tiles_v1_issuer_pins';

function storage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

function isFingerprint(value: string): boolean {
  return /^[0-9a-f]{16}$/i.test(value);
}

function readPins(): IssuerPin[] {
  const store = storage();
  if (!store) return [];
  const raw = store.getItem(PIN_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (pin): pin is IssuerPin =>
        typeof pin === 'object' &&
        pin !== null &&
        typeof (pin as IssuerPin).fingerprint === 'string' &&
        typeof (pin as IssuerPin).label === 'string' &&
        typeof (pin as IssuerPin).pinnedAt === 'string'
    );
  } catch {
    return [];
  }
}

function writePins(pins: IssuerPin[]): void {
  const store = storage();
  if (!store) {
    throw new Error('TILES cannot persist issuer pins because localStorage is unavailable.');
  }
  store.setItem(PIN_KEY, JSON.stringify(pins));
}

export function listPins(): IssuerPin[] {
  return readPins();
}

export function isPinned(fingerprint: string): boolean {
  if (!isFingerprint(fingerprint)) return false;
  return readPins().some((pin) => pin.fingerprint.toLowerCase() === fingerprint.toLowerCase());
}

export function pinIssuer(fingerprint: string, label: string): IssuerPin {
  if (!isFingerprint(fingerprint)) {
    throw new Error('Issuer fingerprint must be 16 hex characters');
  }
  const normalized = fingerprint.toLowerCase();
  const cleanLabel = label.trim() || 'Pinned issuer';
  const pin: IssuerPin = {
    fingerprint: normalized,
    label: cleanLabel,
    pinnedAt: new Date().toISOString(),
  };
  const next = readPins().filter((p) => p.fingerprint !== normalized);
  next.push(pin);
  writePins(next);
  return pin;
}

export function unpinIssuer(fingerprint: string): void {
  const normalized = fingerprint.toLowerCase();
  writePins(readPins().filter((p) => p.fingerprint !== normalized));
}

export const PIN_STORAGE_KEY = PIN_KEY;
