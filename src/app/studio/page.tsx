'use client';

import { useCallback, useState, type ReactNode } from 'react';
import {
  encode,
  validateManifest,
  type EncodeResult,
  type Manifest,
  type SheetSize,
} from '@/lib/fiche-codec';
import { exportRawPublicKey, webCryptoOps } from '@/lib/crypto-utils';
import { webCompressionOps } from '@/lib/compression-ops';
import { chunksToPayload, encodeFicheFile } from '@/lib/fiche-file';
import { TilesWordmark } from '@/components/brand/TilesWordmark';
import { CapacityMeter } from '@/components/studio/CapacityMeter';
import { KeypairPanel, loadStudioKeypair } from '@/components/studio/KeypairPanel';
import { ManifestForm, createManifestTemplate } from '@/components/studio/ManifestForm';
import {
  SheetCanvas,
  renderSheetToCanvas,
  renderSheetToPngBytes,
} from '@/components/studio/SheetCanvas';
import { SheetControls } from '@/components/studio/SheetControls';
import {
  SHEET_PAPER_MM,
  getSheetPlan,
  sheetGridLabel,
  sheetSizeLabel,
  sheetUnitLabel,
  type SheetTheme,
} from '@/lib/sheet-layout';
import { zipSync } from 'fflate';

const OPS = { ...webCryptoOps, ...webCompressionOps };

const PILL =
  'inline-flex min-h-10 items-center justify-center rounded-full bg-ink px-5 py-2 font-sans text-[13px] font-medium tracking-[-0.01em] text-paper transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';
const PILL_OUTLINE =
  'inline-flex min-h-10 items-center justify-center rounded-full border border-ink/30 px-5 py-2 font-sans text-[13px] font-medium tracking-[-0.01em] text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';
const EXPORT_BASE =
  'inline-flex min-h-11 items-center justify-center rounded-full px-4 py-2 font-sans text-[11px] font-medium tracking-[-0.01em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-35';
const EXPORT_PRIMARY = `${EXPORT_BASE} bg-ink text-paper hover:bg-accent`;
const EXPORT_SECONDARY = `${EXPORT_BASE} border border-ink/30 text-ink hover:border-ink hover:bg-ink hover:text-paper`;

interface EncodedSheet {
  result: EncodeResult;
  manifest: Manifest;
  sheetSize: SheetSize;
}

type ExportKind = 'png' | 'pdf';

