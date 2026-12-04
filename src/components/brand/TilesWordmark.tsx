export function TilesWordmark({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center bg-ink px-3 py-2 font-sans text-[20px] font-semibold leading-none tracking-[-0.045em] text-paper ${className}`}
    >
      TILES
    </span>
  );
}

export function TilesMark({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-10 w-10 items-center justify-center bg-ink font-sans text-[22px] font-semibold leading-none tracking-[-0.04em] text-paper ${className}`}
    >
      T
    </span>
  );
}
