/**
 * render-demo-sheets.ts
 *
 * Renders the five committed demo fiches as edge-to-edge A6 stock cards
 * (PNG + PDF + .fiche). One inset, title directly on stock, one T stamp, and
 * black QR modules on stock (or on a bright plate for the dither stock).
 */

import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEMO_FICHES } from '../src/data/demo-fiches';
import { base45Decode } from '../src/lib/base45';
import { chunksToPayload, encodeFicheFile } from '../src/lib/fiche-file';
import {
  SHEET_PIXELS,
  cardMetaLine,
  getCardGeometry,
  getSheetPlan,
  getSheetTheme,
  type SheetTheme,
  type SheetThemeSpec,
} from '../src/lib/sheet-layout';

const WIDTH = SHEET_PIXELS['3x4-A6'].width;
const HEIGHT = SHEET_PIXELS['3x4-A6'].height;

const THEME_BY_ID: Record<string, SheetTheme> = {
  'indie-zine': 'amber',
  'medical-dossier': 'cyanotype',
  'field-manual': 'acid-lime',
  'tampered-dossier': 'obsidian',
  'year-archive': 'thermal-white',
};

function fitText(ctx: SKRSContext2D, text: string, maxWidth: number): string {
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

function drawWatermark(
  ctx: SKRSContext2D,
  theme: SheetThemeSpec,
  geometry: ReturnType<typeof getCardGeometry>
): void {
  if (theme.pattern === 'dither') return;
  ctx.save();
  ctx.globalAlpha = 0.04;
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.round(geometry.cardW * 0.94)}px "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText('T', geometry.cardW / 2, geometry.cardH * 0.63);
  ctx.restore();
}

function drawDither(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  width: number,
  height: number
): void {
  const step = 7;
  ctx.fillStyle = '#191919';
  for (let row = 0; row * step < height; row++) {
    for (let col = 0; col * step < width; col++) {
      if ((row + col) % 2 === 0) {
        ctx.fillRect(x + col * step, y + row * step, step, step);
      }
    }
  }
}

