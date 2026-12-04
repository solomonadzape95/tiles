'use client';

import { useEffect, useRef, useState } from 'react';
import { create as createQr } from 'qrcode';
import { type EncodeResult, type Manifest, type SheetSize } from '@/lib/fiche-codec';
import {
  SHEET_PIXELS,
  cardMetaLine,
  clampSheetIndex,
  getCardGeometry,
  getSheetPlan,
  getSheetTheme,
  sheetSizeLabel,
  sheetUnitLabel,
  type SheetTheme,
  type SheetThemeSpec,
} from '@/lib/sheet-layout';

export interface SheetCanvasProps {
  encodeResult: EncodeResult;
  manifest: Manifest;
  sheetSize: SheetSize;
  sheetIndex: number;
  theme: SheetTheme;
  className?: string;
  onReady?: (canvas: HTMLCanvasElement) => void;
}

export interface RenderSheetOptions {
  encodeResult: EncodeResult;
  manifest: Manifest;
  sheetSize: SheetSize;
  sheetIndex: number;
  theme: SheetTheme;
  /** Lets a React effect abandon a stale render between frames. */
  isCancelled?: () => boolean;
}

function mono(weight: number, size: number): string {
  return `${weight} ${Math.max(1, Math.round(size))}px "JetBrains Mono", monospace`;
}

