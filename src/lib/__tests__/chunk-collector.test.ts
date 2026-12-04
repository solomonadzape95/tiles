import { describe, expect, it } from 'vitest';
import {
  ChunkCollector,
  formatFicheId,
  groupHex,
  shortHash,
  tokenizeJson,
  tokenizeJsonString,
} from '../chunk-collector';
import { payloadToChunks } from '../fiche-file';
import { sha256 } from '../crypto-utils';
import { base45Decode, base45Encode } from '../base45';

const PAYLOAD = new Uint8Array(500).map((_, i) => (i * 7) % 251);

async function makeChunks(): Promise<string[]> {
  return payloadToChunks(PAYLOAD, sha256, 100);
}

describe('ChunkCollector', () => {
  it('accepts chunks in any order and reports progress', async () => {
    const chunks = await makeChunks();
    const collector = new ChunkCollector();
    expect(collector.progress()).toEqual({ collected: 0, total: null });

    for (const chunk of [...chunks].reverse()) {
      expect(collector.add(chunk)).toBe(true);
    }

    expect(collector.isComplete()).toBe(true);
    expect(collector.progress()).toEqual({ collected: chunks.length, total: chunks.length });
    expect(collector.toArray()).toEqual(chunks);
  });

  it('deduplicates repeated chunks and rejects garbage', async () => {
    const chunks = await makeChunks();
    const collector = new ChunkCollector();
    expect(collector.add(chunks[0])).toBe(true);
    expect(collector.add(chunks[0])).toBe(false);
    expect(collector.add('not base45 %%')).toBe(false);
    expect(collector.add('')).toBe(false);
  });

  it('rejects mixed ficheIds and inconsistent TotalFrames', async () => {
    const chunks = await makeChunks();
    const raw = base45Decode(chunks[0]);
    const mixed = new Uint8Array(raw);
    mixed[0] ^= 0xff;
    // Recompute CRC so the chunk reaches the consistency check.
    const body = mixed.slice(6);
    const crcInput = new Uint8Array([mixed[0], mixed[1], mixed[2], mixed[3], ...body]);
    const { crc16 } = await import('../crc16');
    const crc = crc16(crcInput);
    mixed[4] = (crc >> 8) & 0xff;
    mixed[5] = crc & 0xff;

    const collector = new ChunkCollector();
    expect(collector.add(chunks[0])).toBe(true);
    expect(collector.add(base45Encode(mixed))).toBe(false);
  });

  it('resets', async () => {
    const chunks = await makeChunks();
    const collector = new ChunkCollector();
    collector.add(chunks[0]);
    collector.reset();
    expect(collector.progress()).toEqual({ collected: 0, total: null });
    expect(collector.isComplete()).toBe(false);
    expect(collector.getFicheId()).toBeNull();
  });
});

describe('display helpers', () => {
  it('formats fiche ids and hashes', () => {
    expect(formatFicheId(0xa3f2)).toBe('0xA3F2');
    expect(formatFicheId(null)).toBe('0x----');
    expect(shortHash('a1b2c3d4e5f60718', 8)).toBe('A1B2C3D4');
    expect(groupHex('a1b2c3d4')).toBe('A1B2 C3D4');
  });

  it('tokenizes JSON without injecting HTML', () => {
    const tokens = tokenizeJson('{"a":1,"b":[true,null,"<script>"]}');
    expect(tokens.some((t) => t.kind === 'key' && t.text === '"a"')).toBe(true);
    expect(tokens.some((t) => t.kind === 'number' && t.text === '1')).toBe(true);
    expect(tokens.some((t) => t.kind === 'literal' && t.text === 'true')).toBe(true);
    expect(tokens.some((t) => t.kind === 'literal' && t.text === 'null')).toBe(true);
    expect(tokens.some((t) => t.kind === 'punct' && t.text === '[')).toBe(true);
    expect(tokens.some((t) => t.kind === 'string' && t.text.includes('<script>'))).toBe(true);
  });

  it('pretty-prints valid JSON and falls back for malformed JSON', () => {
    const pretty = tokenizeJsonString('{"a":1}');
    expect(pretty.some((t) => t.kind === 'space' && t.text.includes('\n'))).toBe(true);

    const malformed = tokenizeJsonString('{not json');
    expect(malformed.length).toBeGreaterThan(0);
  });

  it('handles escapes, negative numbers, and unknown words', () => {
    const tokens = tokenizeJson('"a\\"b" -12.5e-2 wat');
    expect(tokens.some((t) => t.kind === 'string' && t.text.includes('\\"'))).toBe(true);
    expect(tokens.some((t) => t.kind === 'number' && t.text === '-12.5e-2')).toBe(true);
    expect(tokens.some((t) => t.kind === 'string' && t.text === 'wat')).toBe(true);
  });
});
