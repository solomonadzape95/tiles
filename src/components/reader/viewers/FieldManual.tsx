'use client';

import { useMemo, useState } from 'react';
import type { Manifest, ManifestPage, PageFormat } from '@/lib/fiche-codec';
import {
  tokenizeJsonString,
  type JsonTokenKind,
} from '@/lib/chunk-collector';
import { renderMarkdown, sanitizeSvg } from '@/lib/sanitize';

interface FieldManualProps {
  manifest: Manifest;
  page: ManifestPage;
  onNavigate: (pageId: string) => void;
}

interface SearchHit {
  page: ManifestPage;
  snippet: string;
}

const TOKEN_CLASS: Record<JsonTokenKind, string> = {
  key: 'text-ink font-medium',
  string: 'text-muted',
  number: 'text-ink',
  literal: 'text-ink',
  punct: 'text-muted/70',
  space: '',
};

const BTN_BASE =
  'inline-flex min-h-11 items-center justify-center rounded-full px-4 py-2 font-sans text-[12px] font-medium tracking-[-0.01em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

const BTN = `${BTN_BASE} border border-ink/30 text-ink hover:border-ink hover:bg-ink hover:text-paper`;

const BTN_ON = `${BTN_BASE} border border-ink bg-ink text-paper hover:bg-accent`;

const FORMAT_LABEL: Record<PageFormat, string> = {
  md: 'MD',
  svg: 'SVG',
  json: 'JSON',
  text: 'TXT',
  midi: 'MIDI',
};

const PROSE_CLASS = [
  'font-sans text-[13px] leading-relaxed',
  '[&_a]:pointer-events-none [&_a]:text-ink [&_a]:underline [&_a]:decoration-rule [&_a]:underline-offset-2',
  '[&_blockquote]:border-l [&_blockquote]:border-ink [&_blockquote]:pl-3 [&_blockquote]:italic',
  '[&_code]:border [&_code]:border-rule [&_code]:bg-white [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em]',
  '[&_h1]:mb-2 [&_h1]:font-sans [&_h1]:text-lg [&_h1]:font-medium [&_h1]:tracking-[-0.02em] [&_h1]:text-current',
  '[&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:font-sans [&_h2]:text-base [&_h2]:font-medium [&_h2]:text-current',
  '[&_h3]:mb-1 [&_h3]:mt-3 [&_h3]:font-sans [&_h3]:text-sm [&_h3]:font-medium [&_h3]:text-current',
  '[&_li]:mb-1 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-4',
  '[&_p]:mb-3 [&_pre]:mb-3 [&_pre]:overflow-x-auto [&_pre]:border [&_pre]:border-rule [&_pre]:bg-white [&_pre]:p-2 [&_pre]:font-mono [&_pre]:text-xs',
  '[&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-4',
].join(' ');

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function snippet(body: string, query: string): string {
  const flat = body.replace(/\s+/g, ' ');
  const index = flat.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return flat.slice(0, 140);
  const start = Math.max(0, index - 45);
  const end = Math.min(flat.length, index + 100);
  return `${start > 0 ? '...' : ''}${flat.slice(start, end)}${end < flat.length ? '...' : ''}`;
}

function Highlighted({ text, query }: { text: string; query: string }) {
  if (query.trim() === '') return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, 'ig'));
  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <mark key={index} className="bg-ink px-0.5 text-paper">
            {part}
          </mark>
        ) : (
          <span key={index}>{part}</span>
        )
      )}
    </>
  );
}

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

/**
 * Field Manual: chapter index, instant local full-text search, highlighted
 * matches, and a high-contrast reading mode. All search runs in memory.
 */
