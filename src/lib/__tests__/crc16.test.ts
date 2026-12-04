import { describe, it, expect } from "vitest";
import { crc16 } from "../crc16";

describe("crc16 — CRC-16/CCITT-FALSE", () => {
  // 1. Empty input returns initial value (0xFFFF — no data processed)
  it("returns 0xFFFF for empty input", () => {
    expect(crc16(new Uint8Array([]))).toBe(0xffff);
  });

  // 2. RFC 1662 / standard test vector "123456789"
  it('computes 0x29B1 for "123456789" (standard test vector)', () => {
    const bytes = new Uint8Array([
      0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
    ]);
    expect(crc16(bytes)).toBe(0x29b1);
  });

  // 3. Single zero byte
  it("computes correct CRC for single zero byte", () => {
    const result = crc16(new Uint8Array([0x00]));
    // CRC-16/CCITT-FALSE of [0x00]: process 0x00 against 0xFFFF init
    // Lookup: index = (0xFF ^ 0x00) = 0xFF; table[0xFF] is well-defined
    expect(result).toBe(0xe1f0);
  });

  // 4. Single 0xFF byte
  it("computes correct CRC for single 0xFF byte", () => {
    const result = crc16(new Uint8Array([0xff]));
    expect(result).toBe(0xff00);
  });

  // 5. Two zero bytes
  it("computes correct CRC for [0x00, 0x00]", () => {
    const result = crc16(new Uint8Array([0x00, 0x00]));
    expect(result).toBe(0x1d0f);
  });

  // 6. Known bytes [0xDE, 0xAD]
  it("computes correct CRC for [0xDE, 0xAD]", () => {
    const result = crc16(new Uint8Array([0xde, 0xad]));
    expect(result).toBe(0x4f60);
  });

  // 7. Pure function — same input run twice returns same result
  it("is deterministic — same input always returns same result", () => {
    const input = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05]);
    expect(crc16(input)).toBe(crc16(input));
  });

  // 8. Different inputs return different results (basic collision check)
  it("produces different results for different inputs", () => {
    const a = crc16(new Uint8Array([0x01, 0x02]));
    const b = crc16(new Uint8Array([0x02, 0x01]));
    expect(a).not.toBe(b);
  });

  // 9. All-zeros 10-byte array
  it("computes a stable CRC for 10 zero bytes", () => {
    const result = crc16(new Uint8Array(10));
    // Result must be a valid 16-bit unsigned integer
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThanOrEqual(0xffff);
    // Stability check — a second call returns the same value
    expect(result).toBe(crc16(new Uint8Array(10)));
  });

  // 10. All-0xFF 10-byte array
  it("computes a stable CRC for 10 × 0xFF bytes", () => {
    const result = crc16(new Uint8Array(10).fill(0xff));
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThanOrEqual(0xffff);
    expect(result).toBe(crc16(new Uint8Array(10).fill(0xff)));
  });

  // 11. Single-byte mutation changes CRC (tamper sensitivity)
  it("changes CRC when a single byte is flipped", () => {
    const original = new Uint8Array([0x10, 0x20, 0x30, 0x40, 0x50]);
    const tampered = new Uint8Array(original);
    tampered[2] ^= 0x01;
    expect(crc16(original)).not.toBe(crc16(tampered));
  });

  // 12. Output is always a 16-bit value (0–0xFFFF)
  it("always returns a value in [0, 0xFFFF]", () => {
    for (const bytes of [
      new Uint8Array([]),
      new Uint8Array([0x00]),
      new Uint8Array([0xff]),
      new Uint8Array([0x12, 0x34, 0x56, 0x78]),
    ]) {
      const result = crc16(bytes);
      expect(result).toBeGreaterThanOrEqual(0);
      expect(result).toBeLessThanOrEqual(0xffff);
      expect(Number.isInteger(result)).toBe(true);
    }
  });
});
