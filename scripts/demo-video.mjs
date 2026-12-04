#!/usr/bin/env node
/**
 * TILES end-to-end smoke test + silent demo recording.
 *
 * Usage:
 *   node scripts/demo-video.mjs
 *
 * Env:
 *   DEMO_BASE_URL  default http://localhost:53380
 *   CHROME_PATH    default /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
 *   FFMPEG_PATH    default /opt/homebrew/bin/ffmpeg
 *   FFPROBE_PATH   default /opt/homebrew/bin/ffprobe
 *
 * The script launches system Chrome headless at 1440x900, records a paced
 * product walkthrough to a temp dir, converts it to demo/tiles-demo.mp4
 * (H.264, no audio, faststart), extracts a poster, removes temp artifacts,
 * then re-runs the assertions without recording.
 *
 * It does not touch src/ and does not add dependencies to package.json.
 */

import { execFileSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = (process.env.DEMO_BASE_URL ?? 'http://localhost:53380').replace(/\/$/, '');
const CHROME_PATH =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FFMPEG = process.env.FFMPEG_PATH ?? '/opt/homebrew/bin/ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH ?? '/opt/homebrew/bin/ffprobe';
const VIEWPORT = { width: 1440, height: 900 };
const DEMO_DIR = path.join(ROOT, 'demo');
const MP4_PATH = path.join(DEMO_DIR, 'tiles-demo.mp4');
const POSTER_PATH = path.join(DEMO_DIR, 'tiles-demo-poster.jpg');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function normalize(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

async function exists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

function probe(file) {
  const raw = execFileSync(
    FFPROBE,
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration,size,bit_rate:stream=codec_name,codec_type,width,height,r_frame_rate,pix_fmt',
      '-of',
      'json',
      file,
    ],
    { encoding: 'utf8' }
  );
  return JSON.parse(raw);
}

function shellQuote(value) {
  return /[^A-Za-z0-9_./:=+-]/.test(value) ? `'${value.replaceAll("'", `'\\''`)}'` : value;
}

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------

function attachErrorCollectors(page, bucket) {
  page.on('console', (message) => {
    if (message.type() === 'error') {
      bucket.push({ kind: 'console.error', url: page.url(), text: message.text() });
    }
  });
  page.on('pageerror', (error) => {
    bucket.push({ kind: 'pageerror', url: page.url(), text: error.message });
  });
}

async function settle(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await sleep(150);
}

/** Eased, frame-driven scroll so the recording never snaps. */
async function smoothScrollToY(page, targetY, duration = 900) {
  await page.evaluate(
    async ({ targetY: requested, duration: ms }) => {
      const maximum = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const startY = window.scrollY;
      const targetY = Math.max(0, Math.min(requested, maximum));
      if (Math.abs(targetY - startY) < 2) return;

      await new Promise((resolve) => {
        const startedAt = performance.now();
        const tick = (now) => {
          const t = Math.min(1, (now - startedAt) / ms);
          const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          window.scrollTo(0, startY + (targetY - startY) * eased);
          if (t < 1) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
    },
    { targetY, duration }
  );
  await sleep(80);
}

async function smoothScrollToSelector(page, selector, { offset = 120, duration = 1000 } = {}) {
  const targetY = await page.locator(selector).first().evaluate((element, off) => {
    return element.getBoundingClientRect().top + window.scrollY - off;
  }, offset);
  await smoothScrollToY(page, targetY, duration);
}

async function smoothScrollReader(page, targetY, duration = 700) {
  await page.evaluate(
    async ({ targetY: requested, duration: ms }) => {
      const scroller = document.querySelector('main .overflow-y-auto');
      if (!scroller) return;
      const maximum = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const startY = scroller.scrollTop;
      const targetY = Math.max(0, Math.min(requested, maximum));
      if (Math.abs(targetY - startY) < 2) return;

      await new Promise((resolve) => {
        const startedAt = performance.now();
        const tick = (now) => {
          const t = Math.min(1, (now - startedAt) / ms);
          const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          scroller.scrollTo(0, startY + (targetY - startY) * eased);
          if (t < 1) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
    },
    { targetY, duration }
  );
  await sleep(60);
}

async function installCursor(page) {
  await page.addStyleTag({
    content: `
      #tiles-demo-cursor {
        position: fixed;
        left: 0;
        top: 0;
        z-index: 2147483647;
        width: 28px;
        height: 28px;
        margin: -14px 0 0 -14px;
        pointer-events: none;
        opacity: 0;
        transition: opacity 220ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
        will-change: transform;
      }
      #tiles-demo-cursor.is-visible { opacity: 1; }
      #tiles-demo-cursor > i {
        position: relative;
        display: block;
        width: 100%;
        height: 100%;
        border: 1.5px solid rgba(17, 17, 17, 0.92);
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.08);
        box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.8), 0 2px 10px rgba(0, 0, 0, 0.2);
        transition: transform 120ms ease, background-color 120ms ease;
      }
      #tiles-demo-cursor > i::after {
        content: "";
        position: absolute;
        left: 50%;
        top: 50%;
        width: 4px;
        height: 4px;
        margin: -2px 0 0 -2px;
        border-radius: 50%;
        background: #111;
      }
      #tiles-demo-cursor.is-down > i {
        transform: scale(0.72);
        background: rgba(17, 17, 17, 0.12);
      }
    `,
  });

  await page.evaluate(() => {
    if (document.getElementById('tiles-demo-cursor')) return;
    const cursor = document.createElement('div');
    cursor.id = 'tiles-demo-cursor';
    cursor.innerHTML = '<i></i>';
    document.documentElement.appendChild(cursor);

    let x = window.innerWidth / 2;
    let y = window.innerHeight * 0.66;
    const place = () => {
      cursor.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    };
    place();

    window.addEventListener(
      'mousemove',
      (event) => {
        x = event.clientX;
        y = event.clientY;
        place();
        cursor.classList.add('is-visible');
      },
      { passive: true }
    );
    window.addEventListener('mousedown', () => cursor.classList.add('is-down'), true);
    window.addEventListener('mouseup', () => cursor.classList.remove('is-down'), true);
  });

  await page.mouse.move(VIEWPORT.width * 0.75, VIEWPORT.height * 0.7);
  await sleep(120);
}

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

async function assertLandingHeading(page) {
  const heading = normalize(await page.locator('h1').first().innerText());
  assert(
    heading.toLowerCase() === 'the file is the artefact.',
    `Landing H1 mismatch: ${JSON.stringify(heading)}`
  );
  return heading;
}

async function assertHeroImages(page) {
  const images = page.locator('img[alt*="stock card"]');
  const count = await images.count();
  assert(count === 5, `Expected five hero demo card images, found ${count}`);
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll('img[alt*="stock card"]')];
    return cards.length === 5 && cards.every((image) => image.complete && image.naturalWidth > 0);
  });
  const sources = [];
  for (let index = 0; index < count; index++) {
    const image = images.nth(index);
    const src = await image.getAttribute('src');
    const width = await image.evaluate((element) => element.naturalWidth);
    assert(width > 0, `Hero image failed to load: ${src}`);
    sources.push(src);
  }
  return `${count} images loaded: ${sources.join(', ')}`;
}

async function assertStudioHeading(page) {
  const heading = normalize(await page.locator('h1').first().innerText());
  assert(heading === 'Card studio.', `Studio H1 mismatch: ${JSON.stringify(heading)}`);
  return heading;
}

async function waitForEncoded(page) {
  const sheet = page.locator('section[aria-labelledby="studio-sheet"]');
  const status = sheet.locator('[role="status"]').filter({ hasText: 'ENCODED' }).first();
  await status.waitFor({ state: 'visible', timeout: 45_000 });
  const statusText = normalize(await status.innerText());
  assert(statusText.startsWith('ENCODED'), `Encoded status text mismatch: ${statusText}`);

  const canvas = sheet.locator('canvas');
  await canvas.waitFor({ state: 'visible', timeout: 45_000 });
  await page.waitForFunction(
    () => {
      const element = document.querySelector(
        'section[aria-labelledby="studio-sheet"] canvas'
      );
      if (!element) return false;
      const rect = element.getBoundingClientRect();
      return element.width > 0 && element.height > 0 && rect.width > 0 && rect.height > 0;
    },
    undefined,
    { timeout: 45_000 }
  );
  const box = await canvas.boundingBox();
  assert(box && box.width > 0 && box.height > 0, 'Canvas has a zero-sized bounding box');

  return {
    statusText,
    canvas: `${Math.round(box.width)}x${Math.round(box.height)} CSS px`,
  };
}

async function assertEncodedStatus(page) {
  const sheet = page.locator('section[aria-labelledby="studio-sheet"]');
  const status = sheet.locator('[role="status"]').filter({ hasText: 'ENCODED' }).first();
  await status.waitFor({ state: 'visible', timeout: 45_000 });
  return normalize(await status.innerText());
}

async function assertCanvasNonZero(page) {
  const canvas = page.locator('section[aria-labelledby="studio-sheet"] canvas');
  await canvas.waitFor({ state: 'visible', timeout: 45_000 });
  await page.waitForFunction(
    () => {
      const element = document.querySelector(
        'section[aria-labelledby="studio-sheet"] canvas'
      );
      if (!element) return false;
      const rect = element.getBoundingClientRect();
      return element.width > 0 && element.height > 0 && rect.width > 0 && rect.height > 0;
    },
    undefined,
    { timeout: 45_000 }
  );
  const box = await canvas.boundingBox();
  assert(box && box.width > 0 && box.height > 0, 'Canvas has a zero-sized bounding box');
  return `${await canvas.evaluate((element) => `${element.width}x${element.height}`)} backing px / ${Math.round(
    box.width
  )}x${Math.round(box.height)} CSS px`;
}

async function assertReaderHeading(page) {
  const heading = normalize(await page.locator('h1').first().innerText());
  assert(heading === 'Reader', `Reader H1 mismatch: ${JSON.stringify(heading)}`);
  return heading;
}

async function clickDemoCard(page) {
  const card = page.getByRole('button', { name: /SIGNAL LOST #01/ });
  assert((await card.count()) === 1, `Expected one SIGNAL LOST #01 button, found ${await card.count()}`);
  await card.click();
}

