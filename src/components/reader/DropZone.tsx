'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChunkCollector } from '@/lib/chunk-collector';
import { webCryptoOps } from '@/lib/crypto-utils';
import { decodeFicheFile, isFicheFile, payloadToChunks } from '@/lib/fiche-file';
import { ChunkProgress } from './ChunkProgress';

interface DropZoneProps {
  onComplete: (chunks: string[]) => void;
  onProgress?: (collected: number, total: number | null) => void;
  /** Smaller variant used inside the camera denial panel. */
  compact?: boolean;
  className?: string;
}

type ZxingReader = typeof import('zxing-wasm/reader');

let readerPromise: Promise<ZxingReader> | null = null;

function loadReader(): Promise<ZxingReader> {
  if (!readerPromise) {
    readerPromise = import('zxing-wasm/reader')
      .then((mod) => {
        mod.setZXingModuleOverrides({
          locateFile: (path, prefix) =>
            path.endsWith('.wasm') ? `/zxing/${path}` : prefix + path,
        });
        return mod;
      })
      .catch((error: unknown) => {
        readerPromise = null;
        throw error;
      });
  }
  return readerPromise;
}

const BTN =
  'inline-flex min-h-10 items-center justify-center rounded-full bg-ink px-4 py-2 font-sans text-[13px] font-medium tracking-[-0.01em] text-paper transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40';

const CLEAR_BTN =
  'inline-flex min-h-10 shrink-0 items-center justify-center rounded-full border border-ink/30 px-3 py-1.5 font-sans text-[12px] font-medium text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

/**
 * Virtual reader: drop a TILES sheet PNG and let zxing-wasm recover every QR
 * tile. Uses the same collector as the live camera, so partial scans across
 * camera, PNGs, and sheets accumulate.
 *
 * The widget is a self-contained paper module so it reads correctly both on
 * the light reader page and inside the dark camera denial panel.
 */