function sans(weight: number, size: number): string {
  return `${weight} ${Math.max(1, Math.round(size))}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const candidate = `${text.slice(0, middle)}...`;
    if (ctx.measureText(candidate).width <= maxWidth) low = middle;
    else high = middle - 1;
  }
  return `${text.slice(0, low)}...`;
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function drawDither(
  ctx: CanvasRenderingContext2D,
  theme: SheetThemeSpec,
  x: number,
  y: number,
  width: number,
  height: number,
  scale: number
): void {
  if (theme.pattern !== 'dither') return;
  const step = Math.max(4, Math.round(7 * scale));
  ctx.fillStyle = '#191919';
  for (let row = 0; row * step < height; row++) {
    for (let col = 0; col * step < width; col++) {
      if ((row + col) % 2 === 0) {
        ctx.fillRect(x + col * step, y + row * step, step, step);
      }
    }
  }
}

function drawWatermark(
  ctx: CanvasRenderingContext2D,
  theme: SheetThemeSpec,
  geometry: ReturnType<typeof getCardGeometry>
): void {
  if (theme.pattern === 'dither') return;
  ctx.save();
  ctx.globalAlpha = 0.04;
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = sans(600, geometry.cardW * 0.94);
  ctx.fillText('T', geometry.cardW / 2, geometry.cardH * 0.63);
  ctx.restore();
}

function drawHeading(
  ctx: CanvasRenderingContext2D,
  args: {
    theme: SheetThemeSpec;
    geometry: ReturnType<typeof getCardGeometry>;
    manifest: Manifest;
    meta: string;
  }
): void {
  const { theme, geometry, manifest, meta } = args;
  const { titleX, titleY, titleSize, titleMaxW, metaY, metaSize, cardW, pad } = geometry;

  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = sans(500, titleSize);
  const title = fitText(ctx, manifest.meta.title, titleMaxW);
  ctx.fillText(title, titleX, titleY);

  ctx.globalAlpha = 0.68;
  ctx.font = mono(400, metaSize);
  ctx.fillText(fitText(ctx, meta, cardW - pad * 2), titleX, metaY);
  ctx.globalAlpha = 1;
}

function drawLogo(
  ctx: CanvasRenderingContext2D,
  theme: SheetThemeSpec,
  geometry: ReturnType<typeof getCardGeometry>
): void {
  const { logoX, logoY, logoSize } = geometry;
  ctx.fillStyle = theme.ink;
  ctx.fillRect(logoX, logoY, logoSize, logoSize);
  ctx.fillStyle = theme.stock;
  ctx.font = sans(600, logoSize * 0.7);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('T', logoX + logoSize / 2, logoY + logoSize * 0.54);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

function drawQr(
  ctx: CanvasRenderingContext2D,
  args: {
    x: number;
    y: number;
    size: number;
    chunk: string;
    theme: SheetThemeSpec;
  }
): void {
  const { x, y, size, chunk, theme } = args;
  const qr = createQr(chunk, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const quietZone = 4;
  const moduleCount = modules.size + quietZone * 2;
  const modulePx = Math.floor(size / moduleCount);
  if (modulePx < 1) throw new Error('QR tile is too small to resolve');

  const drawSize = modulePx * moduleCount;
  const originX = x + Math.floor((size - drawSize) / 2);
  const originY = y + Math.floor((size - drawSize) / 2);

  ctx.fillStyle = theme.qrLight;
  ctx.fillRect(originX, originY, drawSize, drawSize);

  ctx.fillStyle = theme.qrDark;
  for (let row = 0; row < modules.size; row++) {
    const rowOffset = row * modules.size;
    for (let col = 0; col < modules.size; col++) {
      if (modules.data[rowOffset + col]) {
        ctx.fillRect(
          originX + (col + quietZone) * modulePx,
          originY + (row + quietZone) * modulePx,
          modulePx,
          modulePx
        );
      }
    }
  }
}

function drawEmpty(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  theme: SheetThemeSpec
): void {
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = Math.max(1, Math.round(size * 0.006));
  const arm = size * 0.1;
  ctx.beginPath();
  ctx.moveTo(x + size / 2 - arm, y + size / 2);
  ctx.lineTo(x + size / 2 + arm, y + size / 2);
  ctx.moveTo(x + size / 2, y + size / 2 - arm);
  ctx.lineTo(x + size / 2, y + size / 2 + arm);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/**
 * Draw one card into an existing canvas. Stock fills the card; there is no
 * outer frame, no sticker, and no footer band.
 */
export async function renderSheet(
  canvas: HTMLCanvasElement,
  options: RenderSheetOptions
): Promise<void> {
  const { encodeResult, manifest, sheetSize, sheetIndex, theme, isCancelled } = options;
  const pixels = SHEET_PIXELS[sheetSize];
  const plan = getSheetPlan(sheetSize, encodeResult.totalFrames);
  const pageCount = plan.length;
  const themeSpec = getSheetTheme(theme);

  canvas.width = pixels.width;
  canvas.height = pixels.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // A font failure must not block the sheet.
    }
  }
  if (isCancelled?.()) return;

  const { width, height } = pixels;
  const safeIndex = clampSheetIndex(sheetIndex, pageCount);
  const page = plan[safeIndex];
  if (!page) throw new Error('No card page to render');
  const geometry = getCardGeometry(width, height, page.cols, page.rows);
  const meta = cardMetaLine({
    type: manifest.type,
    ficheId: encodeResult.ficheId,
    totalFrames: encodeResult.totalFrames,
    sheetSize,
    page,
    pageCount,
  });
  const scale = width / 1240;

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.globalAlpha = 1;

  ctx.fillStyle = themeSpec.stock;
  ctx.fillRect(0, 0, width, height);
  drawDither(ctx, themeSpec, 0, 0, width, height, scale);
  drawWatermark(ctx, themeSpec, geometry);

  drawHeading(ctx, { theme: themeSpec, geometry, manifest, meta });
  drawLogo(ctx, themeSpec, geometry);

  for (let row = 0; row < page.rows; row++) {
    for (let col = 0; col < page.cols; col++) {
      if (isCancelled?.()) return;
      const cellIndex = row * page.cols + col;
      const frameIndex = page.start + cellIndex;
      const chunk = encodeResult.chunks[frameIndex];
      const x = geometry.gridX + col * (geometry.cell + geometry.gap);
      const y = geometry.gridY + row * (geometry.cell + geometry.gap);

      if (cellIndex < page.count && chunk !== undefined) {
        drawQr(ctx, { x, y, size: geometry.cell, chunk, theme: themeSpec });
      } else {
        drawEmpty(ctx, x, y, geometry.cell, themeSpec);
      }

      if (cellIndex % 6 === 5) {
        await yieldToBrowser();
        if (isCancelled?.()) return;
      }
    }
  }
}

export async function renderSheetToCanvas(
  options: Omit<RenderSheetOptions, 'isCancelled'>
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  await renderSheet(canvas, options);
  return canvas;
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG export failed: canvas.toBlob returned null'));
    }, 'image/png');
  });
}

export async function renderSheetToPngBytes(
  options: Omit<RenderSheetOptions, 'isCancelled'>
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  try {
    await renderSheet(canvas, options);
    const blob = await canvasToPngBlob(canvas);
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function SheetCanvas({
  encodeResult,
  manifest,
  sheetSize,
  sheetIndex,
  theme,
  className,
  onReady,
}: SheetCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onReadyRef = useRef(onReady);
  const [status, setStatus] = useState<'rendering' | 'ready' | 'error'>('rendering');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  const plan = getSheetPlan(sheetSize, encodeResult.totalFrames);
  const pageCount = plan.length;
  const safeIndex = clampSheetIndex(sheetIndex, pageCount);
  const page = plan[safeIndex];
  const unit = sheetUnitLabel(sheetSize);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    setStatus('rendering');
    setError(null);

    void renderSheet(canvas, {
      encodeResult,
      manifest,
      sheetSize,
      sheetIndex: safeIndex,
      theme,
      isCancelled: () => cancelled,
    })
      .then(() => {
        if (cancelled) return;
        setStatus('ready');
        onReadyRef.current?.(canvas);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setStatus('error');
        setError(caught instanceof Error ? caught.message : String(caught));
      });

    return () => {
      cancelled = true;
    };
  }, [encodeResult, manifest, sheetSize, safeIndex, theme]);

  const pixels = SHEET_PIXELS[sheetSize];

  return (
    <div className={className}>
      <div className="border border-rule bg-surface p-2 sm:p-3">
        <div className="relative">
          <canvas
            ref={canvasRef}
            width={pixels.width}
            height={pixels.height}
            className="block h-auto w-full"
            role="img"
            aria-label={`Printed ${unit} ${safeIndex + 1} of ${pageCount}, ${
              page
                ? page.count === 1
                  ? `frame ${page.start + 1} of ${encodeResult.totalFrames}`
                  : `frames ${page.start + 1}–${page.end} of ${encodeResult.totalFrames}`
                : `${encodeResult.totalFrames} frames`
            }, ${page?.cols ?? 1}×${page?.rows ?? 1} ${sheetSizeLabel(sheetSize)}, ${
              getSheetTheme(theme).label
            }`}
          />
          {status === 'rendering' ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-paper/80">
              <span className="border border-rule bg-surface px-3 py-2 font-mono text-[9px] uppercase tracking-[0.18em] text-muted">
                Rendering
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {status === 'error' ? (
        <p
          className="mt-3 break-words border border-accent/40 bg-accent/5 px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-[0.06em] text-accent"
          role="alert"
        >
          Print render failed — {error}
        </p>
      ) : null}
    </div>
  );
}

export default SheetCanvas;