export function FieldManual({ manifest, page, onNavigate }: FieldManualProps) {
  const [query, setQuery] = useState('');
  const [highContrast, setHighContrast] = useState(false);

  const hits = useMemo<SearchHit[]>(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return [];
    const found: SearchHit[] = [];
    for (const candidate of manifest.pages) {
      const haystack = `${candidate.id}\n${candidate.body}`.toLowerCase();
      if (!haystack.includes(needle)) continue;
      found.push({ page: candidate, snippet: snippet(candidate.body, query.trim()) });
    }
    return found;
  }, [manifest.pages, query]);

  const currentMatches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return [];
    const body = page.body.replace(/\s+/g, ' ');
    const matches: string[] = [];
    let cursor = 0;
    while (matches.length < 4) {
      const index = body.toLowerCase().indexOf(needle, cursor);
      if (index < 0) break;
      const start = Math.max(0, index - 50);
      const end = Math.min(body.length, index + 100);
      matches.push(`${start > 0 ? '...' : ''}${body.slice(start, end)}${end < body.length ? '...' : ''}`);
      cursor = index + needle.length;
    }
    return matches;
  }, [page.body, query]);

  const bodyColor = highContrast ? 'text-ink' : 'text-ink/80';
  const borderColor = highContrast ? 'border-ink' : 'border-rule';

  return (
    <section aria-label={`Field Manual page ${page.id}`} className="w-full text-ink">
      <div className="mb-3 border border-rule bg-surface p-3">
        <label
          htmlFor="manual-search"
          className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted"
        >
          FULL-TEXT SEARCH · {manifest.pages.length} PAGES · LOCAL ONLY
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            id="manual-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder="Search manual"
            autoComplete="off"
            className="min-h-11 w-full border border-rule bg-white px-3 font-sans text-sm text-ink placeholder:text-muted/60 focus:border-ink focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setHighContrast((current) => !current)}
            aria-pressed={highContrast}
            className={highContrast ? BTN_ON : BTN}
          >
            High contrast · {highContrast ? 'On' : 'Off'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-[190px_1fr]">
        <div className="flex flex-col gap-2">
          <div className="border border-rule bg-surface">
            <p className="border-b border-rule px-3 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              CHAPTER INDEX
            </p>
            <ul className="max-h-56 overflow-y-auto">
              {manifest.pages.map((candidate, index) => {
                const active = candidate.id === page.id;
                return (
                  <li key={candidate.id}>
                    <button
                      type="button"
                      onClick={() => onNavigate(candidate.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-11 w-full items-center gap-2 border-b border-rule px-3 py-2 text-left font-mono text-[11px] tracking-[0.04em] last:border-b-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
                        active ? 'bg-ink text-paper' : 'text-ink hover:bg-white'
                      }`}
                    >
                      <span
                        className={`w-5 shrink-0 font-mono text-[9px] ${
                          active ? 'text-paper/60' : 'text-muted'
                        }`}
                      >
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="min-w-0 flex-1 break-all">{candidate.id}</span>
                      <span
                        className={`shrink-0 border px-1 font-mono text-[9px] uppercase tracking-[0.08em] ${
                          active ? 'border-paper/30 text-paper/70' : 'border-rule text-muted'
                        }`}
                      >
                        {FORMAT_LABEL[candidate.format]}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {query.trim() !== '' && (
            <div className="border border-rule bg-surface">
              <p className="border-b border-rule px-3 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                MATCHES : {String(hits.length).padStart(3, '0')}
              </p>
              {hits.length === 0 ? (
                <p className="px-3 py-3 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
                  NO MATCHES
                </p>
              ) : (
                <ul className="max-h-56 overflow-y-auto">
                  {hits.map((hit) => (
                    <li key={hit.page.id}>
                      <button
                        type="button"
                        onClick={() => onNavigate(hit.page.id)}
                        className="min-h-11 w-full border-b border-rule px-3 py-2 text-left last:border-b-0 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink"
                      >
                        <span className="block font-mono text-[10px] uppercase tracking-[0.1em] text-ink">
                          {hit.page.id}
                        </span>
                        <span className="mt-1 block break-words font-sans text-[11px] leading-relaxed text-muted">
                          <Highlighted text={hit.snippet} query={query.trim()} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className={`min-w-0 border bg-surface ${borderColor}`}>
          <div className={`flex items-center justify-between gap-2 border-b px-4 py-2 ${borderColor}`}>
            <p className="min-w-0 break-all font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
              {page.id}
            </p>
            <span className="shrink-0 border border-rule px-1.5 py-0.5 font-mono text-[9px] uppercase text-muted">
              {FORMAT_LABEL[page.format]}
            </span>
          </div>

          {currentMatches.length > 0 && (
            <div className={`border-b px-4 py-2 ${borderColor}`}>
              <p className="mb-1 font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                MATCHES IN PAGE
              </p>
              <ul className="space-y-1 font-sans text-[11px] leading-relaxed text-muted">
                {currentMatches.map((match, index) => (
                  <li key={index} className="break-words">
                    <Highlighted text={match} query={query.trim()} />
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className={`px-4 py-4 ${bodyColor}`}>
            {page.format === 'md' && (
              <div
                onClick={(event) => {
                  const anchor = (event.target as HTMLElement).closest('a');
                  if (anchor) event.preventDefault();
                }}
                className={PROSE_CLASS}
                dangerouslySetInnerHTML={{ __html: renderMarkdown(page.body) }}
              />
            )}

            {page.format === 'svg' && (
              <div
                className="[&_svg]:h-auto [&_svg]:max-w-full"
                dangerouslySetInnerHTML={{ __html: sanitizeSvg(page.body) }}
              />
            )}

            {page.format === 'json' && <JsonBlock body={page.body} />}

            {page.format === 'text' && (
              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">
                {page.body}
              </pre>
            )}

            {page.format === 'midi' && (
              <div className="border border-rule bg-white p-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                  MIDI PAGE · SYNTH RESERVED
                </p>
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words border-t border-rule pt-2 font-mono text-[10px] text-muted">
                  {page.body}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
