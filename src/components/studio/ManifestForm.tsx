'use client';

import { useId, useState, type FormEvent } from 'react';
import {
  PageFormatError,
  validateManifest,
  type FicheType,
  type Manifest,
  type ManifestPage,
  type PageFormat,
} from '@/lib/fiche-codec';

const FICHE_TYPES: readonly FicheType[] = ['zine', 'dossier', 'manual', 'archive'];
const PAGE_FORMATS: readonly PageFormat[] = ['md', 'svg', 'json', 'text', 'midi'];
const MAX_PAGES = 255;

const INPUT_CLASS =
  'mt-1.5 min-h-11 w-full border border-rule bg-white px-3 py-2 font-sans text-sm text-ink transition-colors placeholder:text-muted/60 focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted';
const LABEL_CLASS = 'block font-mono text-[9px] uppercase tracking-[0.16em] text-muted';
const PILL_BASE =
  'inline-flex items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40';
const PILL_OUTLINE_BASE = `${PILL_BASE} min-h-10 border border-ink/30 px-3 py-1.5 text-ink hover:border-ink hover:bg-ink hover:text-paper`;
const PILL_OUTLINE = `${PILL_OUTLINE_BASE} font-sans text-[11px] font-medium`;
const PILL_OUTLINE_MONO = `${PILL_OUTLINE_BASE} font-mono text-[9px] uppercase tracking-[0.12em]`;
const PILL_ICON = `${PILL_BASE} min-h-10 min-w-10 border border-ink/30 px-2.5 py-1.5 font-sans text-[12px] text-ink hover:border-ink hover:bg-ink hover:text-paper`;
const PILL_PRIMARY = `${PILL_BASE} min-h-11 bg-ink px-5 py-2 font-sans text-[13px] font-medium tracking-[-0.01em] text-paper hover:bg-accent`;
const FIELD_ERROR_CLASS =
  'mt-1.5 break-words font-mono text-[9px] uppercase tracking-[0.08em] text-accent';

/**
 * Four editable starting points. Each one is a complete, valid manifest
 * skeleton — selecting a preset never locks the fields.
 */
export function createManifestTemplate(type: FicheType, created = new Date().toISOString()): Manifest {
  switch (type) {
    case 'dossier':
      return {
        v: 1,
        type,
        meta: {
          title: 'FIELD DOSSIER 0042',
          author: 'BUREAU OF RECORDS',
          created,
        },
        pages: [
          {
            id: 'subject.txt',
            format: 'text',
            body: [
              'SUBJECT  : UNIDENTIFIED ARCHIVE DEPOSIT',
              'ORIGIN   : OFFLINE / NO NETWORK',
              'CUSTODY  : LOCAL READER',
              '',
              'FINDINGS',
              '1. The document verifies without an out-of-band key.',
              '2. The issuer fingerprint is printed on every sheet.',
              '3. A self-signed card proves integrity, not identity.',
            ].join('\n'),
          },
        ],
      };
    case 'manual':
      return {
        v: 1,
        type,
        meta: {
          title: 'TILES OPERATOR MANUAL',
          author: 'TILES WORKING GROUP',
          created,
        },
        pages: [
          {
            id: '01-boot',
            format: 'md',
            body: '# 01 / BOOT\n\nConnect nothing. The archive is already here.\n\n- Open the Studio\n- Write a manifest\n- Encode and print\n',
          },
          {
            id: '02-scan',
            format: 'md',
            body: '# 02 / SCAN\n\nPoint the reader at the sheet. Tiles may arrive in any order.\n\n```\nTILES: 007 / 012\nSIG  : ED25519\n```\n',
          },
        ],
      };
    case 'archive':
      return {
        v: 1,
        type,
        meta: {
          title: '100-YEAR ARCHIVE',
          author: 'DEPOSIT 1974',
          created,
        },
        pages: [
          {
            id: 'README.md',
            format: 'md',
            body: '# DEPOSIT 1974\n\nA small, self-contained archive intended to outlive its links.\n\nEverything needed to verify this deposit travels inside it.\n',
          },
          {
            id: 'INDEX.json',
            format: 'json',
            body: '{\n  "deposit": "1974",\n  "medium": "qr-microfiche",\n  "network": "none",\n  "status": "offline"\n}\n',
          },
        ],
      };
    case 'zine':
    default:
      return {
        v: 1,
        type: 'zine',
        meta: {
          title: 'THE SLOW PRESS',
          author: 'T. ARCHIVIST',
          created,
        },
        pages: [
          {
            id: 'editorial',
            format: 'md',
            body: '# THE SLOW PRESS\n\nA micro-zine for the end of the feed.\n\n> Print it. Pass it on. Read it offline.\n\nThis sheet carries its own signature, its own index, and its own future.\n',
          },
        ],
      };
  }
}

