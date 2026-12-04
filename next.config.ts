import type { NextConfig } from 'next';
import withSerwistInit from '@serwist/next';

// Force a fresh precache revision on every build, including generated demo art.
const PRECACHE_REVISION = Date.now().toString(36);

const withSerwist = withSerwistInit({
  swSrc: 'src/sw.ts',
  swDest: 'public/sw.js',
  swUrl: '/sw.js',
  register: true,
  cacheOnNavigation: true,
  disable: process.env.NODE_ENV === 'development',
  maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
  additionalPrecacheEntries: [
    { url: '/zxing/zxing_reader.wasm', revision: PRECACHE_REVISION },
    { url: '/manifest.webmanifest', revision: PRECACHE_REVISION },
    { url: '/icons/icon-192.png', revision: PRECACHE_REVISION },
    { url: '/icons/icon-512.png', revision: PRECACHE_REVISION },
    { url: '/', revision: PRECACHE_REVISION },
    { url: '/index.txt', revision: PRECACHE_REVISION },
    { url: '/reader', revision: PRECACHE_REVISION },
    { url: '/reader.txt', revision: PRECACHE_REVISION },
    { url: '/studio', revision: PRECACHE_REVISION },
    { url: '/studio.txt', revision: PRECACHE_REVISION },
    { url: '/offline', revision: PRECACHE_REVISION },
    { url: '/offline.txt', revision: PRECACHE_REVISION },
    { url: '/demo/indie-zine-a6.png', revision: PRECACHE_REVISION },
    { url: '/demo/medical-dossier-a6.png', revision: PRECACHE_REVISION },
    { url: '/demo/field-manual-a6.png', revision: PRECACHE_REVISION },
    { url: '/demo/tampered-dossier-a6.png', revision: PRECACHE_REVISION },
    { url: '/demo/year-archive-a6.png', revision: PRECACHE_REVISION },
  ],
});

const nextConfig: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
  turbopack: { root: process.cwd() },
  outputFileTracingRoot: process.cwd(),
};

export default withSerwist(nextConfig);