async function assertVerifiedSeal(page) {
  const seal = page.getByText('SIG OK · SELF-SIGNED', { exact: false }).first();
  await seal.waitFor({ state: 'visible', timeout: 45_000 });
  return normalize(await seal.innerText());
}

async function assertDecodedPage(page) {
  const zine = page.locator('[aria-label="Micro-Zine page cover"]');
  await zine.waitFor({ state: 'visible', timeout: 45_000 });
  const text = normalize(await zine.innerText());
  assert(text.includes('SIGNAL LOST'), `Decoded zine missing title: ${text.slice(0, 120)}`);
  assert(
    text.includes('A zine for the last network.'),
    `Decoded zine missing body: ${text.slice(0, 160)}`
  );
  assert(
    text.includes('The feed is not a place.'),
    `Decoded zine missing paragraph: ${text.slice(0, 200)}`
  );
  return text.slice(0, 120);
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

async function recordDemo(browser) {
  const videoDir = await mkdtemp(path.join(tmpdir(), 'tiles-demo-'));
  const consoleErrors = [];
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    recordVideo: { dir: videoDir, size: VIEWPORT },
  });
  const page = await context.newPage();
  attachErrorCollectors(page, consoleErrors);

  const recordStartedAt = Date.now();
  let sealShownAt = 0;
  const checks = [];
  const mark = (name) => checks.push(name);

  try {
    // Landing ---------------------------------------------------------------
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await settle(page);
    await installCursor(page);
    await page.mouse.move(VIEWPORT.width * 0.75, VIEWPORT.height * 0.7);

    await assertLandingHeading(page);
    await assertHeroImages(page);
    mark('landing hero + five demo cards');

    await sleep(2600); // hold while the hero cards finish rising
    await sleep(700);

    // Product grid ----------------------------------------------------------
    await smoothScrollToSelector(page, '#system', { offset: 84, duration: 1300 });
    await sleep(2300);

    const gridBottom = await page
      .locator('#system')
      .evaluate((element) => element.getBoundingClientRect().bottom + window.scrollY);
    await smoothScrollToY(page, gridBottom - VIEWPORT.height + 150, 1300);
    await sleep(1600);

    // Timeline --------------------------------------------------------------
    await smoothScrollToSelector(page, '#timeline', { offset: 88, duration: 1400 });
    await sleep(2800);

    // Studio ----------------------------------------------------------------
    await smoothScrollToY(page, 0, 900);
    await sleep(550);
    await page.locator('nav[aria-label="Primary"] a[href="/studio"]').click();
    await page.waitForURL(/\/studio\/?$/, { timeout: 30_000 });
    await settle(page);
    await installCursor(page);
    await sleep(1000);

    await assertStudioHeading(page);
    mark('studio loads');

    const encodeButton = page.getByRole('button', { name: 'Encode card' });
    const encodeY = await encodeButton.evaluate(
      (element) => element.getBoundingClientRect().top + window.scrollY
    );
    await smoothScrollToY(page, encodeY - VIEWPORT.height * 0.62, 1200);
    await sleep(900);
    await encodeButton.click();

    const encoded = await waitForEncoded(page);
    mark(`encode card (${encoded.statusText})`);

    await smoothScrollToSelector(page, 'section[aria-labelledby="studio-sheet"]', {
      offset: 76,
      duration: 1100,
    });
    await sleep(2100);

    // Card stock variation --------------------------------------------------
    await page.locator('button[aria-label="Card stock: COBALT STOCK"]').click();
    await page.waitForFunction(() =>
      document
        .querySelector('section[aria-labelledby="studio-sheet"] canvas')
        ?.getAttribute('aria-label')
        ?.includes('COBALT STOCK')
    );
    await page.getByText('Rendering', { exact: true }).waitFor({ state: 'hidden' });
    await page.mouse.move(1180, 780);
    await sleep(2200);

    await page.locator('button[aria-label="Card stock: DITHER STOCK"]').click();
    await page.waitForFunction(() =>
      document
        .querySelector('section[aria-labelledby="studio-sheet"] canvas')
        ?.getAttribute('aria-label')
        ?.includes('DITHER STOCK')
    );
    await page.getByText('Rendering', { exact: true }).waitFor({ state: 'hidden' });
    await page.mouse.move(1180, 780);
    await sleep(1800);

    await smoothScrollToSelector(page, 'section[aria-labelledby="studio-sheet"] canvas', {
      offset: 130,
      duration: 1100,
    });
    await sleep(1800);
    mark('card stock COBALT -> DITHER');

    // Reader ----------------------------------------------------------------
    await smoothScrollToY(page, 0, 1000);
    await sleep(450);
    await page.getByRole('link', { name: 'Scan a card' }).first().click();
    await page.waitForURL(/\/reader\/?$/, { timeout: 30_000 });
    await settle(page);
    await installCursor(page);
    await sleep(1500);

    await assertReaderHeading(page);
    mark('reader loads');

    await page
      .getByRole('button', { name: /SIGNAL LOST #01/ })
      .evaluate((element) => element.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    await sleep(1200);
    await clickDemoCard(page);

    await assertVerifiedSeal(page);
    await assertDecodedPage(page);
    mark('demo decode + verified seal + page content');

    await smoothScrollReader(page, 0, 750);
    await sleep(250);
    sealShownAt = Date.now();
    await sleep(2600);

    await page
      .locator('[aria-label="Micro-Zine page cover"]')
      .evaluate((element) => element.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    await sleep(1200);
    await sleep(3200);
  } finally {
    await context.close();
  }

  const video = page.video();
  assert(video, 'Playwright did not create a video handle');
  const webmPath = await video.path();
  assert(await exists(webmPath), `Video file missing: ${webmPath}`);

  const recordedDuration = (Date.now() - recordStartedAt) / 1000;
  // Playwright starts the screencast at first paint, so the hero card rise is
  // already in frame. Keep the full recording.
  const trimStart = 0;
  const posterRelative = (sealShownAt - recordStartedAt) / 1000;

  return {
    videoDir,
    webmPath,
    trimStart,
    recordedDuration,
    posterRelative,
    checks,
    consoleErrors,
  };
}

// ---------------------------------------------------------------------------
// Final assertions without recording
// ---------------------------------------------------------------------------

async function runFinalAssertions(browser) {
  const results = [];
  const consoleErrors = [];
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const page = await context.newPage();
  attachErrorCollectors(page, consoleErrors);

  const check = async (name, fn) => {
    try {
      const detail = await fn();
      results.push({ name, pass: true, detail });
    } catch (error) {
      results.push({ name, pass: false, detail: error.message });
    }
  };

  try {
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await settle(page);
    await check('Landing H1 is "the file is the artefact."', () => assertLandingHeading(page));
    await check('Landing renders five loaded demo card images', () => assertHeroImages(page));

    await page.goto(`${BASE_URL}/studio`, { waitUntil: 'networkidle' });
    await settle(page);
    await check('Studio loads ("Card studio.")', () => assertStudioHeading(page));

    const encodeButton = page.getByRole('button', { name: 'Encode card' });
    await check('Studio encode click produces ENCODED status', async () => {
      await encodeButton.click();
      return assertEncodedStatus(page);
    });
    await check('Studio encoded canvas has non-zero size', () => assertCanvasNonZero(page));

    await page.goto(`${BASE_URL}/reader`, { waitUntil: 'networkidle' });
    await settle(page);
    await check('Reader loads ("Reader")', () => assertReaderHeading(page));
    await check('Reader decodes SIGNAL LOST #01 to SIG OK · SELF-SIGNED', async () => {
      await clickDemoCard(page);
      return assertVerifiedSeal(page);
    });
    await check('Reader renders decoded page content', () => assertDecodedPage(page));
  } finally {
    await context.close();
  }

  const passed = results.filter((result) => result.pass).length;
  const failed = results.length - passed;
  return { results, passed, failed, consoleErrors };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const started = Date.now();
  const exactCommands = [];

  try {
    const response = await fetch(`${BASE_URL}/`);
    assert(response.ok, `Expected 200 from ${BASE_URL}/, got ${response.status}`);
  } catch (error) {
    throw new Error(
      `No usable server at ${BASE_URL}. Start one with: npx serve out -l 53399, then set DEMO_BASE_URL=http://localhost:53399. (${error.message})`
    );
  }

  await mkdir(DEMO_DIR, { recursive: true });

  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  let recording = null;
  let recordingError = null;
  let video = null;
  let poster = null;

  try {
    try {
      recording = await recordDemo(browser);
      exactCommands.push(`node scripts/demo-video.mjs`);
      exactCommands.push(
        `${shellQuote(FFPROBE)} -v error -show_entries format=duration,size,bit_rate:stream=codec_name,codec_type,width,height,r_frame_rate,pix_fmt -of json ${shellQuote(
          recording.webmPath
        )}`
      );

      const source = probe(recording.webmPath);
      const sourceDuration = Number(source.format.duration);
      const trimStart = Math.min(recording.trimStart, Math.max(0, sourceDuration - 30));
      const duration = Math.max(0.1, sourceDuration - trimStart);
      const fadeOutStart = Math.max(0, duration - 0.7);

      const ffmpegArgs = [
        '-y',
        '-ss',
        trimStart.toFixed(3),
        '-i',
        recording.webmPath,
        '-t',
        duration.toFixed(3),
        '-an',
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-vf',
        `fade=t=out:st=${fadeOutStart.toFixed(3)}:d=0.7`,
        '-movflags',
        '+faststart',
        '-metadata',
        'title=TILES — physical memory',
        MP4_PATH,
      ];
      execFileSync(FFMPEG, ffmpegArgs, { stdio: 'pipe' });
      exactCommands.push(`${shellQuote(FFMPEG)} ${ffmpegArgs.map(shellQuote).join(' ')}`);

      const posterTime = Math.max(
        0.4,
        Math.min(
          duration - 0.6,
          recording.posterRelative - trimStart + 1.15
        )
      );
      const posterArgs = [
        '-y',
        '-ss',
        posterTime.toFixed(3),
        '-i',
        MP4_PATH,
        '-frames:v',
        '1',
        '-q:v',
        '2',
        POSTER_PATH,
      ];
      execFileSync(FFMPEG, posterArgs, { stdio: 'pipe' });
      exactCommands.push(`${shellQuote(FFMPEG)} ${posterArgs.map(shellQuote).join(' ')}`);

      video = probe(MP4_PATH);
      poster = { path: POSTER_PATH, atSeconds: Number(posterTime.toFixed(3)) };
    } catch (error) {
      recordingError = error;
    }

    const final = await runFinalAssertions(browser);
    const elapsed = ((Date.now() - started) / 1000).toFixed(1);

    const summary = {
      baseUrl: BASE_URL,
      mp4: video ? MP4_PATH : null,
      poster: poster ? poster.path : null,
      posterAtSeconds: poster ? poster.atSeconds : null,
      videoProbe: video
        ? {
            durationSeconds: Number(video.format.duration),
            sizeBytes: Number(video.format.size),
            bitRate: Number(video.format.bit_rate),
            streams: video.streams,
          }
        : null,
      recording: recording
        ? {
            note: recordingError
              ? `recording extracted but conversion failed: ${recordingError.message}`
              : 'ok',
            recordedDurationSeconds: Number(recording.recordedDuration.toFixed(2)),
            trimStartSeconds: Number(recording.trimStart.toFixed(2)),
            stagedChecks: recording.checks,
            consoleErrors: recording.consoleErrors,
          }
        : { note: 'recording failed', error: recordingError?.message ?? 'unknown' },
      finalAssertions: {
        passed: final.passed,
        failed: final.failed,
        total: final.results.length,
        results: final.results,
        consoleErrors: final.consoleErrors,
      },
      exactCommands,
      elapsedSeconds: Number(elapsed),
    };

    if (recording) {
      await rm(recording.videoDir, { recursive: true, force: true });
    }

    console.log(JSON.stringify(summary, null, 2));

    if (final.failed > 0 || !video) process.exitCode = 1;
  } finally {
    await browser.close();
    if (recording) {
      await rm(recording.videoDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
