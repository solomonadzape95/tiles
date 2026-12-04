'use client';

import type { SheetSize } from '@/lib/fiche-codec';
import {
  SHEET_THEMES,
  SHEET_THEME_ORDER,
  sheetGridLabel,
  sheetSizeLabel,
  type SheetTheme,
} from '@/lib/sheet-layout';

export interface SheetControlsProps {
  sheetSize: SheetSize;
  onSheetSizeChange: (size: SheetSize) => void;
  theme: SheetTheme;
  onThemeChange: (theme: SheetTheme) => void;
  sheetIndex: number;
  sheetCount: number;
  onSheetIndexChange: (index: number) => void;
  gridLabel?: string;
  disabled?: boolean;
}

const SIZE_BUTTON_CLASS =
  'flex min-h-12 flex-col items-start justify-center rounded-full border px-5 py-2.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-35';
const NAV_BUTTON_CLASS =
  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-ink/30 font-sans text-sm text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-30';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function SheetControls({
  sheetSize,
  onSheetSizeChange,
  theme,
  onThemeChange,
  sheetIndex,
  sheetCount,
  onSheetIndexChange,
  gridLabel,
  disabled = false,
}: SheetControlsProps) {
  const hasSheets = sheetCount > 0;
  const canGoBack = !disabled && hasSheets && sheetIndex > 0;
  const canGoForward = !disabled && hasSheets && sheetIndex < sheetCount - 1;
  const isCard = sheetSize === '3x4-A6';
  const unit = isCard ? 'CARD' : 'SHEET';
  const unitLower = isCard ? 'card' : 'sheet';

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">FORMAT</p>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            className={`${SIZE_BUTTON_CLASS} ${
              sheetSize === '3x4-A6'
                ? 'border-ink bg-ink text-paper'
                : 'border-ink/30 text-ink hover:border-ink'
            }`}
            onClick={() => onSheetSizeChange('3x4-A6')}
            disabled={disabled}
            aria-pressed={sheetSize === '3x4-A6'}
          >
            <span className="font-sans text-[13px] font-medium tracking-[-0.01em]">
              A6 / single card
            </span>
            <span
              className={`mt-0.5 font-mono text-[9px] uppercase tracking-[0.1em] ${
                sheetSize === '3x4-A6' ? 'text-paper/60' : 'text-muted'
              }`}
            >
              1 QR / 105 × 148 mm
            </span>
          </button>

          <button
            type="button"
            className={`${SIZE_BUTTON_CLASS} ${
              sheetSize === '4x6-A4'
                ? 'border-ink bg-ink text-paper'
                : 'border-ink/30 text-ink hover:border-ink'
            }`}
            onClick={() => onSheetSizeChange('4x6-A4')}
            disabled={disabled}
            aria-pressed={sheetSize === '4x6-A4'}
          >
            <span className="font-sans text-[13px] font-medium tracking-[-0.01em]">
              A4 / contact sheet
            </span>
            <span
              className={`mt-0.5 font-mono text-[9px] uppercase tracking-[0.1em] ${
                sheetSize === '4x6-A4' ? 'text-paper/60' : 'text-muted'
              }`}
            >
              up to 24 QR / 210 × 297 mm
            </span>
          </button>
        </div>
      </div>

      <div>
        <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">CARD STOCK</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {SHEET_THEME_ORDER.map((themeId) => {
            const spec = SHEET_THEMES[themeId];
            const selected = theme === themeId;

            return (
              <button
                key={themeId}
                type="button"
                className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[9px] uppercase tracking-[0.1em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-35 ${
                  selected
                    ? 'border-ink bg-white text-ink'
                    : 'border-rule text-muted hover:border-ink/40 hover:text-ink'
                }`}
                onClick={() => onThemeChange(themeId)}
                disabled={disabled}
                aria-pressed={selected}
                aria-label={`Card stock: ${spec.label}`}
                title={spec.label}
              >
                <span
                  className={`block h-3.5 w-6 border ${
                    selected ? 'border-ink/40' : 'border-rule'
                  }`}
                  style={{ backgroundColor: spec.stock }}
                  aria-hidden="true"
                />
                <span>{spec.shortLabel}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.12em] text-muted">
          Stock / {SHEET_THEMES[theme].label}
        </p>
      </div>

      <div className="flex items-center gap-2 border-t border-rule pt-5">
        <button
          type="button"
          className={NAV_BUTTON_CLASS}
          onClick={() => onSheetIndexChange(sheetIndex - 1)}
          disabled={!canGoBack}
          aria-label={`Previous ${unitLower}`}
        >
          ←
        </button>

        <div
          className="flex min-h-11 flex-1 items-center justify-between gap-3 border border-rule bg-white px-4 py-2"
          role="status"
          aria-live="polite"
        >
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
            {unit}
          </span>
          <span className="font-mono text-sm tracking-[0.08em] text-ink">
            {hasSheets ? `${pad2(sheetIndex + 1)} / ${pad2(sheetCount)}` : '-- / --'}
          </span>
          <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
            {hasSheets
              ? `${gridLabel ?? sheetGridLabel(sheetSize)} ${sheetSizeLabel(sheetSize)}`
              : 'NO ENCODE'}
          </span>
        </div>

        <button
          type="button"
          className={NAV_BUTTON_CLASS}
          onClick={() => onSheetIndexChange(sheetIndex + 1)}
          disabled={!canGoForward}
          aria-label={`Next ${unitLower}`}
        >
          →
        </button>
      </div>
    </div>
  );
}

export default SheetControls;
