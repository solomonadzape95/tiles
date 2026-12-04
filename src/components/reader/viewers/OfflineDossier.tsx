'use client';

import type {
  DecodeAnonymous,
  DecodeVerified,
  ManifestPage,
} from '@/lib/fiche-codec';
import {
  formatFicheId,
  groupHex,
  shortHash,
  tokenizeJsonString,
  type JsonTokenKind,
} from '@/lib/chunk-collector';
import { renderMarkdown, sanitizeSvg } from '@/lib/sanitize';
import { TrustSeal } from '../TrustSeal';

interface OfflineDossierProps {
  page: ManifestPage;
  result: DecodeVerified | DecodeAnonymous;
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

const PRINT_BTN =
  'inline-flex min-h-10 shrink-0 items-center justify-center rounded-full border border-ink/30 px-3 py-1.5 font-sans text-[11px] font-medium tracking-[-0.01em] text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink print:hidden';

const META_LABEL =
  'w-24 shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-muted';
const META_VALUE = 'min-w-0 break-all font-mono text-[11px] text-ink';

const PROSE_CLASS = [
  'font-sans text-sm leading-relaxed text-ink',
  '[&_a]:pointer-events-none [&_a]:text-ink [&_a]:underline [&_a]:decoration-rule [&_a]:underline-offset-2',
  '[&_blockquote]:border-l [&_blockquote]:border-ink [&_blockquote]:pl-3 [&_blockquote]:text-muted [&_blockquote]:italic',
  '[&_code]:border [&_code]:border-rule [&_code]:bg-white [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em] [&_code]:text-ink',
  '[&_h1]:mb-2 [&_h1]:font-sans [&_h1]:text-lg [&_h1]:font-medium [&_h1]:tracking-[-0.02em] [&_h1]:text-ink',
  '[&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:font-sans [&_h2]:text-base [&_h2]:font-medium [&_h2]:tracking-[-0.02em] [&_h2]:text-ink',
  '[&_h3]:mb-1 [&_h3]:mt-3 [&_h3]:font-sans [&_h3]:text-sm [&_h3]:font-medium [&_h3]:text-ink',
  '[&_li]:mb-1 [&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-4',
  '[&_p]:mb-2 [&_pre]:mb-2 [&_pre]:overflow-x-auto [&_pre]:border [&_pre]:border-rule [&_pre]:bg-white [&_pre]:p-2 [&_pre]:font-mono [&_pre]:text-xs',
  '[&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-4',
].join(' ');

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

function blockExternalLinks(event: React.MouseEvent<HTMLDivElement>): void {
  const anchor = (event.target as HTMLElement).closest('a');
  if (anchor) event.preventDefault();
}

/**
 * Offline Dossier: full-width credential record with the trust seal,
 * issuer fingerprint, and full document hash in the header.
 */
export function OfflineDossier({
  page,
  result,
  pageIndex,
  pageCount,
}: OfflineDossierProps) {
  const { manifest, docHash, ficheId } = result;
  const fingerprint = result.status === 'verified' ? result.issuerFingerprint : null;
  const created = manifest.meta.created.slice(0, 19).replace('T', ' ');
  const issuerLabel = fingerprint ? groupHex(fingerprint) : '[NONE]';

  return (
    <section aria-label={`Offline Dossier page ${page.id}`} className="w-full text-ink">
      <div className="border border-rule bg-surface">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule px-4 py-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              OFFLINE DOSSIER · PAGE {String(pageIndex + 1).padStart(2, '0')} /{' '}
              {String(pageCount).padStart(2, '0')}
            </p>
            <h2 className="mt-1 break-words font-sans text-lg font-medium tracking-[-0.02em] text-ink">
              {manifest.meta.title}
            </h2>
          </div>
          <TrustSeal result={result} />
        </div>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-2">
          <div className="flex gap-2">
            <dt className={META_LABEL}>FILE</dt>
            <dd className={META_VALUE}>{page.id}</dd>
          </div>
          <div className="flex gap-2">
            <dt className={META_LABEL}>FORMAT</dt>
            <dd className={META_VALUE}>{page.format.toUpperCase()}</dd>
          </div>
          <div className="flex gap-2">
            <dt className={META_LABEL}>AUTHOR</dt>
            <dd className={`${META_VALUE} break-words`}>{manifest.meta.author}</dd>
          </div>
          <div className="flex gap-2">
            <dt className={META_LABEL}>CREATED</dt>
            <dd className={META_VALUE}>{created}</dd>
          </div>
          <div className="flex gap-2">
            <dt className={META_LABEL}>FICHE-ID</dt>
            <dd className={META_VALUE}>{formatFicheId(ficheId)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className={META_LABEL}>CLASS</dt>
            <dd className={META_VALUE}>{manifest.type.toUpperCase()}</dd>
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <dt className={META_LABEL}>ISSUER</dt>
            <dd className={META_VALUE}>{issuerLabel}</dd>
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <dt className={META_LABEL}>DOC-HASH</dt>
            <dd className={META_VALUE}>{docHash.toUpperCase()}</dd>
          </div>
        </dl>
      </div>

      <div className="mt-3 border border-rule bg-surface">
        <div className="flex items-center justify-between gap-2 border-b border-rule px-4 py-2">
          <p className="min-w-0 break-all font-mono text-[10px] uppercase tracking-[0.12em] text-muted">
            {shortHash(docHash, 16)} / {page.id}
          </p>
          <button type="button" className={PRINT_BTN} onClick={() => window.print()}>
            Print
          </button>
        </div>

        <div className="px-4 py-4">
          {page.format === 'md' && (
            <div
              onClick={blockExternalLinks}
              className={PROSE_CLASS}
              dangerouslySetInnerHTML={{ __html: renderMarkdown(page.body) }}
            />
          )}

          {page.format === 'svg' && (
            <div
              onClick={blockExternalLinks}
              className="[&_svg]:h-auto [&_svg]:max-w-full"
              dangerouslySetInnerHTML={{ __html: sanitizeSvg(page.body) }}
            />
          )}

          {page.format === 'json' && <JsonBlock body={page.body} />}

          {page.format === 'text' && (
            <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-ink">
              {page.body}
            </pre>
          )}

          {page.format === 'midi' && (
            <div className="border border-rule bg-white p-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
                MIDI RECORD RESERVED · SYNTH OFFLINE
              </p>
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words border-t border-rule pt-2 font-mono text-[10px] text-muted">
                {page.body}
              </pre>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
