'use client';

import { useMemo } from 'react';
import type {
  DecodeAnonymous,
  DecodeVerified,
  Manifest,
  ManifestPage,
  PageFormat,
} from '@/lib/fiche-codec';
import {
  formatFicheId,
  groupHex,
  shortHash,
  tokenizeJsonString,
  type JsonTokenKind,
} from '@/lib/chunk-collector';
import {
  isSafeArchivePath,
  renderMarkdown,
  sanitizeFilename,
  sanitizeSvg,
} from '@/lib/sanitize';
import { TrustSeal } from '../TrustSeal';

interface ArchiveViewerProps {
  manifest: Manifest;
  page: ManifestPage;
  result: DecodeVerified | DecodeAnonymous;
  onNavigate: (pageId: string) => void;
}

interface TreeFile {
  kind: 'file';
  name: string;
  path: string;
  page: ManifestPage;
}

interface TreeFolder {
  kind: 'folder';
  name: string;
  path: string;
  folders: TreeFolder[];
  files: TreeFile[];
}

interface MutableFolder {
  name: string;
  path: string;
  folders: Map<string, MutableFolder>;
  files: TreeFile[];
}

const TOKEN_CLASS: Record<JsonTokenKind, string> = {
  key: 'text-ink font-medium',
  string: 'text-muted',
  number: 'text-ink',
  literal: 'text-ink',
  punct: 'text-muted/70',
  space: '',
};

const EXTENSION: Record<PageFormat, string> = {
  md: 'md',
  svg: 'svg',
  json: 'json',
  text: 'txt',
  midi: 'midi',
};

const SMALL_BTN =
  'inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-full border border-ink/30 px-3 py-1.5 font-sans text-[11px] font-medium tracking-[-0.01em] text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

const META_LABEL =
  'w-20 shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-muted';
const META_VALUE = 'min-w-0 break-all font-mono text-[10px] text-ink';

const PROSE_CLASS = [
  'font-sans text-sm leading-relaxed text-ink',
  '[&_a]:pointer-events-none [&_a]:font-mono [&_a]:text-ink [&_a]:underline [&_a]:decoration-rule [&_a]:underline-offset-2',
  '[&_blockquote]:border-l [&_blockquote]:border-ink [&_blockquote]:pl-3 [&_blockquote]:italic',
  '[&_code]:border [&_code]:border-rule [&_code]:bg-white [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em]',
  '[&_h1]:mb-2 [&_h1]:font-sans [&_h1]:text-lg [&_h1]:font-medium [&_h1]:tracking-[-0.02em] [&_h1]:text-ink',
  '[&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:font-sans [&_h2]:text-base [&_h2]:font-medium [&_h2]:text-ink',
  '[&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:font-sans [&_h3]:text-sm [&_h3]:font-medium [&_h3]:text-ink',
  '[&_li]:mb-1 [&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-4',
  '[&_p]:mb-2 [&_pre]:mb-2 [&_pre]:overflow-x-auto [&_pre]:border [&_pre]:border-rule [&_pre]:bg-white [&_pre]:p-2 [&_pre]:font-mono [&_pre]:text-xs',
  '[&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-4',
].join(' ');

