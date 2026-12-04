'use client';

import { useCallback, useRef, useState } from 'react';
import type { ManifestPage } from '@/lib/fiche-codec';
import {
  tokenizeJsonString,
  type JsonTokenKind,
} from '@/lib/chunk-collector';
import { renderMarkdown, sanitizeSvg } from '@/lib/sanitize';

interface MicroZineProps {
  page: ManifestPage;
  pageIndex: number;
  pageCount: number;
}

const TOKEN_CLASS: Record<JsonTokenKind, string> = {
  key: 'text-ink font-medium',
  string: 'text-muted',
  number: 'text-ink',
  literal: 'text-ink',
  punct: 'text-muted/70',
  space: '',
};

function JsonBlock({ body }: { body: string }) {
  const tokens = tokenizeJsonString(body);
  return (
    <pre className="overflow-x-auto whitespace-pre-wrap break-words border border-rule bg-white p-3 font-mono text-xs leading-relaxed text-ink">
      {tokens.map((token, index) => (
        <span key={index} className={TOKEN_CLASS[token.kind]}>
          {token.text}
        </span>
      ))}
    </pre>
  );
}

const SMALL_BTN =
  'inline-flex min-h-10 min-w-10 items-center justify-center rounded-full border border-ink/30 px-3 py-1.5 font-sans text-[11px] font-medium tracking-[-0.01em] text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

const PROSE_CLASS = [
  'font-serif text-[15px] leading-relaxed text-ink',
  '[&_h1]:mb-2 [&_h1]:mt-0 [&_h1]:font-sans [&_h1]:text-xl [&_h1]:font-medium [&_h1]:tracking-[-0.02em] [&_h1]:text-ink',
  '[&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:font-sans [&_h2]:text-base [&_h2]:font-medium [&_h2]:tracking-[-0.02em] [&_h2]:text-ink',
  '[&_h3]:mb-1 [&_h3]:mt-4 [&_h3]:font-sans [&_h3]:text-sm [&_h3]:font-medium [&_h3]:text-ink',
  '[&_p]:mb-3 [&_p]:break-words',
  '[&_a]:pointer-events-none [&_a]:text-ink [&_a]:underline [&_a]:decoration-rule [&_a]:underline-offset-2',
  '[&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-4',
  '[&_li]:mb-1',
  '[&_code]:break-words [&_code]:border [&_code]:border-rule [&_code]:bg-white [&_code]:px-1 [&_code]:font-mono [&_code]:text-xs [&_code]:text-ink',
  '[&_pre]:mb-3 [&_pre]:overflow-x-auto [&_pre]:border [&_pre]:border-rule [&_pre]:bg-white [&_pre]:p-2 [&_pre]:font-mono [&_pre]:text-xs',
  '[&_blockquote]:mb-3 [&_blockquote]:break-inside-avoid [&_blockquote]:border-l [&_blockquote]:border-ink [&_blockquote]:pl-3 [&_blockquote]:font-serif [&_blockquote]:text-lg [&_blockquote]:italic [&_blockquote]:text-ink',
  '[&_hr]:my-4 [&_hr]:border-rule',
  '[&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-rule [&_td]:p-1 [&_th]:border [&_th]:border-rule [&_th]:p-1',
  'break-inside-avoid',
].join(' ');

/**
 * Micro-Zine: two-column serif reading surface with pull quotes, a page
 * border, and a microfiche lens implemented as a CSS transform.
 */
