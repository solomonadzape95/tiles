/**
 * Base45 encoding/decoding per RFC 9285.
 *
 * Alphabet (45 chars, indices 0–44):
 *   0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:
 *
 * Encoding rules:
 *   - Process input 2 bytes at a time → 3 encoded chars.
 *   - Trailing 1 byte → 2 encoded chars.
 *
 * Used in TILES to encode QR tile payloads for maximum QR data density
 * (~15% more efficient than Base64 in alphanumeric QR mode).
 */

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

// Reverse lookup: char code → Base45 digit value (or -1 for invalid chars).
const DECODE_TABLE: Int8Array = (() => {
  const t = new Int8Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i++) {
    t[ALPHABET.charCodeAt(i)] = i;
  }
  return t;
})();

/**
 * Encode `bytes` to a Base45 string.
 */
export function base45Encode(bytes: Uint8Array): string {
  const out: string[] = [];
  const len = bytes.length;
  let i = 0;

  // Process pairs of bytes → 3 chars each.
  for (; i + 1 < len; i += 2) {
    let n = bytes[i] * 256 + bytes[i + 1];
    const c = n % 45;
    n = Math.floor(n / 45);
    const d = n % 45;
    const e = Math.floor(n / 45);
    out.push(ALPHABET[c], ALPHABET[d], ALPHABET[e]);
  }

  // Trailing single byte → 2 chars.
  if (i < len) {
    const n = bytes[i];
    const c = n % 45;
    const d = Math.floor(n / 45);
    out.push(ALPHABET[c], ALPHABET[d]);
  }

  return out.join("");
}

/**
 * Decode a Base45 string back to bytes.
 * Throws `RangeError` on invalid characters or malformed input.
 */
export function base45Decode(str: string): Uint8Array {
  const len = str.length;

  // Valid lengths: multiples of 3, or multiples of 3 + 2 (for odd byte remainder).
  // A length of 1 or any length ≡ 1 (mod 3) is invalid.
  if (len % 3 === 1) {
    throw new RangeError(
      `Invalid Base45 string length ${len}: length mod 3 must not be 1`
    );
  }

  // Output byte count: each 3-char group → 2 bytes; each 2-char group → 1 byte.
  const tripleCount = Math.floor(len / 3);
  const remainder = len % 3; // 0 or 2
  const outLen = tripleCount * 2 + (remainder === 2 ? 1 : 0);
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  let i = 0;
  for (; i + 2 < len; i += 3) {
    const c = decodeChar(str, i);
    const d = decodeChar(str, i + 1);
    const e = decodeChar(str, i + 2);
    const n = c + d * 45 + e * 45 * 45;
    if (n > 0xffff) {
      throw new RangeError(
        `Base45 decode overflow at position ${i}: decoded value ${n} exceeds 0xFFFF`
      );
    }
    out[outIdx++] = (n >> 8) & 0xff;
    out[outIdx++] = n & 0xff;
  }

  // Handle trailing 2-char group → 1 byte.
  if (i + 1 < len) {
    const c = decodeChar(str, i);
    const d = decodeChar(str, i + 1);
    const n = c + d * 45;
    if (n > 0xff) {
      throw new RangeError(
        `Base45 decode overflow at position ${i}: decoded value ${n} exceeds 0xFF`
      );
    }
    out[outIdx++] = n & 0xff;
  }

  return out;
}

function decodeChar(str: string, idx: number): number {
  const code = str.charCodeAt(idx);
  if (code >= 128) {
    throw new RangeError(
      `Invalid Base45 character '${str[idx]}' at position ${idx}`
    );
  }
  const val = DECODE_TABLE[code];
  if (val < 0) {
    throw new RangeError(
      `Invalid Base45 character '${str[idx]}' at position ${idx}`
    );
  }
  return val;
}
