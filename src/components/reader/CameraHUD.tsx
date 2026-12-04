'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Position } from 'zxing-wasm/reader';
import { ChunkCollector, formatFicheId } from '@/lib/chunk-collector';
import { ChunkProgress } from './ChunkProgress';
import { DropZone } from './DropZone';

interface CameraHUDProps {
  onComplete: (chunks: string[]) => void;
  onCancel?: () => void;
  onProgress?: (collected: number, total: number | null) => void;
}

type ZxingReader = typeof import('zxing-wasm/reader');
type CameraStatus = 'starting' | 'live' | 'denied';

interface DetectedBox {
  position: Position;
  at: number;
}

const MUTE_KEY = 'tiles_v1_reader_muted';
const SCAN_INTERVAL_MS = 1000 / 6;

const BTN =
  'inline-flex min-h-12 min-w-12 items-center justify-center border border-phosphor/40 bg-dim px-3 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-phosphor transition-colors hover:bg-phosphor/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor';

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

function readStoredMute(): boolean {
  try {
    const stored = window.localStorage.getItem(MUTE_KEY);
    return stored === null ? true : stored === '1';
  } catch {
    return true;
  }
}

/**
 * Live pan-and-collect HUD.
 *
 * Layout contract: 100dvh root, 60dvh viewfinder, 40dvh control zone, no
 * vertical page scroll at 375/390/412 px. The overlay grid and detection boxes
 * are canvas-only; no DOM nodes are added per frame.
 */
