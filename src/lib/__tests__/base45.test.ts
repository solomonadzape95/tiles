import { describe, it, expect } from "vitest";
import { base45Encode, base45Decode } from "../base45";

// Helper: build a Uint8Array from a plain number array.
function u8(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

describe("base45 — RFC 9285 encode/decode", () => {
  // ── Round-trip tests ────────────────────────────────────────────────────────

  // 1. Empty input
  it("round-trips an empty Uint8Array", () => {
    const original = new Uint8Array(0);
    expect(base45Decode(base45Encode(original))).toEqual(original);
  });

  // 2. Single byte [0x00]
  it("round-trips a single zero byte", () => {
    const original = u8(0x00);
    expect(base45Decode(base45Encode(original))).toEqual(original);
  });

  // 3. Two bytes [0x00, 0x00]
  it("round-trips two zero bytes", () => {
    const original = u8(0x00, 0x00);
    expect(base45Decode(base45Encode(original))).toEqual(original);
  });

  // 4. Three bytes [0xAB, 0xCD, 0xEF]
  it("round-trips [0xAB, 0xCD, 0xEF]", () => {
    const original = u8(0xab, 0xcd, 0xef);
    expect(base45Decode(base45Encode(original))).toEqual(original);
  });

  // 5. 100 bytes of sequential values [0, 1, 2, …, 99]
  it("round-trips 100 sequential bytes", () => {
    const original = Uint8Array.from({ length: 100 }, (_, i) => i);
    expect(base45Decode(base45Encode(original))).toEqual(original);
  });

  // 6. 100 bytes of varied values
  it("round-trips 100 varied bytes", () => {
    const original = Uint8Array.from(
      [255, 0, 128, 64, 32, 16, 8, 4, 2, 1].flatMap((v) =>
        Array.from({ length: 10 }, (_, i) => (v + i * 7) & 0xff)
      )
    );
    expect(base45Decode(base45Encode(original))).toEqual(original);
  });

  // ── Known encoding tests ────────────────────────────────────────────────────

  // 7. Known encode: [0xAB, 0xCD]
  //    n = 0xAB*256 + 0xCD = 43981
  //    c = 43981 % 45 = 16 → 'G'
  //    d = floor(43981/45) % 45 = 977 % 45 = 32 → 'W'
  //    e = floor(977/45) = 21 → 'L'
  //    encoded = "GWL"
  it("encodes [0xAB, 0xCD] to 'GWL'", () => {
    expect(base45Encode(u8(0xab, 0xcd))).toBe("GWL");
  });

  // 8. Known decode: "GWL" → [0xAB, 0xCD]
  it("decodes 'GWL' to [0xAB, 0xCD]", () => {
    expect(base45Decode("GWL")).toEqual(u8(0xab, 0xcd));
  });

  // ── Length / structure tests ────────────────────────────────────────────────

  // 9. Odd-length input (1 byte) encodes to exactly 2 chars
  it("encodes a single byte to exactly 2 chars", () => {
    const encoded = base45Encode(u8(0x42));
    expect(encoded).toHaveLength(2);
    expect(base45Decode(encoded)).toEqual(u8(0x42));
  });

  // 10. Even-length input (2 bytes) encodes to exactly 3 chars
  it("encodes two bytes to exactly 3 chars", () => {
    const encoded = base45Encode(u8(0x42, 0x43));
    expect(encoded).toHaveLength(3);
    expect(base45Decode(encoded)).toEqual(u8(0x42, 0x43));
  });

  // 11. Round-trip for lengths 1, 2, 3, 99, 100
  it("round-trips byte arrays of lengths 1, 2, 3, 99, 100", () => {
    for (const len of [1, 2, 3, 99, 100]) {
      const original = Uint8Array.from({ length: len }, (_, i) => (i * 37 + 13) & 0xff);
      expect(base45Decode(base45Encode(original))).toEqual(original);
    }
  });

  // ── Encoded string character set ───────────────────────────────────────────

  // 12. Encoded output uses only valid Base45 alphabet characters
  it("produces output consisting only of valid Base45 alphabet chars", () => {
    const alphabet = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:".split(""));
    const input = Uint8Array.from({ length: 50 }, (_, i) => i * 5);
    const encoded = base45Encode(input);
    for (const ch of encoded) {
      expect(alphabet.has(ch)).toBe(true);
    }
  });

  // 13. Output length formula: n bytes → ceil(n / 2) * 3 - (n % 2 === 1 ? 1 : 0)
  //     Simplified: even n → (n/2)*3; odd n → floor(n/2)*3 + 2
  it("produces the correct encoded length for various input sizes", () => {
    // 0 bytes → 0 chars
    expect(base45Encode(new Uint8Array(0))).toHaveLength(0);
    // 1 byte → 2 chars
    expect(base45Encode(new Uint8Array(1))).toHaveLength(2);
    // 2 bytes → 3 chars
    expect(base45Encode(new Uint8Array(2))).toHaveLength(3);
    // 3 bytes → 5 chars (3 + 2)
    expect(base45Encode(new Uint8Array(3))).toHaveLength(5);
    // 4 bytes → 6 chars
    expect(base45Encode(new Uint8Array(4))).toHaveLength(6);
    // 5 bytes → 8 chars (6 + 2)
    expect(base45Encode(new Uint8Array(5))).toHaveLength(8);
  });

  // ── Error handling ──────────────────────────────────────────────────────────

  // 14. Decoding a string of length ≡ 1 (mod 3) must throw
  it("throws RangeError when string length mod 3 is 1", () => {
    expect(() => base45Decode("A")).toThrow(RangeError);
    expect(() => base45Decode("AAAA")).toThrow(RangeError);
  });

  // 15. Decoding a string with an invalid character must throw
  it("throws RangeError for invalid Base45 characters", () => {
    expect(() => base45Decode("!AB")).toThrow(RangeError);
    expect(() => base45Decode("AB#")).toThrow(RangeError);
    expect(() => base45Decode("éA")).toThrow(RangeError);
  });

  // 16. Trailing two-char group that decodes above one byte must throw
  it("throws RangeError when a trailing 2-char group exceeds one byte", () => {
    expect(() => base45Decode("::")).toThrow(RangeError);
  });
});
