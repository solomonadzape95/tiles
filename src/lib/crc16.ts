/**
 * CRC-16/CCITT-FALSE (also known as CRC-16/IBM-3740)
 *
 * Parameters:
 *   Polynomial : 0x1021
 *   Initial    : 0xFFFF
 *   RefIn      : false
 *   RefOut     : false
 *   XorOut     : 0x0000
 *
 * Known test vector:
 *   crc16(TextEncoder("123456789")) === 0x29B1
 *
 * Used to validate the 6-byte chunk header in the TILES codec.
 */

// Precomputed 256-entry lookup table for 0x1021 polynomial (no reflection).
const TABLE: Uint16Array = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) : (crc << 1);
    }
    t[i] = crc & 0xffff;
  }
  return t;
})();

/**
 * Compute CRC-16/CCITT-FALSE over `bytes`.
 * Returns a 16-bit unsigned integer.
 */
export function crc16(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = ((crc << 8) ^ TABLE[((crc >> 8) ^ bytes[i]) & 0xff]) & 0xffff;
  }
  return crc;
}
