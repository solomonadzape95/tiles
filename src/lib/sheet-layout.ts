/**
 * sheet-layout.ts — pure geometry, pagination, and card-stock definitions for
 * the Studio sheet renderer and the demo-card generator.
 *
 * The card is edge-to-edge stock with one inset. The title prints directly on
 * the stock, a single T stamp sits top-right, and the QR frames fill the rest.
 */

import type { SheetSize } from '@/lib/fiche-codec';

export type SheetTheme = 'amber' | 'cyanotype' | 'acid-lime' | 'thermal-white' | 'obsidian';
export type CardPattern = 'none' | 'dither';

export interface SheetThemeSpec {
  id: SheetTheme;
  label: string;
  shortLabel: string;
  /** Card stock color. Fills the whole card. */
  stock: string;
  /** Text, stamp, and rule color on the card. */
  ink: string;
  /** QR modules. */
  qrDark: string;
  /** QR quiet-zone / plate color. */
  qrLight: string;
  /** Optional stock pattern. */
  pattern: CardPattern;
}

export interface SheetPixels {
  width: number;
  height: number;
}

export interface SheetMillimetres {
  widthMm: number;
  heightMm: number;
}

/** Frames that fit on one physical sheet. A6 is now one QR per card. */
export const MAX_FRAMES_PER_SHEET: Record<SheetSize, number> = {
  '3x4-A6': 1,
  '4x6-A4': 24,
};

/** 300 DPI raster dimensions for each supported sheet. */
export const SHEET_PIXELS: Record<SheetSize, SheetPixels> = {
  '3x4-A6': { width: 1240, height: 1748 },
  '4x6-A4': { width: 2480, height: 3508 },
};

/** Physical paper dimensions used by the PDF exporter. */
export const SHEET_PAPER_MM: Record<SheetSize, SheetMillimetres> = {
  '3x4-A6': { widthMm: 105, heightMm: 148 },
  '4x6-A4': { widthMm: 210, heightMm: 297 },
};

/**
 * Card stock is the variable. QR ink is always near-black; the dither stock
 * puts a bright plate behind the QR so the frames stay readable on black.
 */
export const SHEET_THEMES: Record<SheetTheme, SheetThemeSpec> = {
  amber: {
    id: 'amber',
    label: 'SUN STOCK',
    shortLabel: 'SUN',
    stock: '#F4D35E',
    ink: '#111111',
    qrDark: '#0A0A0C',
    qrLight: '#F4D35E',
    pattern: 'none',
  },
  cyanotype: {
    id: 'cyanotype',
    label: 'COBALT STOCK',
    shortLabel: 'COBALT',
    stock: '#A9B8FF',
    ink: '#111111',
    qrDark: '#0A0A0C',
    qrLight: '#A9B8FF',
    pattern: 'none',
  },
  'acid-lime': {
    id: 'acid-lime',
    label: 'ACID STOCK',
    shortLabel: 'ACID',
    stock: '#C6FF00',
    ink: '#111111',
    qrDark: '#0A0A0C',
    qrLight: '#C6FF00',
    pattern: 'none',
  },
  'thermal-white': {
    id: 'thermal-white',
    label: 'PAPER STOCK',
    shortLabel: 'PAPER',
    stock: '#E7E4D8',
    ink: '#111111',
    qrDark: '#0A0A0C',
    qrLight: '#E7E4D8',
    pattern: 'none',
  },
  obsidian: {
    id: 'obsidian',
    label: 'DITHER STOCK',
    shortLabel: 'DITHER',
    stock: '#0A0A0C',
    ink: '#ECECEA',
    qrDark: '#0A0A0C',
    qrLight: '#F4D35E',
    pattern: 'dither',
  },
};

export const SHEET_THEME_ORDER: readonly SheetTheme[] = [
  'amber',
  'cyanotype',
  'acid-lime',
  'thermal-white',
  'obsidian',
];