function describeError(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String((error as { code: unknown }).code);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return `${code} — ${message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function pad3(value: number): string {
  return String(value).padStart(3, '0');
}

function fileBase(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  return slug || 'tiles';
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function StudioPanel({
  id,
  index,
  title,
  meta,
  children,
}: {
  id: string;
  index: string;
  title: string;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border border-rule bg-surface" aria-labelledby={id}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-rule px-5 py-4">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
            {index}
          </span>
          <h2
            id={id}
            className="font-sans text-[20px] font-light tracking-[-0.025em] text-ink"
          >
            {title}
          </h2>
        </div>
        {meta ? (
          <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">{meta}</div>
        ) : null}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

export default function StudioPage() {
  const [manifest, setManifest] = useState<Manifest>(() => createManifestTemplate('zine'));
  const [sheetSize, setSheetSize] = useState<SheetSize>('3x4-A6');
  const [theme, setTheme] = useState<SheetTheme>('amber');
  const [sheetIndex, setSheetIndex] = useState(0);
  const [encoded, setEncoded] = useState<EncodedSheet | null>(null);
  const [keypair, setKeypair] = useState<CryptoKeyPair | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [exportProgress, setExportProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleManifestChange = useCallback((next: Manifest) => {
    setManifest(next);
    setEncoded(null);
    setSheetIndex(0);
    setError(null);
    setNotice(null);
  }, []);

  const handleSheetSizeChange = useCallback((next: SheetSize) => {
    setSheetSize(next);
    setEncoded((current) => (current ? { ...current, sheetSize: next } : null));
    setSheetIndex(0);
    setError(null);
    setNotice(null);
  }, []);

  const handleSheetIndexChange = useCallback(
    (next: number) => {
      const count = encoded
        ? getSheetPlan(encoded.sheetSize, encoded.result.totalFrames).length
        : 0;
      const maximum = Math.max(0, count - 1);
      setSheetIndex(Math.max(0, Math.min(next, maximum)));
    },
    [encoded]
  );

  const handleThemeChange = useCallback((next: SheetTheme) => {
    setTheme(next);
    setNotice(null);
  }, []);

  async function handleEncode(next: Manifest) {
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const valid = validateManifest(next);
      const activeKeypair = keypair ?? (await loadStudioKeypair());
      const rawPublicKey = await exportRawPublicKey(activeKeypair.publicKey);
      const result = await encode(valid, activeKeypair.privateKey, rawPublicKey, OPS);
      const plan = getSheetPlan(sheetSize, result.totalFrames);
      const unit = sheetUnitLabel(sheetSize);

      setManifest(valid);
      setEncoded({ result, manifest: valid, sheetSize });
      setSheetIndex(0);
      setNotice(
        `Encoded / ${pad3(result.totalFrames)} frames / ${pad2(plan.length)} ${
          plan.length === 1 ? unit : `${unit}s`
        } / ${result.stats.compressedBytes.toLocaleString('en-US')} B compressed`
      );
    } catch (caught) {
      setEncoded(null);
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function handlePngExport() {
    const snapshot = encoded;
    if (!snapshot) return;

    const renderTheme = theme;
    const plan = getSheetPlan(snapshot.sheetSize, snapshot.result.totalFrames);
    const count = plan.length;
    const unit = sheetUnitLabel(snapshot.sheetSize);
    if (count === 0) return;
    setExporting('png');
    setError(null);
    setNotice(null);

    try {
      const base = fileBase(snapshot.manifest.meta.title);
      const entries: Record<string, Uint8Array> = {};
      const fileWidth = Math.max(2, String(count).length);

      for (const page of plan) {
        setExportProgress({ current: page.index + 1, total: count });
        try {
          const bytes = await renderSheetToPngBytes({
            encodeResult: snapshot.result,
            manifest: snapshot.manifest,
            sheetSize: snapshot.sheetSize,
            sheetIndex: page.index,
            theme: renderTheme,
          });
          entries[
            `${base}-${unit}-${String(page.index + 1).padStart(fileWidth, '0')}.png`
          ] = bytes;
        } catch (caught) {
          throw new Error(
            `${unit} ${page.index + 1}/${count} failed: ${describeError(caught)}`
          );
        }
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }

      if (count === 1) {
        const [filename, bytes] = Object.entries(entries)[0];
        downloadBlob(new Blob([toArrayBuffer(bytes)], { type: 'image/png' }), filename);
      } else {
        const zipped = zipSync(entries, { level: 0 });
        downloadBlob(
          new Blob([toArrayBuffer(zipped)], { type: 'application/zip' }),
          `${base}-${unit}s.zip`
        );
      }

      setNotice(
        `Exported ${pad2(count)} ${unit}${count === 1 ? '' : 's'} / ${
          count === 1 ? 'PNG' : 'ZIP'
        } / 300 DPI`
      );
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setExporting(null);
      setExportProgress(null);
    }
  }

  async function handleFicheExport() {
    const snapshot = encoded;
    if (!snapshot) return;

    setError(null);
    setNotice(null);

    try {
      const payload = chunksToPayload(snapshot.result.chunks);
      const file = encodeFicheFile(payload);
      const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
      downloadBlob(
        new Blob([buffer], { type: 'application/octet-stream' }),
        `${fileBase(snapshot.manifest.meta.title)}.fiche`
      );
      setNotice(
        `Exported .fiche / ${payload.length.toLocaleString('en-US')} B payload / same signature`
      );
    } catch (caught) {
      setError(describeError(caught));
    }
  }

  async function handlePdfExport() {
    const snapshot = encoded;
    if (!snapshot) return;

    const renderTheme = theme;
    const plan = getSheetPlan(snapshot.sheetSize, snapshot.result.totalFrames);
    const count = plan.length;
    if (count === 0) return;
    setExporting('pdf');
    setError(null);
    setNotice(null);

    try {
      const { jsPDF } = await import('jspdf');
      const paper = SHEET_PAPER_MM[snapshot.sheetSize];
      const format = snapshot.sheetSize === '4x6-A4' ? 'a4' : 'a6';
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format,
        compress: true,
      });

      pdf.setProperties({
        title: snapshot.manifest.meta.title,
        author: snapshot.manifest.meta.author,
        creator: 'TILES STUDIO',
      });

      for (const page of plan) {
        setExportProgress({ current: page.index + 1, total: count });
        if (page.index > 0) pdf.addPage(format, 'portrait');

        const canvas = await renderSheetToCanvas({
          encodeResult: snapshot.result,
          manifest: snapshot.manifest,
          sheetSize: snapshot.sheetSize,
          sheetIndex: page.index,
          theme: renderTheme,
        });

        pdf.addImage(
          canvas,
          'PNG',
          0,
          0,
          paper.widthMm,
          paper.heightMm,
          undefined,
          'FAST'
        );
        canvas.width = 0;
        canvas.height = 0;
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }

      pdf.save(`${fileBase(snapshot.manifest.meta.title)}-tiles.pdf`);
      setNotice(`Exported PDF / ${pad2(count)} ${count === 1 ? 'page' : 'pages'} / full bleed`);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setExporting(null);
      setExportProgress(null);
    }
  }

  const plan = encoded ? getSheetPlan(encoded.sheetSize, encoded.result.totalFrames) : [];
  const cardCount = plan.length;
  const safeSheetIndex =
    cardCount > 0 ? Math.min(Math.max(sheetIndex, 0), cardCount - 1) : 0;
  const page = plan[safeSheetIndex] ?? null;
  const unit = encoded ? sheetUnitLabel(encoded.sheetSize) : 'card';
  const unitLabel = cardCount === 1 ? unit : `${unit}s`;

  const controlsDisabled = busy || exporting !== null;
  const exportDisabled = !encoded || controlsDisabled;
  const ficheDisabled = !encoded || controlsDisabled;

  const sheetMeta =
    encoded && page
      ? `${sheetSizeLabel(encoded.sheetSize)} / ${page.cols}x${page.rows} / ${pad2(
          cardCount
        )} ${unitLabel}`
      : 'No encode';

  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="border-b border-rule">
        <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between gap-6 px-5 md:px-8">
          <div className="flex items-center gap-3">
            <a href="/" aria-label="TILES home">
              <TilesWordmark />
            </a>
            <span className="font-sans text-[15px] font-light text-muted">Studio</span>
          </div>

          <nav
            aria-label="Studio navigation"
            className="hidden items-center gap-8 font-sans text-[15px] font-light text-muted md:flex"
          >
            <a href="/" className="hover:text-ink">
              Landing
            </a>
            <a href="/reader" className="hover:text-ink">
              Reader
            </a>
            <span className="text-ink">Studio</span>
          </nav>

          <div className="flex items-center gap-3">
            <a href="/reader" className={PILL}>
              Scan a card
            </a>
          </div>
        </div>
      </header>

      <section className="border-b border-rule">
        <div className="mx-auto max-w-[1440px] px-5 md:px-8">
          <div className="grid gap-8 py-10 md:grid-cols-[1.12fr_0.88fr] md:gap-12 md:py-14">
            <div>
              <h1 className="max-w-[13ch] font-sans text-[48px] font-light leading-[0.92] tracking-[-0.045em] text-ink sm:text-[64px] lg:text-[80px]">
                Card studio.
              </h1>
              <p className="mt-5 max-w-[52ch] font-sans text-[16px] leading-relaxed text-muted md:text-[18px]">
                Compose a document, sign it on this device, and turn it into a printable issue —
                one A6 card per QR, or one dense A4 contact sheet. No account, no upload, no
                network request.
              </p>
            </div>

            <dl className="grid grid-cols-3 gap-4 self-end border-t border-rule pt-4 font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
              <div>
                <dt>Format</dt>
                <dd className="mt-1 text-ink">
                  {sheetSizeLabel(sheetSize)} / {sheetGridLabel(sheetSize)}
                </dd>
              </div>
              <div>
                <dt>Signature</dt>
                <dd className="mt-1 text-ink">Ed25519</dd>
              </div>
              <div>
                <dt>Network</dt>
                <dd className="mt-1 text-ink">0 requests</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <div className="mx-auto grid max-w-[1440px] gap-6 px-5 py-8 md:px-8 md:py-10 xl:grid-cols-[0.95fr_1.05fr] xl:gap-8">
        <div className="space-y-6">
          <StudioPanel
            id="studio-manifest"
            index="01"
            title="Manifest"
            meta={`${pad2(manifest.pages.length)} pages / ${manifest.type}`}
          >
            <ManifestForm
              manifest={manifest}
              onChange={handleManifestChange}
              onSubmit={handleEncode}
              busy={controlsDisabled}
            />
          </StudioPanel>

          <StudioPanel
            id="studio-capacity"
            index="02"
            title="Capacity"
            meta="Real deflate / 850 B chunks"
          >
            <CapacityMeter manifest={manifest} sheetSize={sheetSize} />
          </StudioPanel>

          <StudioPanel
            id="studio-issuer"
            index="03"
            title="Issuer"
            meta="Localstorage / offline"
          >
            <KeypairPanel onKeypairChange={setKeypair} />
          </StudioPanel>
        </div>

        <div className="space-y-6">
          <StudioPanel id="studio-sheet" index="04" title="Issue" meta={sheetMeta}>
            <SheetControls
              sheetSize={sheetSize}
              onSheetSizeChange={handleSheetSizeChange}
              theme={theme}
              onThemeChange={handleThemeChange}
              sheetIndex={safeSheetIndex}
              sheetCount={cardCount}
              onSheetIndexChange={handleSheetIndexChange}
              gridLabel={page ? `${page.cols}×${page.rows}` : undefined}
              disabled={controlsDisabled}
            />

            {error ? (
              <div
                className="mt-4 break-words border border-accent/40 bg-accent/5 px-4 py-3 font-mono text-[9px] uppercase leading-relaxed tracking-[0.06em] text-accent"
                role="alert"
              >
                {error}
              </div>
            ) : null}

            {notice ? (
              <p
                className="mt-4 break-words border border-rule bg-surface px-4 py-3 font-mono text-[9px] uppercase leading-relaxed tracking-[0.06em] text-ink"
                role="status"
              >
                {notice}
              </p>
            ) : null}

            {encoded && encoded.sheetSize === '3x4-A6' && cardCount > 1 ? (
              <p className="mt-4 border border-rule bg-surface px-4 py-3 font-mono text-[9px] uppercase leading-relaxed tracking-[0.06em] text-ink">
                A6 issue — {pad2(cardCount)} cards / one QR per card. A4 fits up to 24 frames on
                one contact sheet.
              </p>
            ) : null}

            {encoded && encoded.result.totalFrames > 200 ? (
              <p className="mt-4 border border-accent/40 bg-accent/5 px-4 py-3 font-mono text-[9px] uppercase leading-relaxed tracking-[0.06em] text-accent">
                Large issue — {pad3(encoded.result.totalFrames)} frames. Export may take a while.
              </p>
            ) : null}

            {encoded ? (
              <SheetCanvas
                className="mt-5"
                encodeResult={encoded.result}
                manifest={encoded.manifest}
                sheetSize={encoded.sheetSize}
                sheetIndex={safeSheetIndex}
                theme={theme}
              />
            ) : (
              <div className="mt-5 flex min-h-80 items-center justify-center border border-dashed border-rule bg-paper px-6 py-12 text-center">
                <div>
                  <p className="font-sans text-[20px] font-light tracking-[-0.02em] text-ink">
                    No card yet
                  </p>
                  <p className="mt-2 max-w-[32ch] font-sans text-[15px] leading-relaxed text-muted">
                    Fill the manifest and encode to preview the printed card.
                  </p>
                </div>
              </div>
            )}

            {encoded && page ? (
              <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-rule pt-4 sm:grid-cols-4">
                <div>
                  <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                    FRAMES
                  </dt>
                  <dd className="mt-1 font-mono text-[11px] text-ink">
                    {page.count === 1
                      ? pad3(page.start + 1)
                      : `${pad3(page.start + 1)}–${pad3(page.end)}`}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                    TOTAL
                  </dt>
                  <dd className="mt-1 font-mono text-[11px] text-ink">
                    {pad3(encoded.result.totalFrames)}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                    PAPER
                  </dt>
                  <dd className="mt-1 font-mono text-[11px] text-ink">
                    {sheetSizeLabel(encoded.sheetSize)} / {sheetGridLabel(encoded.sheetSize)}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                    SIG
                  </dt>
                  <dd className="mt-1 font-mono text-[11px] text-ink">
                    {encoded.result.anonymous ? 'ANON' : 'ED25519'}
                  </dd>
                </div>
              </dl>
            ) : null}

            <div className="mt-5 grid gap-2 sm:grid-cols-3">
              <button
                type="button"
                className={EXPORT_PRIMARY}
                onClick={() => void handlePngExport()}
                disabled={exportDisabled}
                aria-busy={exporting === 'png'}
              >
                {exporting === 'png'
                  ? exportProgress
                    ? `Rendering ${pad2(exportProgress.current)}/${pad2(exportProgress.total)}`
                    : 'Rendering ...'
                  : `PNG / ${cardCount > 0 ? pad2(cardCount) : '--'} ${unitLabel}`}
              </button>
              <button
                type="button"
                className={EXPORT_SECONDARY}
                onClick={() => void handlePdfExport()}
                disabled={exportDisabled}
                aria-busy={exporting === 'pdf'}
              >
                {exporting === 'pdf'
                  ? exportProgress
                    ? `Paginating ${pad2(exportProgress.current)}/${pad2(exportProgress.total)}`
                    : 'Paginating ...'
                  : `PDF / ${cardCount > 0 ? pad2(cardCount) : '--'} ${
                      cardCount === 1 ? 'page' : 'pages'
                    }`}
              </button>
              <button
                type="button"
                className={EXPORT_SECONDARY}
                onClick={() => void handleFicheExport()}
                disabled={ficheDisabled}
              >
                Data file / .fiche
              </button>
            </div>

            <p className="mt-3 font-mono text-[9px] uppercase leading-relaxed tracking-[0.1em] text-muted">
              PNG one file per {unit}, zipped when multiple / PDF one {unit} per page / 300 DPI /
              .fiche is the same signed payload
            </p>
          </StudioPanel>
        </div>
      </div>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-2 px-5 py-5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted md:flex-row md:items-center md:justify-between md:px-8">
          <span>TILES / STUDIO / LOCAL ENCODE ONLY</span>
          <span>
            {encoded
              ? `${pad3(encoded.result.totalFrames)} FRAMES / ${pad2(cardCount)} ${unitLabel.toUpperCase()} / ${sheetSizeLabel(
                  encoded.sheetSize
                )} ${sheetGridLabel(encoded.sheetSize)}`
              : 'AWAITING MANIFEST'}
          </span>
        </div>
      </footer>
    </main>
  );
}