export function MicroZine({ page, pageIndex, pageCount }: MicroZineProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);

  const clampPan = useCallback((x: number, y: number, nextZoom: number) => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    const viewportWidth = viewport?.clientWidth ?? 320;
    const viewportHeight = viewport?.clientHeight ?? 320;
    const contentWidth = content?.scrollWidth ?? viewportWidth;
    const contentHeight = content?.scrollHeight ?? viewportHeight;
    const maxX = Math.max(0, contentWidth * nextZoom - viewportWidth);
    const maxY = Math.max(0, contentHeight * nextZoom - viewportHeight);
    return {
      x: Math.max(-maxX, Math.min(0, x)),
      y: Math.max(-maxY, Math.min(0, y)),
    };
  }, []);

  const setNextZoom = (next: number) => {
    const clamped = Math.max(1, Math.min(2.5, Math.round(next * 100) / 100));
    setZoom(clamped);
    setPan((current) => clampPan(current.x, current.y, clamped));
  };

  const resetLens = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setPan(
      clampPan(
        drag.panX + (event.clientX - drag.startX),
        drag.panY + (event.clientY - drag.startY),
        zoom
      )
    );
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
  };

  const blockExternalLinks = (event: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as HTMLElement).closest('a');
    if (anchor) event.preventDefault();
  };

  const format = page.format;

  return (
    <section aria-label={`Micro-Zine page ${page.id}`} className="w-full text-ink">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
        <span className="min-w-0 break-all">
          PAGE {String(pageIndex + 1).padStart(2, '0')} /{' '}
          {String(pageCount).padStart(2, '0')} · {page.id}
        </span>
        <span className="shrink-0 border border-rule px-1.5 py-0.5 text-ink">
          {format.toUpperCase()}
        </span>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" className={SMALL_BTN} onClick={() => setNextZoom(zoom + 0.25)} aria-label="Zoom in">
          +
        </button>
        <button type="button" className={SMALL_BTN} onClick={() => setNextZoom(zoom - 0.25)} aria-label="Zoom out">
          −
        </button>
        <button type="button" className={SMALL_BTN} onClick={resetLens} aria-label="Reset lens">
          Fit
        </button>
        <span className="ml-1 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
          LENS <span className="text-ink">{Math.round(zoom * 100)}%</span>
        </span>
      </div>

      <div
        ref={viewportRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={endDrag}
        style={{
          touchAction: zoom > 1 ? 'none' : 'auto',
          cursor: zoom > 1 ? 'grab' : 'default',
          maxHeight: zoom > 1 ? '56vh' : undefined,
        }}
        className="relative overflow-hidden border border-rule bg-surface p-4"
      >
        <span className="pointer-events-none absolute left-1 top-1 h-2 w-2 border-l border-t border-ink/40" />
        <span className="pointer-events-none absolute right-1 top-1 h-2 w-2 border-r border-t border-ink/40" />
        <span className="pointer-events-none absolute bottom-1 left-1 h-2 w-2 border-b border-l border-ink/40" />
        <span className="pointer-events-none absolute bottom-1 right-1 h-2 w-2 border-b border-r border-ink/40" />

        <div
          ref={contentRef}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'top left',
          }}
          className="transition-transform duration-150 motion-reduce:transition-none"
        >
          {format === 'md' && (
            <div
              className={PROSE_CLASS}
              style={{ columns: 2, columnGap: '1.25rem', columnRule: '1px solid #D2D2CC' }}
              onClick={blockExternalLinks}
              dangerouslySetInnerHTML={{ __html: renderMarkdown(page.body) }}
            />
          )}

          {format === 'svg' && (
            <div
              className="[&_svg]:h-auto [&_svg]:max-w-full"
              onClick={blockExternalLinks}
              dangerouslySetInnerHTML={{ __html: sanitizeSvg(page.body) }}
            />
          )}

          {format === 'json' && <JsonBlock body={page.body} />}

          {format === 'text' && (
            <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-ink">
              {page.body}
            </pre>
          )}

          {format === 'midi' && (
            <div className="border border-rule bg-white p-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                MIDI / SYNTH OFFLINE
              </p>
              <p className="mt-2 font-sans text-sm leading-relaxed text-muted">
                MIDI page reserved for the Web Audio player.
              </p>
              <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words border-t border-rule pt-3 font-mono text-[10px] text-muted">
                {page.body}
              </pre>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
