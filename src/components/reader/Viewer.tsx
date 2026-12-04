'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  DecodeAnonymous,
  DecodeResult,
  DecodeVerified,
  Manifest,
  ManifestPage,
} from '@/lib/fiche-codec';
import {
  formatFicheId,
  groupHex,
  shortHash,
} from '@/lib/chunk-collector';
import { TrustSeal } from './TrustSeal';
import { MicroZine } from './viewers/MicroZine';
import { OfflineDossier } from './viewers/OfflineDossier';
import { FieldManual } from './viewers/FieldManual';
import { ArchiveViewer } from './viewers/ArchiveViewer';

interface ViewerProps {
  result: DecodeResult;
  onReset: () => void;
  /** Number of chunks that produced this result, for telemetry. */
  frameCount?: number;
  /** Signed-payload byte length, for the COMPRESS ratio. */
  payloadBytes?: number;
}

type VerifiedResult = DecodeVerified | DecodeAnonymous;

const RESET_BTN =
  'inline-flex min-h-10 shrink-0 items-center justify-center rounded-full border border-ink/30 px-4 py-2 font-sans text-[12px] font-medium tracking-[-0.01em] text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

const NAV_BTN =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-ink/30 px-4 py-2 font-sans text-[12px] font-medium tracking-[-0.01em] text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-30';


function pad3(value: number): string {
  return String(Math.max(0, value)).padStart(3, '0');
}

function hasManifest(result: DecodeResult): result is VerifiedResult {
  return result.status === 'verified' || result.status === 'anonymous';
}

function sigLabel(result: DecodeResult): string {
  if (result.status === 'verified') return 'ED25519 / OK';
  if (result.status === 'anonymous') return 'NO PUBKEY';
  if (result.status === 'tampered') return 'MISMATCH';
  return 'PENDING';
}

function sigTone(result: DecodeResult): string {
  if (result.status === 'verified') return 'text-ink font-medium';
  if (result.status === 'tampered') return 'text-accent';
  return 'text-muted';
}

function ViewerHeader({
  result,
  title,
  subtitle,
  onReset,
}: {
  result: DecodeResult;
  title: string;
  subtitle: string;
  onReset: () => void;
}) {
  return (
    <header className="border border-rule bg-surface">
      <div className="flex items-start justify-between gap-3 border-b border-rule px-4 py-5 md:px-6">
        <div className="min-w-0">
          <h1 className="break-words font-sans text-[28px] font-light leading-[1.02] tracking-[-0.035em] text-ink md:text-[42px]">
            {title}
          </h1>
          {subtitle !== '' && (
            <p className="mt-2 break-words font-sans text-[14px] font-light text-muted">
              {subtitle}
            </p>
          )}
        </div>
        <button type="button" className={RESET_BTN} onClick={onReset}>
          Reset
        </button>
      </div>
      <div className="px-4 py-3 md:px-6">
        <TrustSeal result={result} />
      </div>
    </header>
  );
}