/** Reject control characters in addition to traversal/absolute paths. */
function isSafeArchiveEntry(path: string): boolean {
  return isSafeArchivePath(path) && !/[\u0000-\u001f\u007f]/.test(path);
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

function toFolder(current: MutableFolder): TreeFolder {
  return {
    kind: 'folder',
    name: current.name,
    path: current.path,
    folders: Array.from(current.folders.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(toFolder),
    files: [...current.files].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

function buildTree(pages: ManifestPage[]): TreeFolder {
  const root: MutableFolder = { name: '', path: '', folders: new Map(), files: [] };

  for (const page of pages) {
    if (!isSafeArchiveEntry(page.id)) continue;
    const parts = page.id.split('/').filter((part) => part !== '' && part !== '.');
    if (parts.length === 0) continue;

    let cursor = root;
    for (let index = 0; index < parts.length - 1; index++) {
      const name = parts[index];
      let next = cursor.folders.get(name);
      if (!next) {
        next = {
          name,
          path: parts.slice(0, index + 1).join('/'),
          folders: new Map(),
          files: [],
        };
        cursor.folders.set(name, next);
      }
      cursor = next;
    }

    cursor.files.push({
      kind: 'file',
      name: parts[parts.length - 1],
      path: page.id,
      page,
    });
  }

  return toFolder(root);
}

function blockExternalLinks(event: React.MouseEvent<HTMLDivElement>): void {
  const anchor = (event.target as HTMLElement).closest('a');
  if (anchor) event.preventDefault();
}

function downloadPage(page: ManifestPage): void {
  if (!isSafeArchiveEntry(page.id)) return;
  const segments = page.id.split('/').filter(Boolean);
  const rawName = segments[segments.length - 1] ?? page.id;
  const base = sanitizeFilename(rawName);
  const extension = EXTENSION[page.format];
  const filename = base.toLowerCase().endsWith(`.${extension}`)
    ? base
    : `${base}.${extension}`;

  const blob = new Blob([page.body], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function TreeNodeRow({
  node,
  depth,
  activeId,
  onNavigate,
}: {
  node: TreeFolder;
  depth: number;
  activeId: string;
  onNavigate: (pageId: string) => void;
}) {
  return (
    <li>
      {node.name !== '' && (
        <p
          className="min-h-8 border-b border-rule px-2 py-1 font-mono text-[9px] uppercase tracking-[0.1em] text-muted"
          style={{ paddingLeft: `${8 + depth * 14}px` }}
        >
          DIR / {node.name}/
        </p>
      )}
      <ul>
        {node.folders.map((folder) => (
          <TreeNodeRow
            key={folder.path}
            node={folder}
            depth={depth + 1}
            activeId={activeId}
            onNavigate={onNavigate}
          />
        ))}
        {node.files.map((file) => {
          const active = file.page.id === activeId;
          return (
            <li key={file.path}>
              <div
                className={`flex items-stretch border-b border-rule last:border-b-0 ${
                  active ? 'bg-ink text-paper' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => onNavigate(file.page.id)}
                  aria-current={active ? 'true' : undefined}
                  className={`flex min-h-11 min-w-0 flex-1 items-center gap-2 py-1 pr-2 text-left font-mono text-[11px] tracking-[0.02em] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
                    active ? 'text-paper' : 'text-ink hover:bg-white'
                  }`}
                  style={{ paddingLeft: `${8 + depth * 14}px` }}
                >
                  <span
                    className={`w-8 shrink-0 font-mono text-[9px] uppercase tracking-[0.08em] ${
                      active ? 'text-paper/60' : 'text-muted'
                    }`}
                  >
                    {EXTENSION[file.page.format]}
                  </span>
                  <span className="min-w-0 break-all">{file.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadPage(file.page)}
                  aria-label={`Download ${file.path}`}
                  className={`min-h-11 min-w-11 shrink-0 border-l px-2 font-mono text-[9px] uppercase tracking-[0.08em] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink ${
                    active
                      ? 'border-paper/20 text-paper hover:bg-paper/10'
                      : 'border-rule text-muted hover:bg-white hover:text-ink'
                  }`}
                >
                  DL
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </li>
  );
}

/**
 * 100-Year Archive: file tree built from page ids, sanitized preview, local
 * Blob downloads, and provenance metadata. Traversal and absolute paths are
 * blocked, never repaired.
 */
export function ArchiveViewer({
  manifest,
  page,
  result,
  onNavigate,
}: ArchiveViewerProps) {
  const tree = useMemo(() => buildTree(manifest.pages), [manifest.pages]);
  const blocked = useMemo(
    () => manifest.pages.filter((candidate) => !isSafeArchiveEntry(candidate.id)),
    [manifest.pages]
  );

  const currentBlocked = !isSafeArchiveEntry(page.id);
  const fingerprint =
    result.status === 'verified' ? groupHex(result.issuerFingerprint) : '[NONE]';

  return (
    <section aria-label={`Archive file ${page.id}`} className="w-full text-ink">
      <div className="mb-3 border border-rule bg-surface">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule px-4 py-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              100-YEAR ARCHIVE · {manifest.pages.length} FILES
            </p>
            <h2 className="mt-1 break-words font-sans text-lg font-medium tracking-[-0.02em] text-ink">
              {manifest.meta.title}
            </h2>
          </div>
          <TrustSeal result={result} />
        </div>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 px-4 py-3 sm:grid-cols-2">
          <div className="flex gap-2">
            <dt className={META_LABEL}>FICHE-ID</dt>
            <dd className={META_VALUE}>{formatFicheId(result.ficheId)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className={META_LABEL}>CREATED</dt>
            <dd className={META_VALUE}>{manifest.meta.created.slice(0, 10)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className={META_LABEL}>ISSUER</dt>
            <dd className={META_VALUE}>{fingerprint}</dd>
          </div>
          <div className="flex gap-2">
            <dt className={META_LABEL}>DOC-HASH</dt>
            <dd className={META_VALUE}>{shortHash(result.docHash, 16)}</dd>
          </div>
        </dl>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-[220px_1fr]">
        <div className="border border-rule bg-surface">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-3 py-2">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
              FILE TREE
            </p>
            <span className="font-sans text-[11px] text-muted">page ids as paths</span>
          </div>
          <ul className="max-h-[50vh] overflow-y-auto">
            <TreeNodeRow node={tree} depth={0} activeId={page.id} onNavigate={onNavigate} />
          </ul>
          {blocked.length > 0 && (
            <div className="border-t border-accent/30 px-3 py-2">
              <p className="font-mono text-[9px] uppercase tracking-[0.1em] text-accent">
                {blocked.length} UNSAFE PATH{blocked.length === 1 ? '' : 'S'} BLOCKED
              </p>
              <ul className="mt-1 space-y-1">
                {blocked.map((candidate) => (
                  <li key={candidate.id} className="break-all font-mono text-[9px] text-accent/80">
                    {candidate.id}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="min-w-0 border border-rule bg-surface">
          <div className="flex items-center justify-between gap-2 border-b border-rule px-4 py-2">
            <p className="min-w-0 break-all font-mono text-[10px] uppercase tracking-[0.1em] text-muted">
              PREVIEW / <span className="text-ink">{page.id}</span>
            </p>
            {!currentBlocked && (
              <button type="button" onClick={() => downloadPage(page)} className={SMALL_BTN}>
                Download
              </button>
            )}
          </div>

          {currentBlocked ? (
            <div className="px-4 py-4">
              <p role="alert" className="font-sans text-sm font-medium text-accent">
                BLOCKED PATH — PREVIEW AND DOWNLOAD DISABLED
              </p>
              <p className="mt-2 break-all font-mono text-[10px] text-accent/80">{page.id}</p>
            </div>
          ) : (
            <div className="max-h-[56vh] overflow-y-auto px-4 py-4">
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
                    MIDI ASSET · SYNTH RESERVED
                  </p>
                  <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words border-t border-rule pt-2 font-mono text-[10px] text-muted">
                    {page.body}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