export function getSheetTheme(theme: SheetTheme): SheetThemeSpec {
  return SHEET_THEMES[theme] ?? SHEET_THEMES.amber;
}

export function sheetSizeLabel(size: SheetSize): string {
  return size === '4x6-A4' ? 'A4' : 'A6';
}

export function sheetGridLabel(size: SheetSize): string {
  return size === '4x6-A4' ? '4x6' : '1x1';
}

export function sheetUnitLabel(size: SheetSize): 'card' | 'sheet' {
  return size === '3x4-A6' ? 'card' : 'sheet';
}

/** A1, B1, C1 … column letter + 1-based row, matching the Reader HUD. */
export function coordinateLabel(col: number, row: number): string {
  return `${String.fromCharCode(65 + row)}${col + 1}`;
}

/** Deterministic frame assignment: sheet 0 starts at frame 0, no duplication. */
export function frameIndexForCell(
  sheetIndex: number,
  cellIndex: number,
  cols: number,
  rows: number
): number {
  return sheetIndex * cols * rows + cellIndex;
}

export interface SheetPage {
  /** Zero-based page/card index. */
  index: number;
  /** Zero-based inclusive frame start. */
  start: number;
  /** Zero-based exclusive frame end. */
  end: number;
  count: number;
  cols: number;
  rows: number;
}

export function clampSheetIndex(index: number, sheetCount: number): number {
  const last = Math.max(0, sheetCount - 1);
  return Math.min(Math.max(0, Math.floor(index)), last);
}

