#!/usr/bin/env node
/**
 * Multi-card export smoke test.
 *
 * Requires a running static build and Google Chrome:
 *   npx serve out -l 53380
 *   npm install --no-save --package-lock=false playwright-core
 *   node scripts/export-smoke.mjs
 */

import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { unzipSync } from 'fflate';

const BASE_URL = (process.env.DEMO_BASE_URL ?? 'http://localhost:53380').replace(/\/$/, '');
const CHROME_PATH =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PDFINFO = process.env.PDFINFO_PATH ?? '/opt/homebrew/bin/pdfinfo';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function makeBody(size = 9000) {
  let seed = 0x12345678;
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,;:-';
  let out = '# STRESS ISSUE\n\n';
  for (let index = 0; index < size; index += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out += alphabet[seed % alphabet.length];
    if (index % 96 === 95) out += '\n';
  }
  return out;
}

function isPng(bytes) {
  return (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

async function main() {
  const work = await mkdtemp(path.join(tmpdir(), 'tiles-export-smoke-'));
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  const results = [];
  const check = async (name, fn) => {
    try {
      const detail = await fn();
      results.push({ name, pass: true, detail });
    } catch (error) {
      results.push({ name, pass: false, detail: error.message });
    }
  };

  try {
    await page.goto(`${BASE_URL}/studio`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);

    const body = makeBody();
    await page.locator('textarea[placeholder="PAGE BODY"]').fill(body);
    await page.getByRole('button', { name: 'Encode card' }).click();

    const notice = page
      .locator('section[aria-labelledby="studio-sheet"] [role="status"]')
      .filter({ hasText: /Encoded/i })
      .first();
    await notice.waitFor({ state: 'visible', timeout: 45_000 });
    const noticeText = await notice.innerText();
    const countMatch = noticeText.match(/(\d+)\s+CARDS?/i);
    assert(countMatch, `Could not read card count from: ${noticeText}`);
    const cardCount = Number(countMatch[1]);
    assert(cardCount > 1, `Expected a multi-card issue, got ${cardCount}`);

    const card = page
      .locator('section[aria-labelledby="studio-sheet"] canvas')
      .first();
    await card.waitFor({ state: 'visible', timeout: 45_000 });

    results.push({
      name: 'Multi-frame encode produces a multi-card issue',
      pass: true,
      detail: noticeText,
    });

    await check('Card navigation reaches card 02', async () => {
      await page.getByRole('button', { name: 'Next card' }).click();
      await page.waitForTimeout(250);
      const text = await page.locator('section[aria-labelledby="studio-sheet"]').innerText();
      assert(/02\s*\/\s*\d{2}/.test(text), `Missing 02/xx in: ${text.slice(0, 300)}`);
      return '02/xx visible';
    });

    await check('PNG export downloads a ZIP with one PNG per card', async () => {
      const downloadPromise = page.waitForEvent('download', { timeout: 60_000 });
      await page.getByRole('button', { name: /PNG \// }).click();
      const download = await downloadPromise;
      const file = path.join(work, 'cards.zip');
      await download.saveAs(file);
      assert(download.suggestedFilename().endsWith('.zip'), 'PNG export was not a ZIP');
      const entries = unzipSync(new Uint8Array(await readFile(file)));
      const pngs = Object.entries(entries).filter(([name]) => name.endsWith('.png'));
      assert(pngs.length === cardCount, `Expected ${cardCount} PNGs, got ${pngs.length}`);
      assert(pngs.every(([, bytes]) => isPng(bytes)), 'One or more ZIP entries are not PNGs');
      return `${pngs.length} PNGs in ${download.suggestedFilename()}`;
    });

    await check('PDF export downloads a multi-page PDF', async () => {
      const downloadPromise = page.waitForEvent('download', { timeout: 60_000 });
      await page.getByRole('button', { name: /PDF \// }).click();
      const download = await downloadPromise;
      const file = path.join(work, 'issue.pdf');
      await download.saveAs(file);
      const bytes = await readFile(file);
      assert(bytes.subarray(0, 5).toString() === '%PDF-', 'Export is not a PDF');
      assert(bytes.length > 10_000, `PDF is suspiciously small: ${bytes.length} bytes`);
      const info = execFileSync(PDFINFO, [file], { encoding: 'utf8' });
      const pages = Number(info.match(/^Pages:\s+(\d+)/m)?.[1]);
      assert(pages === cardCount, `Expected ${cardCount} PDF pages, got ${pages}`);
      return `${download.suggestedFilename()} / ${pages} pages / ${bytes.length} bytes`;
    });

    await check('A4 contact sheet keeps the same issue on one sheet', async () => {
      await page.getByRole('button', { name: /A4 \/ contact sheet/ }).click();
      await page
        .locator('section[aria-labelledby="studio-sheet"] canvas')
        .waitFor({ state: 'visible', timeout: 45_000 });
      const text = await page.locator('section[aria-labelledby="studio-sheet"]').innerText();
      assert(/A4 \/ contact sheet/.test(text), 'A4 format is not selected');
      assert(/01 \/ 01/.test(text), `Expected one A4 sheet, got: ${text.slice(0, 400)}`);
      assert(/3×3 A4|3x3 A4/.test(text), `Expected a 3x3 A4 sheet, got: ${text.slice(0, 400)}`);
      return 'one 3×3 A4 sheet without re-encoding';
    });

    await check('Single-card PNG export downloads a PNG, not a ZIP', async () => {
      const single = await context.newPage();
      try {
        await single.goto(`${BASE_URL}/studio`, { waitUntil: 'networkidle' });
        await single.getByRole('button', { name: 'Encode card' }).click();
        await single
          .locator('section[aria-labelledby="studio-sheet"] [role="status"]')
          .filter({ hasText: /Encoded/i })
          .first()
          .waitFor({ state: 'visible', timeout: 45_000 });
        const downloadPromise = single.waitForEvent('download', { timeout: 60_000 });
        await single.getByRole('button', { name: /PNG \// }).click();
        const download = await downloadPromise;
        const file = path.join(work, 'single.png');
        await download.saveAs(file);
        assert(download.suggestedFilename().endsWith('.png'), 'Single-card export was not a PNG');
        const bytes = await readFile(file);
        assert(isPng(bytes), 'Single-card export is not a PNG');
        return `${download.suggestedFilename()} / ${bytes.length} bytes`;
      } finally {
        await single.close();
      }
    });

    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);
  } finally {
    await context.close();
    await browser.close();
    await rm(work, { recursive: true, force: true });
  }

  console.log(JSON.stringify({ results, consoleErrors }, null, 2));
  if (results.some((result) => !result.pass)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
