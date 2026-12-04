/**
 * decode-sheet.ts — shared PNG → QR frames → verified fiche path.
 *
 * Used by the landing hero and the Reader drop zone. Everything is local:
 * the zxing WASM is served from /zxing/zxing_reader.wasm and pre-cached by
 * the Service Worker.
 */

import { setZXingModuleOverrides, readBarcodesFromImageFile } from 'zxing-wasm/reader';
import { base45Decode } from './base45';
import { decode, type DecodeResult, type TrustState } from './fiche-codec';
import { webCryptoOps } from './crypto-utils';
import { webCompressionOps } from './compression-ops';

const ops = { ...webCryptoOps, ...webCompressionOps };
let configured = false;

function configureZXing(): void {
  if (configured) return;
  configured = true;
  setZXingModuleOverrides({
    locateFile: (path, prefix) => {
      if (path.endsWith('.wasm')) return `/zxing/${path}`;
      return prefix + path;
    },
  });
}

export interface DecodeSheetStats {
  rawBytes: number;
  compressedBytes: number;
  collected: number;
  total: number;
  trust: TrustState;
}

export interface DecodeSheetResult {
  chunks: string[];
  result: DecodeResult;
  stats: DecodeSheetStats;
}

function statsFor(chunks: string[], result: DecodeResult): DecodeSheetStats {
  let compressedBytes = 0;
  let total = 0;

  for (const chunk of chunks) {
    try {
      const raw = base45Decode(chunk);
      if (raw.length >= 6) {
        compressedBytes += Math.max(0, raw.length - 6);
        total = Math.max(total, raw[3]);
      }
    } catch {
      // decode() will surface the corruption; stats stay best-effort.
    }
  }

  compressedBytes = Math.max(0, compressedBytes - 96); // issuer + signature
  const rawBytes =
    result.status === 'verified' || result.status === 'anonymous'
      ? new TextEncoder().encode(JSON.stringify(result.manifest)).length
      : 0;

  const trust: TrustState =
    result.status === 'verified' ? result.trust : result.status;

  return {
    rawBytes,
    compressedBytes,
    collected: chunks.length,
    total: total || chunks.length,
    trust,
  };
}

export async function decodeChunks(chunks: string[]): Promise<DecodeSheetResult> {
  const result = await decode(chunks, ops);
  return { chunks, result, stats: statsFor(chunks, result) };
}

export async function decodeSheetImage(file: Blob): Promise<DecodeSheetResult> {
  configureZXing();
  const results = await readBarcodesFromImageFile(file, {
    formats: ['QRCode'],
    tryHarder: true,
    tryDownscale: false,
    maxNumberOfSymbols: 64,
  });
  const chunks = results.filter((result) => result.isValid).map((result) => result.text);
  if (chunks.length === 0) {
    throw new Error('NO QR FRAMES DETECTED');
  }
  return decodeChunks(chunks);
}

export async function decodeSheetUrl(url: string): Promise<DecodeSheetResult> {
  const response = await fetch(url, { cache: 'force-cache' });
  if (!response.ok) {
    throw new Error(`SHEET FETCH FAILED: ${response.status}`);
  }
  const blob = await response.blob();
  return decodeSheetImage(blob);
}
