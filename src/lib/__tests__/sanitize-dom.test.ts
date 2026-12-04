// @vitest-environment jsdom
/**
 * sanitize-dom.test.ts — malicious Markdown/SVG fixtures.
 */

import { describe, expect, it } from 'vitest';
import { renderMarkdown, sanitizeSvg } from '../sanitize';

describe('Markdown sanitization', () => {
  it('strips script tags and event handlers', () => {
    const html = renderMarkdown(
      '# Title\n\n<script>alert(1)</script>\n\n<p onclick="alert(2)">body</p>'
    );
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html.toLowerCase()).not.toContain('onclick');
    expect(html).toContain('Title');
    expect(html).toContain('body');
  });

  it('strips javascript URLs', () => {
    const html = renderMarkdown('[click](javascript:alert(1))');
    expect(html.toLowerCase()).not.toContain('javascript:');
  });

  it('keeps ordinary formatting and links', () => {
    const html = renderMarkdown('**bold** and [link](https://example.com)');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('href="https://example.com"');
  });
});

describe('SVG sanitization', () => {
  it('strips scripts, event handlers, and foreignObject', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
      <script>alert(2)</script>
      <foreignObject><body xmlns="http://www.w3.org/1999/xhtml">x</body></foreignObject>
      <rect width="10" height="10" fill="#39FF14" />
    </svg>`;
    const safe = sanitizeSvg(svg).toLowerCase();
    expect(safe).not.toContain('<script');
    expect(safe).not.toContain('onload');
    expect(safe).not.toContain('foreignobject');
    expect(safe).toContain('<rect');
  });

  it('removes external href references', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
      <image href="https://evil.example/x.png" width="10" height="10" />
      <use href="#local" />
    </svg>`;
    const safe = sanitizeSvg(svg);
    expect(safe).not.toContain('evil.example');
    expect(safe).not.toContain('https://');
  });
});
