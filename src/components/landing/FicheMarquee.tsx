'use client';

import { DEMO_FICHES, type DemoFiche } from '@/data/demo-fiches';

export interface FicheMarqueeProps {
  onSelect?: (fiche: DemoFiche) => void;
}

function FicheCard({ fiche, onSelect }: { fiche: DemoFiche; onSelect?: (f: DemoFiche) => void }) {
  return (
    <button
      type="button"
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', fiche.id);
        event.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => onSelect?.(fiche)}
      className="group w-[230px] shrink-0 border border-rule bg-surface p-3 text-left transition-colors hover:border-ink focus-visible:border-ink focus-visible:outline-none"
    >
      <span className="block">
        {fiche.sheetPng ? (
          <img
            src={fiche.sheetPng}
            alt={`Printed card for ${fiche.label}`}
            className="aspect-[105/148] w-full object-cover"
            loading="lazy"
          />
        ) : (
          <span className="flex aspect-[105/148] w-full items-center justify-center border border-dashed border-rule bg-paper font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
            No card image
          </span>
        )}
      </span>

      <span className="block pt-3">
        <span className="block truncate font-sans text-[16px] font-normal tracking-[-0.02em] text-ink">
          {fiche.label}
        </span>
        <span className="mt-1 flex items-center justify-between gap-2">
          <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted">
            {fiche.chunks.length} {fiche.chunks.length === 1 ? 'frame' : 'frames'}
          </span>
          <span
            className={`font-mono text-[9px] uppercase tracking-[0.12em] ${
              fiche.tampered ? 'text-accent' : 'text-muted'
            }`}
          >
            {fiche.tampered ? 'tampered' : 'signed'}
          </span>
        </span>
        <span className="mt-3 inline-flex items-center rounded-full bg-ink px-3 py-1 font-sans text-[11px] font-normal text-paper group-hover:bg-accent">
          Open
        </span>
      </span>
    </button>
  );
}

export function FicheMarquee({ onSelect }: FicheMarqueeProps) {
  if (DEMO_FICHES.length === 0) {
    return (
      <p className="border border-dashed border-rule bg-surface p-4 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
        Demo assets not generated — run npm run generate-demo
      </p>
    );
  }

  return (
    <div className="flex gap-4 overflow-x-auto pb-4" role="list" aria-label="Demo cards">
      {DEMO_FICHES.map((fiche) => (
        <div role="listitem" key={fiche.id}>
          <FicheCard fiche={fiche} onSelect={onSelect} />
        </div>
      ))}
    </div>
  );
}
