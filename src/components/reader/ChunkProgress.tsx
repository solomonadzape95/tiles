'use client';

interface ChunkProgressProps {
  collected: number;
  total: number | null;
  className?: string;
}

function pad(value: number): string {
  return String(Math.max(0, value)).padStart(3, '0');
}

/**
 * Persistent tile counter: `TILES 007 / 024`.
 * Status is announced politely to assistive technology.
 *
 * Colour is inherited (`currentColor`) so the same counter works on the light
 * reader surfaces and inside the dark camera HUD without a second variant.
 */
export function ChunkProgress({ collected, total, className = '' }: ChunkProgressProps) {
  const totalLabel = total === null ? '---' : pad(total);
  const percent =
    total !== null && total > 0 ? Math.min(100, Math.round((collected / total) * 100)) : 0;

  return (
    <div className={`w-full font-mono ${className}`}>
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="text-sm uppercase tracking-[0.14em] text-current"
      >
        <span className="opacity-60">TILES</span>{' '}
        <span className="tabular-nums">
          {pad(collected)} / {totalLabel}
        </span>
      </p>
      <div aria-hidden="true" className="mt-1 h-[4px] w-full border border-current p-px">
        <div
          className="h-full bg-current transition-[width] duration-150 motion-reduce:transition-none"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