export function DropZone({
  onComplete,
  onProgress,
  compact = false,
  className = '',
}: DropZoneProps) {
  const collectorRef = useRef<ChunkCollector | null>(null);
  if (collectorRef.current === null) collectorRef.current = new ChunkCollector();

  const inputRef = useRef<HTMLInputElement | null>(null);
  const aliveRef = useRef(true);
  const busyRef = useRef(false);

  const [progress, setProgress] = useState<{ collected: number; total: number | null }>({
    collected: 0,
    total: null,
  });
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'err' | 'info'; text: string } | null>(
    null
  );

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const publish = useCallback(
    (nextMessage?: { tone: 'ok' | 'err' | 'info'; text: string }) => {
      const collector = collectorRef.current;
      if (!collector) return;
      const next = collector.progress();
      setProgress(next);
      onProgress?.(next.collected, next.total);
      if (nextMessage) setMessage(nextMessage);
    },
    [onProgress]
  );

  const processFile = useCallback(
    async (file: File) => {
      if (busyRef.current) return;

      const lowerName = file.name.toLowerCase();
      const isPng = file.type === 'image/png' || lowerName.endsWith('.png');
      const isFiche = lowerName.endsWith('.fiche');
      if (!isPng && !isFiche) {
        setMessage({ tone: 'err', text: 'UNSUPPORTED FILE — PNG OR .FICHE' });
        return;
      }

      const collector = collectorRef.current;
      if (!collector) return;

      busyRef.current = true;
      setBusy(true);

      if (isFiche) {
        setMessage({ tone: 'info', text: 'READING .FICHE' });
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (!isFicheFile(bytes)) {
            throw new Error('Unsupported fiche container');
          }
          const payload = decodeFicheFile(bytes);
          const chunkList = await payloadToChunks(payload, webCryptoOps.hash);
          if (!aliveRef.current) return;
          setMessage({ tone: 'ok', text: 'FICHE PAYLOAD RECOVERED' });
          onComplete(chunkList);
        } catch {
          if (aliveRef.current) {
            setMessage({ tone: 'err', text: 'FICHE FILE INVALID' });
          }
        } finally {
          busyRef.current = false;
          if (aliveRef.current) setBusy(false);
        }
        return;
      }

      setMessage({ tone: 'info', text: 'READING PNG' });

      try {
        const { readBarcodesFromImageFile } = await loadReader();
        const results = await readBarcodesFromImageFile(file, {
          formats: ['QRCode'],
          tryHarder: true,
          // A4 sheets are large; downscaling loses the small QR modules.
          tryDownscale: false,
          maxNumberOfSymbols: 64,
        });

        if (!aliveRef.current) return;

        let accepted = 0;
        for (const result of results) {
          if (!result.isValid) continue;
          if (collector.add(result.text)) accepted++;
        }

        if (accepted === 0) {
          const next = collector.progress();
          setProgress(next);
          setMessage(
            next.collected === 0
              ? { tone: 'err', text: 'NO TILES FOUND IN PNG' }
              : { tone: 'info', text: 'NO NEW TILES IN PNG' }
          );
          return;
        }

        publish({
          tone: 'ok',
          text: `LOCKED ${accepted} NEW TILE${accepted === 1 ? '' : 'S'}`,
        });

        if (collector.isComplete()) {
          onComplete(collector.toArray());
        }
      } catch {
        if (aliveRef.current) {
          setMessage({ tone: 'err', text: 'IMAGE DECODE FAILED' });
        }
      } finally {
        busyRef.current = false;
        if (aliveRef.current) setBusy(false);
      }
    },
    [onComplete, publish]
  );

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragActive(false);
      const file = event.dataTransfer.files?.[0];
      if (file) void processFile(file);
    },
    [processFile]
  );

  const toneClass =
    message?.tone === 'err'
      ? 'text-accent'
      : message?.tone === 'ok'
        ? 'text-ink'
        : 'text-muted';

  return (
    <div className={`w-full text-ink ${className}`}>
      <div className={`border border-rule bg-surface ${compact ? 'p-2' : 'p-3 md:p-4'}`}>
        <div
          onDragEnter={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            setDragActive(false);
          }}
          onDrop={handleDrop}
          className={`flex w-full flex-col items-center justify-center gap-3 border border-dashed px-4 text-center transition-colors ${
            dragActive ? 'border-ink bg-white' : 'border-rule bg-paper'
          } ${compact ? 'py-3' : 'py-6'}`}
        >
          <p className="font-sans text-[17px] font-light text-ink">
            Drop a card PNG or .fiche
          </p>

          <button
            type="button"
            className={BTN}
            onClick={() => inputRef.current?.click()}
            disabled={busy}
          >
            {busy ? 'Reading…' : 'Select file'}
          </button>

          <input
            ref={inputRef}
            type="file"
            accept="image/png,.png,.fiche,application/octet-stream"
            aria-label="Upload a card PNG or .fiche file"
            className="sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void processFile(file);
            }}
          />

          {!compact && (
            <p className="max-w-[44ch] font-sans text-[12px] leading-relaxed text-muted">
              Or drag a card PNG or .fiche here. Processed locally, zero network.
            </p>
          )}
        </div>

        {(progress.collected > 0 || progress.total !== null) && (
          <div className="mt-3 flex items-start gap-2">
            <ChunkProgress
              collected={progress.collected}
              total={progress.total}
              className="min-w-0 flex-1"
            />
            {progress.collected > 0 && (
              <button
                type="button"
                className={CLEAR_BTN}
                onClick={() => {
                  collectorRef.current?.reset();
                  setProgress({ collected: 0, total: null });
                  setMessage({ tone: 'info', text: 'COLLECTOR CLEARED' });
                  onProgress?.(0, null);
                }}
              >
                Clear
              </button>
            )}
          </div>
        )}

        {message && (
          <p
            role={message.tone === 'err' ? 'alert' : 'status'}
            aria-live="polite"
            className={`mt-2 font-mono text-[10px] uppercase tracking-[0.12em] ${toneClass}`}
          >
            {message.text}
          </p>
        )}
      </div>
    </div>
  );
}
