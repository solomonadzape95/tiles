/**
 * sanitize.ts — safe rendering for untrusted fiche content.
 *
 * Markdown and SVG are attacker-controlled. A valid signature proves the
 * issuer signed the bytes; it does not make the bytes safe.
 */

import { marked } from 'marked';
import DOMPurify from 'dompurify';

const MARKDOWN_TAGS = [
  'p', 'br', 'strong', 'em', 'del', 'code', 'pre', 'blockquote',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr',
  'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
];

const MARKDOWN_ATTRS = ['href', 'title', 'class'];

const SVG_FORBID_TAGS = ['script', 'foreignObject', 'iframe', 'object', 'embed'];
const SVG_FORBID_ATTR = [
  'onload', 'onerror', 'onclick', 'onmouseover', 'onfocus', 'onbegin',
  'onend', 'onrepeat', 'href', 'xlink:href',
];

let hooksInstalled = false;

function installSvgHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (!(node instanceof Element)) return;
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith('on')) {
        node.removeAttribute(attr.name);
        continue;
      }
      if ((name === 'href' || name === 'xlink:href') && !value.startsWith('#')) {
        node.removeAttribute(attr.name);
      }
      if (value.startsWith('javascript:') || value.startsWith('data:text/html')) {
        node.removeAttribute(attr.name);
      }
    }
  });
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderMarkdown(markdown: string): string {
  const raw = marked.parse(markdown, { async: false, gfm: true, breaks: false }) as string;
  if (typeof window === 'undefined') {
    // DOMPurify needs a DOM. The Viewer renders after mount; this fallback
    // keeps SSR from crashing without injecting unsanitized HTML.
    return escapeHtml(markdown);
  }
  return DOMPurify.sanitize(raw, {
    ALLOWED_TAGS: MARKDOWN_TAGS,
    ALLOWED_ATTR: MARKDOWN_ATTRS,
    ALLOW_DATA_ATTR: false,
  });
}

export function sanitizeSvg(svg: string): string {
  if (typeof window === 'undefined') return '';
  installSvgHooks();
  return DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: SVG_FORBID_TAGS,
    FORBID_ATTR: SVG_FORBID_ATTR,
    ALLOW_DATA_ATTR: false,
  });
}

export function isSafeArchivePath(path: string): boolean {
  if (path.trim() === '') return false;
  if (path.includes('\0')) return false;
  if (path.startsWith('/') || path.startsWith('\\')) return false;
  if (path.split(/[\\/]/).some((part) => part === '..')) return false;
  return true;
}

export function sanitizeFilename(name: string): string {
  const base = name.trim().replace(/[\\/]+/g, '_');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 128);
  return cleaned || 'untitled';
}
