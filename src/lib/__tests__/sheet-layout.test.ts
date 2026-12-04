import { describe, expect, it } from 'vitest';
import {
  MAX_FRAMES_PER_SHEET,
  SHEET_PAPER_MM,
  SHEET_PIXELS,
  SHEET_THEMES,
  SHEET_THEME_ORDER,
  cardMetaLine,
  clampSheetIndex,
  coordinateLabel,
  formatFicheId,
  frameIndexForCell,
  getCardGeometry,
  getCardGrid,
  getSheetPlan,
  getSheetTheme,
  groupFingerprint,
  sheetGridLabel,
  sheetSizeLabel,
  sheetUnitLabel,
  type SheetPage,
} from '../sheet-layout';

describe('sheet layout', () => {
  it('defines 300 DPI pixels, paper sizes, and per-sheet capacity', () => {
    expect(SHEET_PIXELS['3x4-A6']).toEqual({ width: 1240, height: 1748 });
    expect(SHEET_PIXELS['4x6-A4']).toEqual({ width: 2480, height: 3508 });
    expect(SHEET_PAPER_MM['3x4-A6']).toEqual({ widthMm: 105, heightMm: 148 });
    expect(SHEET_PAPER_MM['4x6-A4']).toEqual({ widthMm: 210, heightMm: 297 });
    expect(MAX_FRAMES_PER_SHEET).toEqual({ '3x4-A6': 1, '4x6-A4': 24 });
  });

  it('labels formats', () => {
    expect(sheetSizeLabel('3x4-A6')).toBe('A6');
    expect(sheetSizeLabel('4x6-A4')).toBe('A4');
    expect(sheetGridLabel('3x4-A6')).toBe('1x1');
    expect(sheetGridLabel('4x6-A4')).toBe('4x6');
    expect(sheetUnitLabel('3x4-A6')).toBe('card');
    expect(sheetUnitLabel('4x6-A4')).toBe('sheet');
  });

  it('lays out coordinates and frame indices deterministically', () => {
    expect(coordinateLabel(0, 0)).toBe('A1');
    expect(coordinateLabel(2, 3)).toBe('D3');
    expect(frameIndexForCell(0, 0, 3, 4)).toBe(0);
    expect(frameIndexForCell(1, 0, 3, 4)).toBe(12);
    expect(frameIndexForCell(2, 5, 4, 6)).toBe(53);
  });

  it('clamps card indices', () => {
    expect(clampSheetIndex(-4, 3)).toBe(0);
    expect(clampSheetIndex(1, 3)).toBe(1);
    expect(clampSheetIndex(9, 3)).toBe(2);
    expect(clampSheetIndex(1, 0)).toBe(0);
  });

  it('makes every A6 frame its own single-QR card', () => {
    expect(getCardGrid(1, '3x4-A6')).toEqual({ cols: 1, rows: 1 });
    expect(getCardGrid(2, '3x4-A6')).toEqual({ cols: 1, rows: 1 });
    expect(getCardGrid(24, '3x4-A6')).toEqual({ cols: 1, rows: 1 });
  });

  it('keeps the A4 contact-sheet ladder', () => {
    expect(getCardGrid(1, '4x6-A4')).toEqual({ cols: 1, rows: 1 });
    expect(getCardGrid(2, '4x6-A4')).toEqual({ cols: 1, rows: 2 });
    expect(getCardGrid(4, '4x6-A4')).toEqual({ cols: 2, rows: 2 });
    expect(getCardGrid(6, '4x6-A4')).toEqual({ cols: 2, rows: 3 });
    expect(getCardGrid(9, '4x6-A4')).toEqual({ cols: 3, rows: 3 });
    expect(getCardGrid(12, '4x6-A4')).toEqual({ cols: 3, rows: 4 });
    expect(getCardGrid(13, '4x6-A4')).toEqual({ cols: 4, rows: 4 });
    expect(getCardGrid(20, '4x6-A4')).toEqual({ cols: 4, rows: 5 });
    expect(getCardGrid(24, '4x6-A4')).toEqual({ cols: 4, rows: 6 });
  });

  it('plans one A6 card per frame', () => {
    const plan = getSheetPlan('3x4-A6', 3);
    expect(plan).toEqual([
      { index: 0, start: 0, end: 1, count: 1, cols: 1, rows: 1 },
      { index: 1, start: 1, end: 2, count: 1, cols: 1, rows: 1 },
      { index: 2, start: 2, end: 3, count: 1, cols: 1, rows: 1 },
    ]);
  });

  it('paginates A4 contact sheets without gaps or duplicates', () => {
    const twentyFour = getSheetPlan('4x6-A4', 24);
    expect(twentyFour).toHaveLength(1);
    expect(twentyFour[0]).toMatchObject({ start: 0, end: 24, count: 24, cols: 4, rows: 6 });

    const twentyFive = getSheetPlan('4x6-A4', 25);
    expect(twentyFive).toHaveLength(2);
    expect(twentyFive[0]).toMatchObject({ start: 0, end: 24, count: 24, cols: 4, rows: 6 });
    expect(twentyFive[1]).toMatchObject({ start: 24, end: 25, count: 1, cols: 1, rows: 1 });

    const fortyEight = getSheetPlan('4x6-A4', 48);
    expect(fortyEight).toHaveLength(2);
    expect(fortyEight.every((page) => page.count === 24 && page.cols === 4)).toBe(true);
  });

  it('covers every frame exactly once across the plan', () => {
    for (let total = 0; total <= 300; total += 1) {
      for (const size of ['3x4-A6', '4x6-A4'] as const) {
        const plan = getSheetPlan(size, total);
        const covered = plan.reduce((sum, page) => sum + page.count, 0);
        expect(covered).toBe(total);
        plan.forEach((page, index) => {
          expect(page.index).toBe(index);
          if (index > 0) expect(page.start).toBe(plan[index - 1].end);
        });
      }
    }
  });

  it('formats card metadata for single and multi-card issues', () => {
    const one: SheetPage = { index: 0, start: 0, end: 1, count: 1, cols: 1, rows: 1 };
    expect(
      cardMetaLine({
        type: 'zine',
        ficheId: 0xa3f2,
        totalFrames: 1,
        sheetSize: '3x4-A6',
        page: one,
        pageCount: 1,
      })
    ).toBe('ZINE / 001 FRAME / 0xA3F2');

    expect(
      cardMetaLine({
        type: 'zine',
        ficheId: 0xa3f2,
        totalFrames: 30,
        sheetSize: '3x4-A6',
        page: { ...one, index: 1, start: 1, end: 2 },
        pageCount: 30,
      })
    ).toBe('ZINE / FRAME 002 OF 030 / CARD 02/30 / 0xA3F2');

    expect(
      cardMetaLine({
        type: 'archive',
        ficheId: 0xa3f2,
        totalFrames: 24,
        sheetSize: '4x6-A4',
        page: { index: 0, start: 0, end: 24, count: 24, cols: 4, rows: 6 },
        pageCount: 1,
      })
    ).toBe('ARCHIVE / FRAMES 001–024 OF 024 / 0xA3F2');

    expect(
      cardMetaLine({
        type: 'archive',
        ficheId: 0xa3f2,
        totalFrames: 120,
        sheetSize: '3x4-A6',
        page: { index: 99, start: 99, end: 100, count: 1, cols: 1, rows: 1 },
        pageCount: 120,
      })
    ).toBe('ARCHIVE / FRAME 100 OF 120 / CARD 100/120 / 0xA3F2');

    expect(
      cardMetaLine({
        type: 'archive',
        ficheId: 0xa3f2,
        totalFrames: 25,
        sheetSize: '4x6-A4',
        page: { index: 0, start: 0, end: 24, count: 24, cols: 4, rows: 6 },
        pageCount: 2,
      })
    ).toBe('ARCHIVE / FRAMES 001–024 OF 025 / SHEET 01/02 / 0xA3F2');

    expect(
      cardMetaLine({
        type: 'archive',
        ficheId: 0xa3f2,
        totalFrames: 25,
        sheetSize: '4x6-A4',
        page: { index: 1, start: 24, end: 25, count: 1, cols: 1, rows: 1 },
        pageCount: 2,
      })
    ).toBe('ARCHIVE / FRAME 025 OF 025 / SHEET 02/02 / 0xA3F2');
  });

  it('lays out a single-A6 card edge to edge', () => {
    const geometry = getCardGeometry(1240, 1748, 1, 1);
    expect(geometry.cardX).toBe(0);
    expect(geometry.cardY).toBe(0);
    expect(geometry.cardW).toBe(1240);
    expect(geometry.cardH).toBe(1748);
    expect(geometry.pad).toBe(74);
    expect(geometry.titleX).toBe(74);
    expect(geometry.titleY).toBe(74);
    expect(geometry.gridX).toBe(74);
    expect(geometry.gridY).toBe(406);
    expect(geometry.cell).toBe(1092);
    expect(geometry.gridW).toBe(1092);
    expect(geometry.gridH).toBe(1092);
  });

  it('lays out a dense A4 contact sheet', () => {
    const geometry = getCardGeometry(2480, 3508, 4, 6);
    expect(geometry.pad).toBe(149);
    expect(geometry.cell).toBe(458);
    expect(geometry.gap).toBe(30);
    expect(geometry.gridX).toBe(279);
    expect(geometry.gridY).toBe(461);
    expect(geometry.gridW).toBe(1922);
    expect(geometry.gridH).toBe(2898);
    expect(geometry.gridY + geometry.gridH).toBeLessThanOrEqual(3508 - geometry.pad);
  });

  it('gives a one-frame A4 sheet the full code width', () => {
    const geometry = getCardGeometry(2480, 3508, 1, 1);
    expect(geometry.cell).toBe(2182);
    expect(geometry.gridX).toBe(149);
    expect(geometry.gridY).toBe(819);
  });

  it('formats print telemetry', () => {
    expect(formatFicheId(0xa3f2)).toBe('0xA3F2');
    expect(groupFingerprint('9b1ca3f28d014e77')).toBe('9B1C A3F2 8D01 4E77');
  });

  it('defines five print-only themes', () => {
    expect(SHEET_THEME_ORDER).toHaveLength(5);
    expect(SHEET_THEME_ORDER.map((id) => SHEET_THEMES[id].id)).toEqual([...SHEET_THEME_ORDER]);
    expect(getSheetTheme('cyanotype').stock).toBe('#A9B8FF');
    expect(getSheetTheme('acid-lime').stock).toBe('#C6FF00');
    expect(getSheetTheme('obsidian').ink).toBe('#ECECEA');
  });
});