export interface ManifestFormProps {
  manifest: Manifest;
  onChange: (manifest: Manifest) => void;
  onSubmit: (manifest: Manifest) => void | Promise<void>;
  busy?: boolean;
}

type FieldErrors = Record<string, string>;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function fieldKeyForPage(index: number, field: 'id' | 'format' | 'body'): string {
  return `page-${index}-${field}`;
}

function mapValidationError(error: unknown, manifest: Manifest): FieldErrors {
  const message = error instanceof Error ? error.message : String(error);

  if (error instanceof PageFormatError) {
    const pageId = message.match(/Page "([^"]*)"/)?.[1];
    const index = pageId === undefined ? -1 : manifest.pages.findIndex((page) => page.id === pageId);
    if (index >= 0) return { [fieldKeyForPage(index, 'format')]: message };
  }

  if (message.includes('meta.title')) return { title: message };
  if (message.includes('meta.author')) return { author: message };
  if (message.includes('meta.created')) return { _form: message };

  const pageMatch = message.match(/pages\[(\d+)\]\.(id|body)/);
  if (pageMatch) {
    return {
      [fieldKeyForPage(Number(pageMatch[1]), pageMatch[2] as 'id' | 'body')]: message,
    };
  }

  if (message.toLowerCase().includes('duplicate page id')) {
    const duplicateId = message.match(/"([^"]+)"/)?.[1];
    if (duplicateId !== undefined) {
      const lastIndex = manifest.pages.reduce(
        (found, page, index) => (page.id === duplicateId ? index : found),
        -1
      );
      if (lastIndex >= 0) return { [fieldKeyForPage(lastIndex, 'id')]: message };
    }
  }

  if (error instanceof Error && 'code' in error) {
    return { _form: `${String((error as { code: unknown }).code)} — ${message}` };
  }

  return { _form: message };
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className={FIELD_ERROR_CLASS} role="alert">
      {message}
    </p>
  );
}

