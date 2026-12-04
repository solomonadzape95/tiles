import { describe, expect, it } from 'vitest';
import { escapeHtml, isSafeArchivePath, sanitizeFilename } from '../sanitize';

describe('archive path safety', () => {
  it('accepts normal relative paths', () => {
    expect(isSafeArchivePath('notes.md')).toBe(true);
    expect(isSafeArchivePath('folder/notes.md')).toBe(true);
  });

  it('rejects traversal, absolute paths, and NUL bytes', () => {
    expect(isSafeArchivePath('../secret')).toBe(false);
    expect(isSafeArchivePath('folder/../../secret')).toBe(false);
    expect(isSafeArchivePath('/etc/passwd')).toBe(false);
    expect(isSafeArchivePath('\\windows\\system32')).toBe(false);
    expect(isSafeArchivePath('bad\0name')).toBe(false);
    expect(isSafeArchivePath('')).toBe(false);
  });

  it('sanitizes filenames into safe slugs', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('_.._etc_passwd');
    expect(sanitizeFilename('My File (final).md')).toBe('My_File_final_.md');
    expect(sanitizeFilename('.hidden')).toBe('hidden');
    expect(sanitizeFilename('')).toBe('untitled');
  });

  it('escapes HTML entities for the server fallback', () => {
    expect(escapeHtml('<script>&"\'')).toBe('&lt;script&gt;&amp;&quot;&#39;');
  });
});