export function CameraHUD({ onComplete, onCancel, onProgress }: CameraHUDProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const collectorRef = useRef<ChunkCollector | null>(null);
  if (collectorRef.current === null) collectorRef.current = new ChunkCollector();

  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const nextScanAtRef = useRef(0);
  const lastDrawRef = useRef(0);
  const boxesRef = useRef<DetectedBox[]>([]);
  const scanSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const flashUntilRef = useRef(0);
  const totalRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const decoderErrorRef = useRef(false);
  const reducedMotionRef = useRef(false);
  const muteRef = useRef(true);
  const audioRef = useRef<AudioContext | null>(null);

  const onCompleteRef = useRef(onComplete);
  const onCancelRef = useRef(onCancel);
  const onProgressRef = useRef(onProgress);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);

  const [status, setStatus] = useState<CameraStatus>('starting');
  const [decoderError, setDecoderError] = useState(false);
  const [progress, setProgress] = useState<{ collected: number; total: number | null }>({
    collected: 0,
    total: null,
  });
  const [ficheId, setFicheId] = useState<number | null>(null);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const stored = readStoredMute();
    muteRef.current = stored;
    setMuted(stored);
  }, []);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = query.matches;
    const onChange = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches;
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const ensureAudio = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    let ctx = audioRef.current;
    if (!ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return null;
      try {
        ctx = new Ctor();
        audioRef.current = ctx;
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    return ctx;
  }, []);

  const playClick = useCallback(() => {
    if (muteRef.current) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1900, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.04);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
    } catch {
      // Audio feedback is non-essential.
    }
  }, [ensureAudio]);

  const toggleMute = useCallback(() => {
    const next = !muteRef.current;
    muteRef.current = next;
    setMuted(next);
    try {
      window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    } catch {
      // Persistence is best-effort.
    }
    if (!next) {
      ensureAudio();
      playClick();
    }
  }, [ensureAudio, playClick]);

  useEffect(() => {
    let cancelled = false;
    let localStream: MediaStream | null = null;

    const drawOverlay = (now: number): void => {
      const canvas = overlayRef.current;
      const video = videoRef.current;
      if (!canvas || !video) return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetWidth = Math.max(1, Math.round(rect.width * dpr));
      const targetHeight = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetWidth) canvas.width = targetWidth;
      if (canvas.height !== targetHeight) canvas.height = targetHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);

      if (now < flashUntilRef.current) {
        ctx.fillStyle = 'rgba(57,255,20,0.16)';
        ctx.fillRect(0, 0, rect.width, rect.height);
      }

      const collector = collectorRef.current;
      const total = totalRef.current;
      const dims = total !== null && total > 12 ? { cols: 4, rows: 6 } : { cols: 3, rows: 4 };
      const cellWidth = rect.width / dims.cols;
      const cellHeight = rect.height / dims.rows;
      const fontSize = Math.max(9, Math.min(13, rect.width * 0.024));
      ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
      ctx.textBaseline = 'top';

      for (let row = 0; row < dims.rows; row++) {
        for (let col = 0; col < dims.cols; col++) {
          const frame = row * dims.cols + col;
          const locked =
            total !== null && frame < total && (collector?.hasFrame(frame) ?? false);
          const x = col * cellWidth;
          const y = row * cellHeight;

          ctx.fillStyle = locked ? 'rgba(57,255,20,0.09)' : 'rgba(255,176,0,0.02)';
          ctx.fillRect(x, y, cellWidth, cellHeight);

          ctx.strokeStyle = locked ? 'rgba(57,255,20,0.55)' : 'rgba(255,176,0,0.16)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, cellWidth - 1, cellHeight - 1);

          const label = `${String.fromCharCode(65 + row)}${col + 1}`;
          ctx.fillStyle = locked ? 'rgba(57,255,20,0.95)' : 'rgba(255,176,0,0.45)';
          ctx.fillText(label, x + 6, y + 6);

          if (locked) {
            ctx.strokeStyle = 'rgba(57,255,20,0.9)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x + cellWidth - 18, y + 10);
            ctx.lineTo(x + cellWidth - 12, y + 16);
            ctx.lineTo(x + cellWidth - 5, y + 6);
            ctx.stroke();
          }
        }
      }

      const probe = scanSizeRef.current;
      const intrinsicWidth = video.videoWidth;
      const intrinsicHeight = video.videoHeight;
      if (probe.width === 0 || probe.height === 0) return;
      if (intrinsicWidth === 0 || intrinsicHeight === 0) return;

      const coverScale = Math.max(
        rect.width / intrinsicWidth,
        rect.height / intrinsicHeight
      );
      const drawWidth = intrinsicWidth * coverScale;
      const drawHeight = intrinsicHeight * coverScale;
      const offsetX = (rect.width - drawWidth) / 2;
      const offsetY = (rect.height - drawHeight) / 2;
      const mapX = (value: number) => offsetX + (value / probe.width) * drawWidth;
      const mapY = (value: number) => offsetY + (value / probe.height) * drawHeight;

      for (const box of boxesRef.current) {
        if (now - box.at > 700) continue;
        const { topLeft, topRight, bottomRight, bottomLeft } = box.position;
        ctx.beginPath();
        ctx.moveTo(mapX(topLeft.x), mapY(topLeft.y));
        ctx.lineTo(mapX(topRight.x), mapY(topRight.y));
        ctx.lineTo(mapX(bottomRight.x), mapY(bottomRight.y));
        ctx.lineTo(mapX(bottomLeft.x), mapY(bottomLeft.y));
        ctx.closePath();
        ctx.fillStyle = 'rgba(57,255,20,0.10)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(57,255,20,0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    };

    const scanFrame = async (now: number): Promise<void> => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      const intrinsicWidth = video.videoWidth;
      const intrinsicHeight = video.videoHeight;
      if (intrinsicWidth === 0 || intrinsicHeight === 0) return;

      busyRef.current = true;
      nextScanAtRef.current = now + SCAN_INTERVAL_MS;

      try {
        let offscreen = offscreenRef.current;
        if (!offscreen) {
          offscreen = document.createElement('canvas');
          offscreenRef.current = offscreen;
        }

        const scale = Math.min(1, 1280 / intrinsicWidth);
        const width = Math.max(1, Math.round(intrinsicWidth * scale));
        const height = Math.max(1, Math.round(intrinsicHeight * scale));
        if (offscreen.width !== width) offscreen.width = width;
        if (offscreen.height !== height) offscreen.height = height;

        const ctx = offscreen.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, width, height);
        const imageData = ctx.getImageData(0, 0, width, height);
        scanSizeRef.current = { width, height };

        const { readBarcodesFromImageData } = await loadReader();
        const results = await readBarcodesFromImageData(imageData, {
          formats: ['QRCode'],
          tryHarder: true,
          maxNumberOfSymbols: 32,
        });
        if (cancelled) return;

        const stamp = performance.now();
        const fresh = results
          .filter((result) => result.isValid)
          .map((result) => ({ position: result.position, at: stamp }));
        boxesRef.current = [
          ...boxesRef.current.filter((box) => stamp - box.at < 700),
          ...fresh,
        ].slice(-32);

        const collector = collectorRef.current;
        if (!collector) return;
        let accepted = 0;
        for (const result of results) {
          if (!result.isValid) continue;
          if (collector.add(result.text)) accepted++;
        }

        if (accepted > 0) {
          const next = collector.progress();
          totalRef.current = next.total;
          setProgress(next);
          setFicheId(collector.getFicheId());
          onProgressRef.current?.(next.collected, next.total);
          flashUntilRef.current = performance.now() + (reducedMotionRef.current ? 0 : 140);
          playClick();

          if (collector.isComplete() && !completedRef.current) {
            completedRef.current = true;
            onCompleteRef.current(collector.toArray());
          }
        }

        if (decoderErrorRef.current) {
          decoderErrorRef.current = false;
          setDecoderError(false);
        }
      } catch {
        if (!cancelled && !decoderErrorRef.current) {
          decoderErrorRef.current = true;
          setDecoderError(true);
        }
      } finally {
        busyRef.current = false;
      }
    };

    const frame = (now: number): void => {
      if (cancelled) return;
      rafRef.current = requestAnimationFrame(frame);

      if (now - lastDrawRef.current >= 100) {
        lastDrawRef.current = now;
        drawOverlay(now);
      }

      if (
        now >= nextScanAtRef.current &&
        !busyRef.current &&
        (videoRef.current?.readyState ?? 0) >= 2
      ) {
        void scanFrame(now);
      }
    };

    const start = async (): Promise<void> => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Camera API unavailable');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        localStream = stream;
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setStatus('live');
        rafRef.current = requestAnimationFrame(frame);
      } catch {
        if (!cancelled) setStatus('denied');
      }
    };

    void start();

    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      busyRef.current = false;
      if (localStream) {
        localStream.getTracks().forEach((track) => track.stop());
      }
      streamRef.current = null;
      const video = videoRef.current;
      if (video) {
        video.srcObject = null;
      }
      if (audioRef.current) {
        void audioRef.current.close().catch(() => undefined);
        audioRef.current = null;
      }
    };
  }, [playClick]);

  const handleDropComplete = useCallback((chunks: string[]) => {
    onCompleteRef.current(chunks);
  }, []);

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-void text-phosphor">
      <section
        aria-label="Camera viewfinder"
        className="relative h-[60dvh] w-full shrink-0 overflow-hidden bg-void"
      >
        <video
          ref={videoRef}
          className="absolute inset-0 h-full w-full object-cover"
          autoPlay
          muted
          playsInline
        />

        <canvas
          ref={overlayRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        <div className="pointer-events-none absolute left-3 top-3 border border-phosphor/30 bg-void/80 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-phosphor">
          {status === 'live' ? '[LIVE] OPTICAL FEED' : status === 'starting' ? '[--] REQUESTING CAMERA' : '[--] NO OPTICAL FEED'}
        </div>

        {status === 'starting' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-amber">
              ▓▓▓▓▓▓
            </p>
          </div>
        )}

        {status === 'denied' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center">
            <p className="font-mono text-xs uppercase leading-relaxed tracking-[0.14em] text-amber/70">
              OPTICAL PATH UNAVAILABLE
              <br />
              USE THE VIRTUAL READER BELOW
            </p>
          </div>
        )}
      </section>

      <section
        aria-label="Reader controls"
        className="flex h-[40dvh] min-h-0 w-full flex-col gap-2 overflow-y-auto border-t border-phosphor/30 bg-void px-3 py-3"
      >
        <ChunkProgress collected={progress.collected} total={progress.total} />

        <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.12em] text-amber/80">
          <span>FICHE-ID : {formatFicheId(ficheId)}</span>
          <span>CRC16 : {progress.collected > 0 ? 'PASS' : 'PENDING'}</span>
        </div>

        {status === 'denied' ? (
          <div className="min-h-0 flex-1">
            <p role="alert" className="mb-2 font-mono text-xs uppercase tracking-[0.12em] text-crimson">
              [ERR] CAMERA ACCESS DENIED
            </p>
            <DropZone
              compact
              onComplete={handleDropComplete}
              onProgress={(collected, total) => {
                setProgress({ collected, total });
                onProgressRef.current?.(collected, total);
              }}
            />
          </div>
        ) : (
          <>
            <p className="font-mono text-[10px] uppercase leading-relaxed tracking-[0.1em] text-amber/70">
              ALIGN SHEET WITH FRAME · TILES ARE COLLECTED IN ANY ORDER
            </p>

            {decoderError && (
              <p role="alert" className="font-mono text-[10px] uppercase tracking-[0.1em] text-crimson">
                [ERR] OPTICAL DECODER UNAVAILABLE
              </p>
            )}

            <div className="mt-auto grid grid-cols-2 gap-2">
              <button type="button" className={BTN} onClick={() => onCancelRef.current?.()}>
                [◼ CANCEL]
              </button>
              <button
                type="button"
                className={BTN}
                onClick={toggleMute}
                aria-pressed={!muted}
                aria-label={muted ? 'Enable lock click audio' : 'Mute lock click audio'}
              >
                {muted ? '[MUTED]' : '[AUDIO ON]'}
              </button>
            </div>
          </>
        )}

        {status === 'denied' && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={BTN} onClick={() => onCancelRef.current?.()}>
              [◼ CANCEL]
            </button>
            <button
              type="button"
              className={BTN}
              onClick={toggleMute}
              aria-pressed={!muted}
              aria-label={muted ? 'Enable lock click audio' : 'Mute lock click audio'}
            >
              {muted ? '[MUTED]' : '[AUDIO ON]'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