export function ManifestForm({ manifest, onChange, onSubmit, busy = false }: ManifestFormProps) {
  const formId = useId();
  const [errors, setErrors] = useState<FieldErrors>({});

  function clearFieldError(key: string) {
    setErrors((previous) => {
      if (!(key in previous)) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }

  function clearPageErrors() {
    setErrors((previous) => {
      const next = Object.fromEntries(
        Object.entries(previous).filter(([key]) => !key.startsWith('page-') && key !== '_form')
      );
      return next;
    });
  }

  function updateMeta(field: 'title' | 'author', value: string) {
    onChange({ ...manifest, meta: { ...manifest.meta, [field]: value } });
    clearFieldError(field);
  }

  function updateType(type: FicheType) {
    onChange({ ...manifest, type });
    clearFieldError('_form');
  }

  function updatePage(index: number, patch: Partial<ManifestPage>) {
    onChange({
      ...manifest,
      pages: manifest.pages.map((page, pageIndex) =>
        pageIndex === index ? { ...page, ...patch } : page
      ),
    });

    if ('id' in patch) clearFieldError(fieldKeyForPage(index, 'id'));
    if ('format' in patch) clearFieldError(fieldKeyForPage(index, 'format'));
    if ('body' in patch) clearFieldError(fieldKeyForPage(index, 'body'));
    clearFieldError('_form');
  }

  function nextPageId(): string {
    const used = new Set(manifest.pages.map((page) => page.id));
    let counter = manifest.pages.length + 1;
    let id = `page-${pad2(counter)}`;
    while (used.has(id)) {
      counter += 1;
      id = `page-${pad2(counter)}`;
    }
    return id;
  }

  function addPage() {
    if (manifest.pages.length >= MAX_PAGES) return;
    onChange({
      ...manifest,
      pages: [...manifest.pages, { id: nextPageId(), format: 'md', body: '' }],
    });
    clearPageErrors();
  }

  function removePage(index: number) {
    if (manifest.pages.length <= 1) return;
    onChange({
      ...manifest,
      pages: manifest.pages.filter((_, pageIndex) => pageIndex !== index),
    });
    clearPageErrors();
  }

  function movePage(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= manifest.pages.length) return;
    const pages = [...manifest.pages];
    const moved = pages[index];
    pages[index] = pages[target];
    pages[target] = moved;
    onChange({ ...manifest, pages });
    clearPageErrors();
  }

  function applyTemplate(type: FicheType) {
    onChange(createManifestTemplate(type));
    setErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const localErrors: FieldErrors = {};
    if (manifest.meta.title.trim() === '') localErrors.title = 'TITLE REQUIRED';
    if (manifest.meta.author.trim() === '') localErrors.author = 'AUTHOR REQUIRED';

    const seen = new Map<string, number>();
    manifest.pages.forEach((page, index) => {
      const id = page.id.trim();
      if (id === '') {
        localErrors[fieldKeyForPage(index, 'id')] = 'PAGE ID REQUIRED';
        return;
      }
      const firstIndex = seen.get(id);
      if (firstIndex !== undefined) {
        localErrors[fieldKeyForPage(index, 'id')] =
          `DUPLICATE PAGE ID — FIRST USED BY PAGE ${pad2(firstIndex + 1)}`;
        return;
      }
      seen.set(id, index);
    });

    try {
      const valid = validateManifest(manifest);
      if (Object.keys(localErrors).length > 0) {
        setErrors(localErrors);
        return;
      }
      setErrors({});
      await onSubmit(valid);
    } catch (error) {
      setErrors({ ...mapValidationError(error, manifest), ...localErrors });
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
          PRESET
        </span>
        {FICHE_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            className={PILL_OUTLINE_MONO}
            onClick={() => applyTemplate(type)}
            disabled={busy}
            aria-label={`Load ${type} template`}
          >
            {type}
          </button>
        ))}
      </div>

      {errors._form ? (
        <div
          className="mt-4 border border-accent/40 bg-accent/5 px-3 py-2 font-mono text-[10px] uppercase leading-relaxed tracking-[0.06em] text-accent"
          role="alert"
        >
          {errors._form}
        </div>
      ) : null}

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className={LABEL_CLASS} htmlFor={`${formId}-title`}>
            TITLE / MAX 200
          </label>
          <input
            id={`${formId}-title`}
            className={INPUT_CLASS}
            type="text"
            value={manifest.meta.title}
            maxLength={200}
            onChange={(event) => updateMeta('title', event.target.value)}
            placeholder="DOCUMENT TITLE"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={errors.title ? `${formId}-title-error` : undefined}
          />
          <div id={`${formId}-title-error`}>
            <FieldError message={errors.title} />
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS} htmlFor={`${formId}-author`}>
            AUTHOR / MAX 120
          </label>
          <input
            id={`${formId}-author`}
            className={INPUT_CLASS}
            type="text"
            value={manifest.meta.author}
            maxLength={120}
            onChange={(event) => updateMeta('author', event.target.value)}
            placeholder="PUBLISHER NAME"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            aria-invalid={errors.author ? true : undefined}
            aria-describedby={errors.author ? `${formId}-author-error` : undefined}
          />
          <div id={`${formId}-author-error`}>
            <FieldError message={errors.author} />
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS} htmlFor={`${formId}-type`}>
            CARD TYPE
          </label>
          <select
            id={`${formId}-type`}
            className={INPUT_CLASS}
            value={manifest.type}
            onChange={(event) => updateType(event.target.value as FicheType)}
            disabled={busy}
          >
            {FICHE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-7 flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3">
        <div className="flex items-baseline gap-2">
          <h3 className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">PAGES</h3>
          <span className="font-mono text-[10px] tracking-[0.1em] text-ink">
            {pad2(manifest.pages.length)}
          </span>
        </div>
        <button
          type="button"
          className={PILL_OUTLINE}
          onClick={addPage}
          disabled={busy || manifest.pages.length >= MAX_PAGES}
        >
          + Add page
        </button>
      </div>

      <div className="mt-4 space-y-4">
        {manifest.pages.map((page, index) => {
          const idError = errors[fieldKeyForPage(index, 'id')];
          const formatError = errors[fieldKeyForPage(index, 'format')];
          const bodyError = errors[fieldKeyForPage(index, 'body')];

          return (
            <fieldset key={index} className="border border-rule p-4">
              <legend className="px-2 font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                PAGE {pad2(index + 1)}
              </legend>

              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-40 flex-1">
                  <label className={LABEL_CLASS} htmlFor={`${formId}-page-${index}-id`}>
                    ID / MAX 128
                  </label>
                  <input
                    id={`${formId}-page-${index}-id`}
                    className={INPUT_CLASS}
                    type="text"
                    value={page.id}
                    maxLength={128}
                    onChange={(event) => updatePage(index, { id: event.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={busy}
                    aria-invalid={idError ? true : undefined}
                    aria-describedby={
                      idError ? `${formId}-page-${index}-id-error` : undefined
                    }
                  />
                  <div id={`${formId}-page-${index}-id-error`}>
                    <FieldError message={idError} />
                  </div>
                </div>

                <div className="w-full sm:w-36">
                  <label className={LABEL_CLASS} htmlFor={`${formId}-page-${index}-format`}>
                    FORMAT
                  </label>
                  <select
                    id={`${formId}-page-${index}-format`}
                    className={INPUT_CLASS}
                    value={page.format}
                    onChange={(event) =>
                      updatePage(index, { format: event.target.value as PageFormat })
                    }
                    disabled={busy}
                    aria-invalid={formatError ? true : undefined}
                    aria-describedby={
                      formatError ? `${formId}-page-${index}-format-error` : undefined
                    }
                  >
                    {PAGE_FORMATS.map((format) => (
                      <option key={format} value={format}>
                        {format.toUpperCase()}
                      </option>
                    ))}
                  </select>
                  <div id={`${formId}-page-${index}-format-error`}>
                    <FieldError message={formatError} />
                  </div>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className={PILL_ICON}
                    onClick={() => movePage(index, -1)}
                    disabled={busy || index === 0}
                    aria-label={`Move page ${index + 1} up`}
                    title="MOVE UP"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className={PILL_ICON}
                    onClick={() => movePage(index, 1)}
                    disabled={busy || index === manifest.pages.length - 1}
                    aria-label={`Move page ${index + 1} down`}
                    title="MOVE DOWN"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className={`${PILL_BASE} min-h-10 border border-rule px-3 py-1.5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted hover:border-accent/60 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40`}
                    onClick={() => removePage(index)}
                    disabled={busy || manifest.pages.length <= 1}
                    aria-label={`Remove page ${index + 1}`}
                    title="REMOVE PAGE"
                  >
                    Remove
                  </button>
                </div>
              </div>

              <div className="mt-3">
                <label className={LABEL_CLASS} htmlFor={`${formId}-page-${index}-body`}>
                  BODY
                </label>
                <textarea
                  id={`${formId}-page-${index}-body`}
                  className={`${INPUT_CLASS} min-h-36 resize-y font-mono text-xs leading-relaxed`}
                  value={page.body}
                  onChange={(event) => updatePage(index, { body: event.target.value })}
                  spellCheck={false}
                  disabled={busy}
                  placeholder="PAGE BODY"
                  aria-invalid={bodyError ? true : undefined}
                  aria-describedby={
                    bodyError ? `${formId}-page-${index}-body-error` : undefined
                  }
                />
                <div id={`${formId}-page-${index}-body-error`}>
                  <FieldError message={bodyError} />
                </div>
              </div>
            </fieldset>
          );
        })}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-rule pt-5">
        <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-muted" role="status">
          {busy ? 'ENCODING / SIGNING ...' : 'ED25519 SIGNED ON DEVICE / NO NETWORK'}
        </p>
        <button
          type="submit"
          className={PILL_PRIMARY}
          disabled={busy}
          aria-busy={busy}
        >
          {busy ? 'Encoding ...' : 'Encode card'}
        </button>
      </div>
    </form>
  );
}

export default ManifestForm;