async function drawCard(fiche: (typeof DEMO_FICHES)[number]): Promise<{ png: Buffer; jpeg: Buffer }> {
  const theme = getSheetTheme(THEME_BY_ID[fiche.id] ?? 'amber');
  if (fiche.chunks.length !== 1) {
    throw new Error(`Demo ${fiche.id} must be one frame; got ${fiche.chunks.length}`);
  }
  const plan = getSheetPlan('3x4-A6', fiche.chunks.length);
  const page = plan[0];
  if (!page) throw new Error(`No page for demo fiche ${fiche.id}`);
  const geometry = getCardGeometry(WIDTH, HEIGHT, page.cols, page.rows);
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  const frameId = ficheIdOf(fiche.chunks[0]);
  const meta = cardMetaLine({
    type: fiche.type,
    ficheId: frameId,
    totalFrames: fiche.chunks.length,
    sheetSize: '3x4-A6',
    page,
    pageCount: plan.length,
  });

  // Stock fills the card. No outer paper frame.
  ctx.fillStyle = theme.stock;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (theme.pattern === 'dither') {
    drawDither(ctx, 0, 0, WIDTH, HEIGHT);
  }
  drawWatermark(ctx, theme, geometry);

  // Title and metadata print directly on the stock.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = theme.ink;
  ctx.font = `500 ${geometry.titleSize}px "Helvetica Neue", Arial, sans-serif`;
  const title = fitText(ctx, fiche.label, geometry.titleMaxW);
  ctx.fillText(title, geometry.titleX, geometry.titleY);

  ctx.globalAlpha = 0.68;
  ctx.font = `400 ${geometry.metaSize}px "JetBrains Mono", monospace`;
  ctx.fillText(fitText(ctx, meta, WIDTH - geometry.pad * 2), geometry.titleX, geometry.metaY);
  ctx.globalAlpha = 1;

  // One-letter T stamp.
  ctx.fillStyle = theme.ink;
  ctx.fillRect(geometry.logoX, geometry.logoY, geometry.logoSize, geometry.logoSize);
  ctx.fillStyle = theme.stock;
  ctx.font = `600 ${Math.round(geometry.logoSize * 0.7)}px "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('T', geometry.logoX + geometry.logoSize / 2, geometry.logoY + geometry.logoSize * 0.54);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // QR frames: black modules on stock, or on the bright plate for dither.
  for (let row = 0; row < page.rows; row++) {
    for (let col = 0; col < page.cols; col++) {
      const cellIndex = row * page.cols + col;
      const chunk = fiche.chunks[page.start + cellIndex];
      const x = geometry.gridX + col * (geometry.cell + geometry.gap);
      const y = geometry.gridY + row * (geometry.cell + geometry.gap);

      if (!chunk) {
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = theme.ink;
        ctx.lineWidth = 2;
        const arm = geometry.cell * 0.1;
        ctx.beginPath();
        ctx.moveTo(x + geometry.cell / 2 - arm, y + geometry.cell / 2);
        ctx.lineTo(x + geometry.cell / 2 + arm, y + geometry.cell / 2);
        ctx.moveTo(x + geometry.cell / 2, y + geometry.cell / 2 - arm);
        ctx.lineTo(x + geometry.cell / 2, y + geometry.cell / 2 + arm);
        ctx.stroke();
        ctx.globalAlpha = 1;
        continue;
      }

      const qr = QRCode.create(chunk, { errorCorrectionLevel: 'M' });
      const modules = qr.modules;
      const quietZone = 4;
      const moduleCount = modules.size + quietZone * 2;
      const modulePx = Math.floor(geometry.cell / moduleCount);
      const drawSize = modulePx * moduleCount;
      const originX = x + Math.floor((geometry.cell - drawSize) / 2);
      const originY = y + Math.floor((geometry.cell - drawSize) / 2);

      ctx.fillStyle = theme.qrLight;
      ctx.fillRect(originX, originY, drawSize, drawSize);
      ctx.fillStyle = theme.qrDark;
      for (let qrRow = 0; qrRow < modules.size; qrRow++) {
        const rowOffset = qrRow * modules.size;
        for (let qrCol = 0; qrCol < modules.size; qrCol++) {
          if (modules.data[rowOffset + qrCol]) {
            ctx.fillRect(
              originX + (qrCol + quietZone) * modulePx,
              originY + (qrRow + quietZone) * modulePx,
              modulePx,
              modulePx
            );
          }
        }
      }
    }
  }

  return {
    png: canvas.toBuffer('image/png'),
    jpeg: canvas.toBuffer('image/jpeg', 95),
  };
}

function ficheIdOf(chunk: string | undefined): number {
  if (!chunk) return 0;
  const raw = base45Decode(chunk);
  return (raw[0] << 8) | raw[1];
}

async function main(): Promise<void> {
  const outDir = join(process.cwd(), 'public', 'demo');
  await mkdir(outDir, { recursive: true });

  const zx = await import('zxing-wasm/reader');
  const wasm = (await readFile(join(process.cwd(), 'public', 'zxing', 'zxing_reader.wasm'))).toString(
    'base64'
  );
  zx.setZXingModuleOverrides({
    locateFile: (file, prefix) =>
      file.endsWith('.wasm') ? `data:application/wasm;base64,${wasm}` : prefix + file,
  });

  for (const fiche of DEMO_FICHES) {
    const { png, jpeg } = await drawCard(fiche);
    const base = `${fiche.id}-a6`;
    await writeFile(join(outDir, `${base}.png`), png);

    const doc = new jsPDF({ unit: 'mm', format: 'a6', orientation: 'portrait' });
    const dataUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    doc.addImage(dataUrl, 'JPEG', 0, 0, 105, 148);
    await writeFile(join(outDir, `${base}.pdf`), Buffer.from(doc.output('arraybuffer')));

    const payload = chunksToPayload(fiche.chunks);
    await writeFile(join(outDir, `${base}.fiche`), encodeFicheFile(payload));

    const pngBuffer = png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer;
    const blob = new Blob([pngBuffer], { type: 'image/png' });
    const results = await zx.readBarcodesFromImageFile(blob, {
      formats: ['QRCode'],
      tryHarder: true,
      tryDownscale: false,
      maxNumberOfSymbols: 64,
    });
    const valid = results.filter((result) => result.isValid).length;
    const expected = fiche.chunks.length;
    if (valid < expected) {
      throw new Error(`${base}.png decoded ${valid}/${expected} QR codes`);
    }

    console.log(
      `Rendered ${base}.png / ${base}.pdf / ${base}.fiche (${fiche.chunks.length} frames, ${valid} QR codes verified)`
    );
  }
}

void main();
