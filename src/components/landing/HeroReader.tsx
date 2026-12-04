'use client';

import { useRef, useState } from 'react';
import { FicheMarquee } from './FicheMarquee';
import { Telemetry } from './Telemetry';
import { decodeChunks, decodeSheetImage, type DecodeSheetStats } from '@/lib/decode-sheet';
import type { DecodeResult } from '@/lib/fiche-codec';
import { DEMO_FICHES, type DemoFiche } from '@/data/demo-fiches';

export function HeroReader() {
  const [result, setResult] = useState<DecodeResult | null>(null);
  const [stats, setStats] = useState<DecodeSheetStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function runChunks(chunks: string[]): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const decoded = await decodeChunks(chunks);
      setResult(decoded.result);
      setStats(decoded.stats);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'DECODE FAILED');
      setResult(null);
      setStats(null);
    } finally {
      setBusy(false);
    }
  }

  async function runFile(file: File): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const decoded = await decodeSheetImage(file);
      setResult(decoded.result);
      setStats(decoded.stats);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'DECODE FAILED');
      setResult(null);
      setStats(null);
    } finally {
      setBusy(false);
    }
  }

  function onSelect(fiche: DemoFiche): void {
    void runChunks(fiche.chunks);
  }

  return (
    <div className="border border-rule bg-surface">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule p-5 md:p-6">
        <h3 className="font-sans text-2xl font-light tracking-[-0.03em] text-ink md:text-3xl">
          Drop a card.
        </h3>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
          {busy ? 'reading...' : 'ready'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="border-b border-rule p-5 md:p-6 lg:border-b-0 lg:border-r">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const demoId = event.dataTransfer.getData('text/plain');
              const demo = DEMO_FICHES.find((fiche) => fiche.id === demoId);
              if (demo) {
                void runChunks(demo.chunks);
                return;
              }
              const file = event.dataTransfer.files[0];
              if (file) void runFile(file);
            }}
            className={`flex min-h-[230px] flex-col items-center justify-center border border-dashed p-6 text-center transition-colors ${
              dragging ? 'border-ink bg-white' : 'border-rule bg-paper'
            }`}
          >
            <p className="font-sans text-[18px] font-light tracking-[-0.02em] text-ink">
              PNG or .fiche
            </p>
            <p className="mt-2 max-w-[26ch] font-sans text-[14px] leading-relaxed text-muted">
              Or choose a demo card below.
            </p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="mt-4 inline-flex min-h-10 items-center rounded-full bg-ink px-5 py-2 font-sans text-[13px] font-normal text-paper hover:bg-accent"
            >
              Select a card
            </button>
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,.fiche"
              aria-label="Upload a card PNG or .fiche file"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void runFile(file);
              }}
            />
          </div>

        </div>

        <div className="p-5 md:p-6">
          {error ? (
            <p className="border border-accent/40 bg-accent/5 p-3 font-mono text-[11px] uppercase tracking-[0.12em] text-accent">
              [err] {error}
            </p>
          ) : null}

          {stats ? (
            <Telemetry
              rawBytes={stats.rawBytes}
              compressedBytes={stats.compressedBytes}
              collected={stats.collected}
              total={stats.total}
              trust={stats.trust}
            />
          ) : (
            <div className="border border-rule bg-paper p-4 font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
              [--] awaiting optical input
            </div>
          )}

          {result?.status === 'tampered' ? (
            <div className="mt-4 border border-accent bg-accent/5 p-4">
              <p className="font-sans text-sm font-medium tracking-[-0.01em] text-accent">
                Integrity failure — signature mismatch
              </p>
              <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-accent/80">
                reason: {result.reason} / content not rendered
              </p>
            </div>
          ) : null}

          {result && (result.status === 'verified' || result.status === 'anonymous') ? (
            <div className="mt-4 border border-rule bg-paper p-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                {result.status === 'verified' ? result.trust : 'anonymous'}
              </p>
              <h4 className="mt-1 font-sans text-lg font-medium tracking-[-0.025em] text-ink">
                {result.manifest.meta.title}
              </h4>
              <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                {result.manifest.type} / {result.manifest.pages.length} pages /{' '}
                {result.issuerFingerprint ?? 'no issuer'}
              </p>
              <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap border border-rule bg-white p-3 font-mono text-[11px] leading-relaxed text-ink">
                {result.manifest.pages[0]?.body.slice(0, 900) ?? '[empty]'}
              </pre>
              <a
                href="/reader"
                className="mt-3 inline-flex min-h-10 items-center rounded-full border border-ink/30 px-4 py-2 font-sans text-[12px] font-medium text-ink hover:border-ink hover:bg-ink hover:text-paper"
              >
                Open full reader
              </a>
            </div>
          ) : null}
        </div>
      </div>

      <div className="border-t border-rule p-5 md:p-6">
        <p className="mb-3 font-sans text-[15px] font-light text-muted">Try a demo card</p>
        <FicheMarquee onSelect={onSelect} />
      </div>
    </div>
  );
}