/** `0xa3f2` → `0xA3F2`. */
export function formatFicheId(ficheId: number): string {
  return `0x${(ficheId & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

/** `9b1ca3f28d014e77` → `9B1C A3F2 8D01 4E77`. */
export function groupFingerprint(fingerprint: string): string {
  return fingerprint
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(.{4})/g, '$1 ')
    .trim();
}

function pad3(value: number): string {
  return String(value).padStart(3, '0');
}

export interface CardMetaArgs {
  type: string;
  ficheId: number;
  totalFrames: number;
  sheetSize: SheetSize;
  page: SheetPage;
  pageCount: number;
}

/**
 * The single line of card metadata. A6 cards identify their card number;
 * A4 contact sheets identify their frame range and, when needed, the sheet.
 */
export function cardMetaLine(args: CardMetaArgs): string {
  const type = args.type.toUpperCase();
  const id = formatFicheId(args.ficheId);

  if (args.totalFrames <= 1) {
    return `${type} / 001 FRAME / ${id}`;
  }

  const start = args.page.start + 1;
  const end = args.page.end;
  const countWidth = Math.max(2, String(args.pageCount).length);
  const pageNumber = String(args.page.index + 1).padStart(countWidth, '0');
  const pageTotal = String(args.pageCount).padStart(countWidth, '0');

  if (args.sheetSize === '3x4-A6') {
    return `${type} / FRAME ${pad3(start)} OF ${pad3(
      args.totalFrames
    )} / CARD ${pageNumber}/${pageTotal} / ${id}`;
  }

  const frames =
    args.page.count === 1
      ? `FRAME ${pad3(start)}`
      : `FRAMES ${pad3(start)}–${pad3(end)}`;
  const sheet =
    args.pageCount > 1 ? ` / SHEET ${pageNumber}/${pageTotal}` : '';

  return `${type} / ${frames} OF ${pad3(args.totalFrames)}${sheet} / ${id}`;
}

/**
 * Fill the A4 contact sheet with the smallest balanced grid that holds the
 * page's frames. A6 is always a single large QR on one card.
 */
export function getCardGrid(
  totalFrames: number,
  sheetSize: SheetSize
): { cols: number; rows: number } {
  if (sheetSize === '3x4-A6') return { cols: 1, rows: 1 };

  if (totalFrames <= 1) return { cols: 1, rows: 1 };
  if (totalFrames <= 2) return { cols: 1, rows: 2 };
  if (totalFrames <= 4) return { cols: 2, rows: 2 };
  if (totalFrames <= 6) return { cols: 2, rows: 3 };
  if (totalFrames <= 9) return { cols: 3, rows: 3 };
  if (totalFrames <= 12) return { cols: 3, rows: 4 };
  if (totalFrames <= 16) return { cols: 4, rows: 4 };
  if (totalFrames <= 20) return { cols: 4, rows: 5 };
  return { cols: 4, rows: 6 };
}

/**
 * Plan every physical page for an issue. A6 is one frame per card; A4 is a
 * dense contact sheet of up to 24 frames.
 */
export function getSheetPlan(sheetSize: SheetSize, totalFrames: number): SheetPage[] {
  if (!Number.isFinite(totalFrames) || totalFrames <= 0) return [];

  if (sheetSize === '3x4-A6') {
    return Array.from({ length: totalFrames }, (_, index) => ({
      index,
      start: index,
      end: index + 1,
      count: 1,
      cols: 1,
      rows: 1,
    }));
  }

  const pages: SheetPage[] = [];
  const perSheet = MAX_FRAMES_PER_SHEET['4x6-A4'];
  let start = 0;
  let index = 0;

  while (start < totalFrames) {
    const count = Math.min(perSheet, totalFrames - start);
    const dims = getCardGrid(count, '4x6-A4');
    pages.push({
      index,
      start,
      end: start + count,
      count,
      cols: dims.cols,
      rows: dims.rows,
    });
    start += count;
    index += 1;
  }

  return pages;
}

export interface CardGeometry {
  width: number;
  height: number;
  cardX: number;
  cardY: number;
  cardW: number;
  cardH: number;
  pad: number;
  titleX: number;
  titleY: number;
  titleSize: number;
  titleMaxW: number;
  metaY: number;
  metaSize: number;
  logoX: number;
  logoY: number;
  logoSize: number;
  gridX: number;
  gridY: number;
  gridW: number;
  gridH: number;
  gap: number;
  cell: number;
}

/**
 * Single-inset card geometry. Stock fills the canvas; one padding value
 * separates the title, stamp, and QR grid from the edge.
 */
export function getCardGeometry(
  width: number,
  height: number,
  cols: number,
  rows: number
): CardGeometry {
  const pad = Math.round(width * 0.06);
  const cardX = 0;
  const cardY = 0;
  const cardW = width;
  const cardH = height;

  const titleX = pad;
  const titleY = pad;
  const titleSize = Math.round(width * 0.046);
  const metaSize = Math.round(width * 0.0125);
  const metaY = titleY + titleSize + Math.round(width * 0.016);

  const logoSize = Math.round(width * 0.056);
  const logoX = width - pad - logoSize;
  const logoY = pad;
  const titleMaxW = logoX - pad * 2;

  const gridTop = metaY + metaSize + Math.round(pad * 0.85);
  const gridBottom = height - pad;
  const gap = Math.max(10, Math.round(width * 0.012));

  const gridMaxW = width - pad * 2;
  const gridMaxH = gridBottom - gridTop;
  const cellW = (gridMaxW - gap * (cols - 1)) / cols;
  const cellH = (gridMaxH - gap * (rows - 1)) / rows;
  const cell = Math.max(1, Math.floor(Math.min(cellW, cellH)));

  const gridW = cell * cols + gap * (cols - 1);
  const gridH = cell * rows + gap * (rows - 1);
  const gridX = Math.floor((width - gridW) / 2);
  const gridY = gridTop + Math.floor((gridMaxH - gridH) / 2);

  return {
    width,
    height,
    cardX,
    cardY,
    cardW,
    cardH,
    pad,
    titleX,
    titleY,
    titleSize,
    titleMaxW,
    metaY,
    metaSize,
    logoX,
    logoY,
    logoSize,
    gridX,
    gridY,
    gridW,
    gridH,
    gap,
    cell,
  };
}
