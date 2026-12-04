// Static file server for the `out/` export. Used by `npm start` on hosts
// (e.g. Render web services) that need a listening process. No dependencies.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const ROOT = resolve(process.cwd(), 'out');
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.fiche': 'application/octet-stream',
};

const cspFor = (scriptHashes = '') =>
  `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'${scriptHashes}; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`;

const SECURITY_HEADERS = {
  'Content-Security-Policy': cspFor(),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self)',
};

// Next's static export boots React with inline <script> tags. Allow exactly
// those scripts by hash, per HTML file, instead of 'unsafe-inline'.
const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
const htmlCsp = new Map();
async function indexHtml(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) await indexHtml(p);
    else if (entry.name.endsWith('.html')) {
      const html = await readFile(p, 'utf8');
      const hashes = new Set();
      for (const m of html.matchAll(INLINE_SCRIPT)) {
        if (m[1]) hashes.add(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
      }
      htmlCsp.set(p, cspFor(hashes.size ? ' ' + [...hashes].join(' ') : ''));
    }
  }
}
await indexHtml(ROOT);

async function isFile(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

// Map a URL path to a file inside ROOT, following Next's static export layout.
async function resolveFile(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const base = normalize(join(ROOT, decoded));
  if (base !== ROOT && !base.startsWith(ROOT + sep)) return null;

  const candidates = decoded.endsWith('/')
    ? [join(base, 'index.html')]
    : [base, `${base}.html`, join(base, 'index.html')];
  for (const c of candidates) if (await isFile(c)) return c;
  return null;
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const urlPath = new URL(req.url ?? '/', 'http://localhost').pathname;
  let file = await resolveFile(urlPath);
  let status = 200;
  if (!file) {
    status = 404;
    file = (await isFile(join(ROOT, '404.html'))) ? join(ROOT, '404.html') : null;
  }
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS }).end('Not found');
    return;
  }

  const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
  const immutable = urlPath.startsWith('/_next/static/');
  const noCache = urlPath === '/sw.js' || type.startsWith('text/html');
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': immutable
      ? 'public, max-age=31536000, immutable'
      : noCache
        ? 'no-cache'
        : 'public, max-age=3600',
    ...SECURITY_HEADERS,
    ...(htmlCsp.has(file) ? { 'Content-Security-Policy': htmlCsp.get(file) } : {}),
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`TILES static export serving ${ROOT} on http://${HOST}:${PORT}`);
});
