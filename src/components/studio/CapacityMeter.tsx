'use client';

import { useEffect, useState } from 'react';
import {
  encode,
  type EncodeResult,
  type Manifest,
  type SheetSize,
} from '@/lib/fiche-codec';
import { webCryptoOps } from '@/lib/crypto-utils';
import { webCompressionOps } from '@/lib/compression-ops';
import { getSheetPlan, sheetSizeLabel, sheetUnitLabel } from '@/lib/sheet-layout';

const OPS = { ...webCryptoOps, ...webCompressionOps };
const DEBOUNCE_MS = 250;

export interface CapacityMeterProps {
  manifest: Manifest;
  sheetSize: SheetSize;
}

function describeError(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String((error as { code: unknown }).code);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return `${code} — ${message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function formatBytes(value: number): string {
  return `${value.toLocaleString('en-US')} B`;
}

function TelemetryLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule py-2 last:border-b-0">
      <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">{label}</dt>
      <dd className="font-mono text-[11px] tracking-[0.02em] text-ink">{value}</dd>
    </div>
  );
}

function PlaceholderLine({ label }: { label: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule py-2 last:border-b-0">
      <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">{label}</dt>
      <dd className="font-mono text-[11px] tracking-[0.02em] text-muted">—</dd>
    </div>
  );
}

/**
 * Live capacity meter. Runs a real anonymous `encode` on a 250ms debounce so
 * the compressed size, chunk count, and sheet count are not estimates.
 */
export function CapacityMeter({ manifest, sheetSize }: CapacityMeterProps) {
  const [result, setResult] = useState<EncodeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPending(true);
      void encode(manifest, null, null, OPS)
        .then((next) => {
          if (cancelled) return;
          setResult(next);
          setError(null);
        })
        .catch((caught: unknown) => {
          if (cancelled) return;
          setResult(null);
          setError(describeError(caught));
        })
        .finally(() => {
          if (cancelled) return;
          setPending(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [manifest]);

  const sizeLabel = sheetSizeLabel(sheetSize);
  const unit = sheetUnitLabel(sheetSize);
  const plan = result ? getSheetPlan(sheetSize, result.totalFrames) : [];
  const pageCount = plan.length;
  const firstPage = plan[0];
  const ratio =
    result && result.stats.rawBytes > 0
      ? Math.round((result.stats.compressedBytes / result.stats.rawBytes) * 100)
      : null;

  const stateLabel =
    pending || (!result && !error) ? 'Measuring' : error ? 'Invalid manifest' : 'Measured';

  return (
    <div className="font-mono" role="status" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-3">
        <span className="text-[9px] uppercase tracking-[0.16em] text-muted">
          CAPACITY / {sizeLabel}
        </span>
        <span
          className={`text-[9px] uppercase tracking-[0.14em] ${
            error ? 'text-accent' : 'text-muted'
          }`}
        >
          {stateLabel}
        </span>
      </div>

      <dl className="mt-2">
        {result ? (
          <>
            <TelemetryLine label="JSON" value={formatBytes(result.stats.rawBytes)} />
            <TelemetryLine
              label="COMPRESS"
              value={`${formatBytes(result.stats.compressedBytes)}${
                ratio === null ? '' : ` / ${ratio}%`
              }`}
            />
            <TelemetryLine label="PAYLOAD" value={formatBytes(result.stats.payloadBytes)} />
            <TelemetryLine label="CHUNKS" value={String(result.totalFrames).padStart(3, '0')} />
            <TelemetryLine
              label={unit === 'card' ? 'CARDS' : 'SHEETS'}
              value={`${String(pageCount).padStart(3, '0')} / ${
                firstPage ? `${firstPage.cols}x${firstPage.rows}` : '—'
              } ${sizeLabel}`}
            />
          </>
        ) : (
          <>
            <PlaceholderLine label="JSON" />
            <PlaceholderLine label="COMPRESS" />
            <PlaceholderLine label="PAYLOAD" />
            <PlaceholderLine label="CHUNKS" />
            <PlaceholderLine label="SHEETS" />
          </>
        )}
      </dl>

      {error ? (
        <p className="mt-3 break-words border border-accent/40 bg-accent/5 px-3 py-2 text-[9px] uppercase leading-relaxed tracking-[0.06em] text-accent">
          {error}
        </p>
      ) : null}

      {result && result.totalFrames > 200 ? (
        <p className="mt-3 border border-accent/40 bg-accent/5 px-3 py-2 text-[9px] uppercase leading-relaxed tracking-[0.08em] text-accent">
          Large issue — approaching the 255-frame codec ceiling.
        </p>
      ) : null}
    </div>
  );
}

export default CapacityMeter;
