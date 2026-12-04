/**
 * chunk-collector.ts — pure, any-order accumulator for TILES QR chunks.
 *
 * The camera HUD, PNG dropzone, stream receiver, and multi-sheet scanner all
 * feed raw QR strings into this collector. It validates the 6-byte binary
 * header and CRC16, deduplicates by FrameIndex, and never decompresses or
 * verifies — that remains the codec's job. No DOM or browser globals.
 */

import { base45Decode } from './base45';
import { crc16 } from './crc16';

export interface CollectorProgress {
  collected: number;
  total: number | null;
}

export class ChunkCollector {
  private readonly chunks = new Map<number, string>();
  private ficheIdValue: number | null = null;
  private totalValue: number | null = null;

  /**
   * Validate and accept a Base45 chunk string.
   *
   * @returns true only when the chunk is new, CRC-valid, and consistent with
   *          the chunks already collected.
   */
  add(chunkStr: string): boolean {
    if (typeof chunkStr !== 'string' || chunkStr.length === 0) return false;

    let raw: Uint8Array;
    try {
      raw = base45Decode(chunkStr);
    } catch {
      return false;
    }

    if (raw.length < 6) return false;

    const ficheId = (raw[0] << 8) | raw[1];
    const frameIndex = raw[2];
    const totalFrames = raw[3];
    const storedCrc = (raw[4] << 8) | raw[5];
    const body = raw.subarray(6);

    if (totalFrames === 0) return false;
    if (frameIndex >= totalFrames) return false;

    const crcInput = new Uint8Array(4 + body.length);
    crcInput.set(raw.subarray(0, 4), 0);
    crcInput.set(body, 4);
    if (crc16(crcInput) !== storedCrc) return false;

    if (this.ficheIdValue !== null && this.ficheIdValue !== ficheId) return false;
    if (this.totalValue !== null && this.totalValue !== totalFrames) return false;
    if (this.chunks.has(frameIndex)) return false;

    this.ficheIdValue = ficheId;
    this.totalValue = totalFrames;
    this.chunks.set(frameIndex, chunkStr);
    return true;
  }

  progress(): CollectorProgress {
    return { collected: this.chunks.size, total: this.totalValue };
  }

  isComplete(): boolean {
    return this.totalValue !== null && this.chunks.size === this.totalValue;
  }

  /** Chunk strings sorted by FrameIndex, ready for `decode()`. */
  toArray(): string[] {
    return Array.from(this.chunks.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, chunk]) => chunk);
  }

  /** Whether a specific frame has already been locked. */
  hasFrame(frameIndex: number): boolean {
    return this.chunks.has(frameIndex);
  }

  /** uint16 FicheID established by the first accepted chunk. */
  getFicheId(): number | null {
    return this.ficheIdValue;
  }

  reset(): void {
    this.chunks.clear();
    this.ficheIdValue = null;
    this.totalValue = null;
  }
}

// ---------------------------------------------------------------------------
// Shared display helpers (pure, no DOM)
// ---------------------------------------------------------------------------

export function formatFicheId(ficheId: number | null | undefined): string {
  if (ficheId === null || ficheId === undefined) return '0x----';
  return `0x${ficheId.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function shortHash(hash: string, chars = 16): string {
  return hash.slice(0, chars).toUpperCase();
}

export function groupHex(value: string, group = 4): string {
  const upper = value.toUpperCase();
  const parts: string[] = [];
  for (let i = 0; i < upper.length; i += group) {
    parts.push(upper.slice(i, i + group));
  }
  return parts.join(' ');
}

export type JsonTokenKind = 'key' | 'string' | 'number' | 'literal' | 'punct' | 'space';

export interface JsonToken {
  kind: JsonTokenKind;
  text: string;
}

/**
 * Tokenize JSON source for a highlighted `<pre>` without injecting HTML.
 * Malformed input is returned as a single string token.
 */
export function tokenizeJson(input: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  let i = 0;

  const push = (kind: JsonTokenKind, text: string): void => {
    tokens.push({ kind, text });
  };

  while (i < input.length) {
    const ch = input[i];

    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t') {
      let j = i + 1;
      while (j < input.length && /[ \n\r\t]/.test(input[j])) j++;
      push('space', input.slice(i, j));
      i = j;
      continue;
    }

    if (ch === '"') {
      let j = i + 1;
      let escaped = false;
      while (j < input.length) {
        const c = input[j];
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
        } else if (c === '"') {
          j++;
          break;
        }
        j++;
      }
      const text = input.slice(i, j);
      let k = j;
      while (k < input.length && /[ \n\r\t]/.test(input[k])) k++;
      push(input[k] === ':' ? 'key' : 'string', text);
      i = j;
      continue;
    }

    if ('{}[],:'.includes(ch)) {
      push('punct', ch);
      i++;
      continue;
    }

    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(input.slice(i));
      if (match) {
        push('number', match[0]);
        i += match[0].length;
        continue;
      }
    }

    let j = i + 1;
    while (j < input.length && !/[ \n\r\t{}[\],:]/.test(input[j])) j++;
    const word = input.slice(i, j);
    if (word === 'true' || word === 'false' || word === 'null') {
      push('literal', word);
    } else {
      push('string', word);
    }
    i = j;
  }

  return tokens;
}

/** Pretty-print a JSON string for token rendering; falls back to raw text. */
export function tokenizeJsonString(body: string): JsonToken[] {
  try {
    return tokenizeJson(JSON.stringify(JSON.parse(body), null, 2));
  } catch {
    return tokenizeJson(body);
  }
}