function TelemetryPanel({
  result,
  frameCount,
  rawBytes,
  compressedBytes,
}: {
  result: DecodeResult;
  frameCount?: number;
  rawBytes: number | null;
  compressedBytes: number | null;
}) {
  const manifest = hasManifest(result) ? result.manifest : null;
  const ficheId = hasManifest(result) ? result.ficheId : null;

  const frames =
    result.status === 'incomplete'
      ? `${pad3(result.collected)} / ${pad3(result.total)}`
      : frameCount !== undefined
        ? `${pad3(frameCount)} / ${pad3(frameCount)}`
        : '--- / ---';

  const crc = result.status === 'incomplete' ? 'PENDING' : 'PASS';

  let compress = '[--]';
  if (manifest) {
    if (rawBytes !== null && compressedBytes !== null && rawBytes > 0) {
      const ratio = Math.round((1 - compressedBytes / rawBytes) * 100);
      compress = `${rawBytes}B → ${compressedBytes}B (${ratio}%)`;
    } else {
      compress = 'DEFLATE [OK]';
    }
  }

  const docHash = hasManifest(result) ? groupHex(shortHash(result.docHash, 16)) : '[--]';
  const issuer =
    result.status === 'verified'
      ? groupHex(result.issuerFingerprint)
      : result.status === 'anonymous'
        ? '[NONE]'
        : '[--]';

  const rows: Array<{ label: string; value: string; className?: string }> = [
    { label: 'FICHE-ID', value: formatFicheId(ficheId) },
    { label: 'FRAMES', value: frames },
    { label: 'SIG', value: sigLabel(result), className: sigTone(result) },
    {
      label: 'CRC16',
      value: crc,
      className: crc === 'PASS' ? 'text-ink font-medium' : 'text-muted',
    },
    { label: 'COMPRESS', value: compress },
    { label: 'DOC-HASH', value: docHash },
    { label: 'ISSUER', value: issuer },
  ];

  if (result.status === 'tampered') {
    rows.push({ label: 'REASON', value: result.reason, className: 'text-accent' });
  }

  return (
    <section aria-label="Decode telemetry" className="border border-rule bg-surface">
      <div className="border-b border-rule px-4 py-3">
        <h2 className="font-sans text-[17px] font-normal text-ink">Decode telemetry</h2>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 px-4 py-2 font-mono text-[11px] sm:grid-cols-2">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex min-w-0 items-baseline gap-3 border-b border-rule/70 py-1.5 last:border-b-0"
          >
            <dt className="w-24 shrink-0 font-mono text-[9px] uppercase tracking-[0.12em] text-muted">
              {row.label}
            </dt>
            <dd className={`min-w-0 break-all ${row.className ?? 'text-ink'}`}>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function PageControls({
  pages,
  index,
  onIndex,
  position,
}: {
  pages: ManifestPage[];
  index: number;
  onIndex: (index: number) => void;
  position: 'top' | 'bottom';
}) {
  const page = pages[index];
  if (!page) return null;

  return (
    <nav
      aria-label={`Page navigation ${position}`}
      className="flex flex-wrap items-center gap-2 border border-rule bg-surface p-2"
    >
      <button
        type="button"
        className={NAV_BTN}
        onClick={() => onIndex(index - 1)}
        disabled={index === 0}
      >
        ← Prev
      </button>

      <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 border border-rule bg-white px-3 focus-within:border-ink">
        <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
          JUMP
        </span>
        <select
          value={page.id}
          onChange={(event) => {
            const next = pages.findIndex((candidate) => candidate.id === event.currentTarget.value);
            if (next >= 0) onIndex(next);
          }}
          aria-label="Jump to page id"
          className="min-h-11 w-full min-w-0 bg-transparent font-mono text-[11px] uppercase tracking-[0.04em] text-ink focus:outline-none"
        >
          {pages.map((candidate, candidateIndex) => (
            <option key={candidate.id} value={candidate.id}>
              {String(candidateIndex + 1).padStart(2, '0')} · {candidate.id}
            </option>
          ))}
        </select>
      </label>

      <button
        type="button"
        className={NAV_BTN}
        onClick={() => onIndex(index + 1)}
        disabled={index === pages.length - 1}
      >
        Next →
      </button>
    </nav>
  );
}

function DocumentRenderer({
  result,
  manifest,
  page,
  index,
  onNavigate,
}: {
  result: VerifiedResult;
  manifest: Manifest;
  page: ManifestPage;
  index: number;
  onNavigate: (pageId: string) => void;
}) {
  switch (manifest.type) {
    case 'zine':
      return <MicroZine page={page} pageIndex={index} pageCount={manifest.pages.length} />;
    case 'dossier':
      return (
        <OfflineDossier
          page={page}
          result={result}
          pageIndex={index}
          pageCount={manifest.pages.length}
        />
      );
    case 'manual':
      return <FieldManual manifest={manifest} page={page} onNavigate={onNavigate} />;
    case 'archive':
      return (
        <ArchiveViewer
          manifest={manifest}
          page={page}
          result={result}
          onNavigate={onNavigate}
        />
      );
    default:
      return null;
  }
}

/**
 * Viewer: trust seal, decode telemetry, and the type-routed document renderer.
 * Sanitized content is mounted only after `useEffect`, keeping DOMPurify out
 * of the static-export render path.
 */
export function Viewer({ result, onReset, frameCount, payloadBytes }: ViewerProps) {
  const [mounted, setMounted] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);

  const manifestForKeys = hasManifest(result) ? result.manifest : null;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setPageIndex(0);
  }, [result]);

  useEffect(() => {
    if (!manifestForKeys) return;
    const count = manifestForKeys.pages.length;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setPageIndex((current) => Math.max(0, current - 1));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setPageIndex((current) => Math.min(count - 1, current + 1));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [manifestForKeys]);

  const handleReset = useCallback(() => {
    setPageIndex(0);
    onReset();
  }, [onReset]);

  if (result.status === 'incomplete') {
    return (
      <div className="flex flex-col gap-3">
        <ViewerHeader
          result={result}
          title="Scan incomplete"
          subtitle="All frames required before verification"
          onReset={handleReset}
        />
        <div className="border border-rule bg-surface px-4 py-4">
          <p className="font-sans text-[16px] leading-relaxed text-ink">
            Tiles can arrive in any order. The seal completes when every frame is present.
          </p>
        </div>
      </div>
    );
  }

  if (result.status === 'tampered') {
    return (
      <div className="flex flex-col gap-3">
        <ViewerHeader
          result={result}
          title="Card rejected"
          subtitle="No page content is mounted"
          onReset={handleReset}
        />
        <TelemetryPanel
          result={result}
          frameCount={frameCount}
          rawBytes={null}
          compressedBytes={null}
        />
      </div>
    );
  }

  if (!mounted) {
    return (
      <div className="flex flex-col gap-3">
        <ViewerHeader
          result={result}
          title={result.manifest.meta.title}
          subtitle={`${result.manifest.meta.author} · ${result.manifest.meta.created.slice(0, 10)}`}
          onReset={handleReset}
        />
        <p className="border border-rule bg-surface px-4 py-6 text-center font-sans text-[15px] text-muted">
          Preparing the viewer...
        </p>
      </div>
    );
  }

  const manifest = result.manifest;
  const index = Math.min(pageIndex, manifest.pages.length - 1);
  const page = manifest.pages[index];
  const rawBytes = new TextEncoder().encode(JSON.stringify(manifest)).length;
  const compressedBytes =
    payloadBytes !== undefined
      ? Math.max(0, payloadBytes - 96 - 6 * (frameCount ?? 0))
      : null;

  const goToIndex = (next: number) => {
    setPageIndex(Math.max(0, Math.min(manifest.pages.length - 1, next)));
  };

  const goToId = (pageId: string) => {
    const next = manifest.pages.findIndex((candidate) => candidate.id === pageId);
    if (next >= 0) setPageIndex(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <ViewerHeader
        result={result}
        title={manifest.meta.title}
        subtitle={`${manifest.meta.author} · ${manifest.meta.created.slice(0, 10)}`}
        onReset={handleReset}
      />

      <TelemetryPanel
        result={result}
        frameCount={frameCount}
        rawBytes={rawBytes}
        compressedBytes={compressedBytes}
      />

      <PageControls pages={manifest.pages} index={index} onIndex={goToIndex} position="top" />

      <DocumentRenderer
        result={result}
        manifest={manifest}
        page={page}
        index={index}
        onNavigate={goToId}
      />

      <PageControls
        pages={manifest.pages}
        index={index}
        onIndex={goToIndex}
        position="bottom"
      />
    </div>
  );
}
