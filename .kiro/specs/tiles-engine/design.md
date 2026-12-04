# Design Document

## Overview

TILES is a statically-exported Next.js App Router PWA. Every byte of encode, decode, compress, sign, and verify logic runs client-side. The architecture has three layers:

1. **Codec Layer** — `src/lib/` — pure TypeScript modules with no browser globals.
2. **App Layer** — `src/app/` — Next.js route components consuming codec via React hooks.
3. **Infrastructure Layer** — Service Worker (Serwist), PWA manifest, Tailwind config, Vitest + fast-check test suite.

There is no server runtime. `next.config.ts` sets `output: 'export'`.

---

## Architecture

```
src/
├── lib/
│   ├── fiche-codec.ts          # Core encode/decode pipeline (pure, injectable)
│   ├── fiche-file.ts           # .fiche container: magic + version + length + payload
│   ├── base45.ts               # Base45 encode/decode
│   ├── crc16.ts                # CRC-16/CCITT-FALSE
│   ├── crypto-utils.ts         # Web Crypto wrappers (Ed25519 keygen, sign, verify, hash)
│   ├── keypair-store.ts        # localStorage JWK persistence
│   ├── pin-store.ts            # Issuer fingerprint pins (local only)
│   ├── sanitize.ts             # DOMPurify profiles for Markdown + SVG
│   ├── compression-ops.ts      # fflate Deflate/inflate wrappers
│   ├── decode-sheet.ts         # PNG → zxing → chunk decode path for the hero/dropzone
│   ├── chunk-collector.ts      # Pure any-order accumulator for camera/stream
│   ├── sheet-layout.ts         # 300 DPI sheet dimensions, themes, frame ranges
│   └── __tests__/
│       ├── fiche-codec.test.ts          # Unit tests (round-trip, chunks, errors, states)
│       ├── fiche-codec.property.test.ts # PBT: P1–P6
│       ├── fiche-file.test.ts           # Container round-trip + malformed input
│       ├── sanitize.test.ts             # Malicious Markdown/SVG/path fixtures
│       └── integration.test.ts          # End-to-end codec + renderer fixtures
├── app/
│   ├── layout.tsx              # Root layout: Tailwind, JetBrains Mono, SW registration
│   ├── page.tsx                # Landing: requiem, marquee, hero Virtual Reader
│   ├── studio/
│   │   └── page.tsx            # Publisher UI
│   └── reader/
│       └── page.tsx            # Reader HUD + Viewer
├── components/
│   ├── landing/
│   │   ├── Requiem.tsx         # 3-beat 1974 → 2026 → now story
│   │   ├── FicheMarquee.tsx    # Draggable demo sheets
│   │   ├── HeroReader.tsx      # Embedded Virtual Reader + telemetry
│   │   └── Telemetry.tsx       # INK→RAW, frames, trust, 0 NETWORK REQUESTS
│   ├── studio/
│   │   ├── ManifestForm.tsx    # Title/author/type/pages form
│   │   ├── CapacityMeter.tsx   # Real compressed size, chunks, sheets, stream threshold
│   │   ├── SheetCanvas.tsx     # HTML5 canvas sheet renderer + multi-sheet
│   │   ├── SheetControls.tsx   # A6/A4, theme, sheet navigation
│   │   └── KeypairPanel.tsx    # Keygen, display, export, fingerprint
│   └── reader/
│       ├── CameraHUD.tsx       # zxing-wasm live scan, 60dvh viewfinder, A1–C4 overlay
│       ├── DropZone.tsx        # PNG / .fiche virtual reader
│       ├── ChunkProgress.tsx   # TILES: 007/024 status bar
│       ├── TrustSeal.tsx       # PINNED / SELF-SIGNED / ANONYMOUS / TAMPERED
│       ├── Viewer.tsx          # Route to one of four render modes
│       └── viewers/
│           ├── MicroZine.tsx
│           ├── OfflineDossier.tsx
│           ├── FieldManual.tsx          # Chapter index + full-text search
│           ├── ArchiveViewer.tsx        # File tree + per-file export
│           └── SynthPlayer.tsx          # P2 MIDI/Web Audio
├── data/
│   ├── demo-fiches.ts          # 4 pre-encoded DemoFiche objects
│   └── demo-sheets.ts          # Generated sheet metadata (PNG paths, sizes)
├── sw.ts                       # Serwist service worker
└── styles/
    └── globals.css             # Tailwind directives + CSS custom properties
```

---

## Components and Interfaces

### `src/lib/fiche-codec.ts`

The codec is entirely pure. All I/O-touching operations are injected.

```typescript
// --- Types ---

export type FicheType = 'zine' | 'dossier' | 'manual' | 'archive';
export type PageFormat = 'md' | 'svg' | 'json' | 'text' | 'midi';
export type SheetSize = '3x4-A6' | '4x6-A4';
export type SheetTheme = 'amber' | 'cyanotype' | 'acid-lime' | 'thermal-white' | 'obsidian';
export type TrustState = 'pinned' | 'self-signed' | 'anonymous' | 'tampered' | 'incomplete';
export type TamperReason =
  | 'SIGNATURE'
  | 'ISSUER_MISMATCH'
  | 'FICHE_ID'
  | 'DECOMPRESS'
  | 'PARSE'
  | 'PAYLOAD_TOO_LARGE';

export interface ManifestPage {
  id: string;
  format: PageFormat;
  body: string;
}

export interface Manifest {
  v: 1;
  type: FicheType;
  meta: { title: string; author: string; created: string };
  pages: ManifestPage[];
}

export interface EncodeStats {
  rawBytes: number;        // UTF-8 JSON length
  compressedBytes: number; // fflate deflate length
  payloadBytes: number;    // issuer(32) + signature(64) + compressed
}

export interface EncodeResult {
  chunks: string[];         // Base45-encoded QR strings (header prepended)
  ficheId: number;          // uint16: first 2 bytes of SHA-256 of signed payload
  totalFrames: number;
  docHash: string;          // hex SHA-256 of signed payload
  issuerPublicKey: string;         // 64 hex chars (32 raw bytes), all-zero for anonymous
  issuerFingerprint: string | null;// first 16 hex chars; null for anonymous
  anonymous: boolean;
  stats: EncodeStats;
}

export type DecodeVerified = {
  status: 'verified';
  trust: 'self-signed' | 'pinned';
  manifest: Manifest;
  ficheId: number;
  docHash: string;
  issuerFingerprint: string;
};

export type DecodeAnonymous = {
  status: 'anonymous';
  manifest: Manifest;
  ficheId: number;
  docHash: string;
  issuerFingerprint: null;
};

export type DecodeTampered = {
  status: 'tampered';
  reason: TamperReason;
};

export type DecodeIncomplete = {
  status: 'incomplete';
  collected: number;
  total: number;
};

export type DecodeResult =
  | DecodeVerified
  | DecodeAnonymous
  | DecodeTampered
  | DecodeIncomplete;

// --- Injectable dependency interfaces ---

export interface CryptoOps {
  sign(data: Uint8Array, privateKey: CryptoKey): Promise<Uint8Array>;
  verify(data: Uint8Array, signature: Uint8Array, publicKey: CryptoKey): Promise<boolean>;
  hash(data: Uint8Array): Promise<Uint8Array>; // SHA-256, injected for testability
  importPublicKey(raw: Uint8Array): Promise<CryptoKey>; // 32-byte Ed25519 raw key
}

export interface CompressionOps {
  compress(data: Uint8Array): Uint8Array;
  decompress(data: Uint8Array): Uint8Array;
}

export interface EncodeOptions {
  chunkBodySize?: number;   // default 850
}

export interface DecodeOptions {
  expectedIssuerFingerprint?: string; // 16 hex chars; enables pinned trust
  maxPayloadBytes?: number;           // default 2 MB
  maxDecompressedBytes?: number;      // default 10 MB
}

// --- Primary API ---

export async function encode(
  manifest: Manifest,
  privateKey: CryptoKey | null,
  issuerPublicKey: Uint8Array | null,
  ops: CryptoOps & CompressionOps,
  options?: EncodeOptions
): Promise<EncodeResult>

export async function decode(
  chunks: string[],
  ops: CryptoOps & CompressionOps,
  options?: DecodeOptions
): Promise<DecodeResult>

// --- Exported utilities ---

export const MAX_TOTAL_FRAMES = 255;
export function validateManifest(m: unknown): Manifest  // throws typed errors
export async function issuerFingerprint(publicKey: Uint8Array, hash: CryptoOps['hash']): Promise<string>
```

**Encode sequence (detailed):**

```
manifest → JSON.stringify → TextEncoder → Uint8Array (utf8)
  → ops.compress(utf8) → compressed: Uint8Array
  → ops.sign(compressed, privateKey) → sig: Uint8Array[64]
  → issuer = privateKey === null ? zero32 : issuerPublicKey (explicit 32B arg)
  → signedPayload = concat(issuer, sig, compressed)
  → digest = await ops.hash(signedPayload)
  → ficheId = uint16BE(digest.slice(0, 2))
  → docHash = hex(digest)
  → issuerFingerprint = hex(await ops.hash(issuer)).slice(0, 16)
  → slice signedPayload into bodySlices[] of chunkBodySize bytes
  → for each slice[i]:
      header = buildHeader(ficheId, i, totalFrames, slice)
      rawChunk = concat(header, slice)
      chunks[i] = base45Encode(rawChunk)
  → return { chunks, ficheId, totalFrames, docHash, issuerPublicKey,
             issuerFingerprint, anonymous, stats }
```

**Decode sequence (detailed):**

```
for each chunkStr in chunks:
  raw = base45Decode(chunkStr)        // 6 header bytes + body
  if raw.length < 6: throw ChunkCorruptError
  validateCRC16(raw)                  // throw ChunkCorruptError on mismatch
  extract: ficheId, frameIndex, totalFrames, body
  if frameIndex >= totalFrames: throw ChunkCorruptError
  if totalFrames inconsistent with first chunk: throw ChunkMixedError
  if ficheId inconsistent with first chunk: throw ChunkMixedError
  if duplicate frameIndex: ignore (idempotent)

if collected < totalFrames:
  return { status: 'incomplete', collected, total: totalFrames }

sort by frameIndex
signedPayload = concat(...bodies)
if signedPayload.length < 96: return { status: 'tampered', reason: 'PARSE' }
issuer = signedPayload.slice(0, 32)
sig = signedPayload.slice(32, 96)
compressed = signedPayload.slice(96)

digest = await ops.hash(signedPayload)
if uint16BE(digest[0..1]) !== headerFicheId:
  return { status: 'tampered', reason: 'FICHE_ID' }

if issuer is all-zero:
  if sig is not all-zero: return { status: 'tampered', reason: 'SIGNATURE' }
  manifest = parse(ops.decompress(compressed))
  return { status: 'anonymous', manifest, ... }

ok = await ops.verify(compressed, sig, await ops.importPublicKey(issuer))
if !ok: return { status: 'tampered', reason: 'SIGNATURE' }

fingerprint = issuerFingerprint(issuer)
if options.expectedIssuerFingerprint && fingerprint !== expected:
  return { status: 'tampered', reason: 'ISSUER_MISMATCH' }

manifest = parse(ops.decompress(compressed))
return { status: 'verified', trust: expected ? 'pinned' : 'self-signed', manifest, ... }
```

All decompression/parse/size failures are mapped to `DecodeTampered` or typed errors. `decode` never returns partial manifest data.

---

### `src/lib/crc16.ts`

```typescript
// CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection
export function crc16(bytes: Uint8Array): number
```

Implemented as a lookup-table for performance. Exported and unit-tested against RFC 1662 test vectors.

---

### `src/lib/base45.ts`

```typescript
export function base45Encode(bytes: Uint8Array): string
export function base45Decode(str: string): Uint8Array
```

Base45 (RFC 9285) encodes 2 bytes → 3 chars (vs Base64's 3B → 4C), giving ~15% more data capacity in a QR code. Its alphabet (`0-9 A-Z space $ % * + - . / :`) is a subset of QR alphanumeric mode, so the encoder should select alphanumeric mode — verify the library actually does. Falls back to Base64url only if the QR library cannot accommodate Base45 output at the target version.

---

### `src/lib/crypto-utils.ts`

Browser-only module. Never imported by `fiche-codec.ts` directly — passed as injected `ops`.

```typescript
export async function generateKeypair(): Promise<CryptoKeyPair>
export async function signBytes(data: Uint8Array, privateKey: CryptoKey): Promise<Uint8Array>
export async function verifyBytes(data: Uint8Array, sig: Uint8Array, pubKey: CryptoKey): Promise<boolean>
export async function sha256(data: Uint8Array): Promise<Uint8Array>
export async function sha256Hex(data: Uint8Array): Promise<string>
export async function exportRawPublicKey(publicKey: CryptoKey): Promise<Uint8Array> // 32 bytes
export async function importRawPublicKey(raw: Uint8Array): Promise<CryptoKey>
export async function exportKeypairJWK(kp: CryptoKeyPair): Promise<{ privateJWK: string; publicJWK: string }>
export async function importKeypairJWK(priv: string, pub: string): Promise<CryptoKeyPair>
export async function issuerFingerprint(rawPublicKey: Uint8Array): Promise<string> // 16 hex chars
```

`sha256`, `signBytes`, and `verifyBytes` are wrapped in `CryptoOps` and passed to the codec. `issuerFingerprint` hashes the 32-byte raw key and truncates to 16 hex chars.

---

### `src/lib/keypair-store.ts`

```typescript
const PRIV_KEY = 'tiles_v1_private_jwk';
const PUB_KEY  = 'tiles_v1_public_jwk';

export async function loadOrGenerateKeypair(): Promise<CryptoKeyPair>
export async function persistKeypair(kp: CryptoKeyPair): Promise<void>
export async function getPublicKeyHex16(): Promise<string>
export async function exportPublicKeyText(): Promise<string>
```

The private key is stored as a JWK in `localStorage` for MVP portability. This is acceptable only because the app has no server and a strict CSP; it is not XSS-proof. If time permits, move to a non-extractable `CryptoKey` in IndexedDB and keep `localStorage` for the public key only. Document the trade-off in the README.

### `src/lib/pin-store.ts`

```typescript
export interface IssuerPin {
  fingerprint: string; // 16 hex chars
  label: string;
  pinnedAt: string;    // ISO-8601
}

export function listPins(): IssuerPin[]
export function pinIssuer(fingerprint: string, label: string): void
export function unpinIssuer(fingerprint: string): void
export function isPinned(fingerprint: string): boolean
```

Pins live in `localStorage` under `tiles_v1_issuer_pins`. A pin changes the trust label, not the cryptographic result. Pinning never triggers a network call.

---

### `src/lib/chunk-collector.ts`

```typescript
export interface CollectorProgress {
  collected: number;
  total: number | null;
  ficheId: number | null;
}

export class ChunkCollector {
  add(chunkStr: string): CollectorProgress; // CRC-validates, dedupes, rejects mixed ficheId/totalFrames
  isComplete(): boolean;
  toArray(): string[];                       // sorted by FrameIndex
  reset(): void;
}
```

The collector is pure and testable. Camera, stream, and multi-sheet scanning all feed it; `decode()` is called only when `isComplete()` is true. It never decompresses or verifies; that remains the codec's job.

---

### `SheetCanvas.tsx` — Card Layout

```
┌──────────────────────────────────────────┐  edge-to-edge colored stock
│ SIGNAL LOST #01                    [T]   │  title + T stamp, printed directly
│ ZINE / 001 FRAME / 0x2AC8                │
│                                          │
│        ┌──────────────────────┐          │  one large QR by default
│        │                      │          │  black modules on stock
│        │                      │          │  (bright plate on dither)
│        └──────────────────────┘          │
│                                          │
└──────────────────────────────────────────┘
```

Sheet sizes:
- **A6**: canvas 1240×1748 px @ 300 DPI (105×148 mm), one QR per card. A larger document becomes a multi-card issue (`CARD n/N`).
- **A4**: canvas 2480×3508 px @ 300 DPI (210×297 mm), up to 24 frames on one dense contact sheet.

Card rules:
- Stock fills the whole card. There is one inset and no outer paper frame, no sticker, and no footer band.
- Title and a single metadata line print directly on the stock at the top-left. Essential copy: title, type, frame range, card/sheet number, FicheID. One-letter `T` stamp at the top-right.
- No description, issuer fingerprint, doc hash, created date, or duplicated specification strip on the card.
- `getSheetPlan(sheetSize, totalFrames)` is the single pagination source. A6 returns one page per frame; A4 groups frames into compact pages of up to 24.
- Variable stock themes:
  - **SUN** `#F4D35E`
  - **COBALT** `#A9B8FF`
  - **ACID** `#C6FF00`
  - **PAPER** `#E7E4D8`
  - **DITHER** black checker with a `#F4D35E` QR plate
- QR modules are black on the stock for light themes. Dither uses a bright plate behind the QR so the frames stay readable on black. The quiet zone is four modules on every side, protected by an opaque plate.
- A6 is always 1×1. A4 uses a compact portrait grid from 1×1 up to 4×6 for the page's frame count. Empty cells are a faint registration cross, not a labeled box.
- A faint oversized `T` watermark sits behind the grid on light stocks.
- At 300 DPI, target **≥ 4 px per module** (≥ 420 px per tile) or print at 600 DPI. Validate with a real phone before freezing the tile count.
- Export PNG as one file per card, bundled as a ZIP for multi-card issues; export PDF with one card per page via jsPDF. A6 and A4 share the same issue, signature, and frame sequence.

---

### `CameraHUD.tsx` — Layout Contract

```
┌────────────────────────────────┐  height: 100dvh
│                                │
│   <video> live feed            │  60dvh — edge-to-edge, object-fit: cover
│   [green rect overlays]        │
│                                │
├────────────────────────────────┤
│  TILES: 007 / 024              │  status bar — font-mono, #1A1A1E bg, #39FF14 text
│                                │
│  [◼ CANCEL]    [► SCAN DEMO]   │  48×48px min touch targets
│                                │  40dvh control zone
│  FICHE-ID : 0xA3F2             │
│  CRC16    : PASS               │
└────────────────────────────────┘
```

`zxing-wasm` is called via `requestAnimationFrame` loop. Detected tile regions are drawn as phosphor-green rectangles on a transparent canvas overlay positioned over the `<video>`.

Additional HUD rules:
- Overlay a faint A1–C4 / A1–D6 coordinate grid that matches the selected sheet size. Locked cells stay phosphor green; uncollected cells stay dim amber.
- On each first-time frame lock, play a short Web Audio mechanical click (muted by default; persistent mute control).
- Accept frames in any order; duplicate locks are ignored. Show `TILES: 007 / 024` at all times.
- On `totalFrames` reached, transition to `decoding` and then the Viewer. Never show the tamper screen for an incomplete scan.
- Camera denial reveals the DropZone plus `[ERR] CAMERA ACCESS DENIED`. The DropZone also accepts `.fiche` files.
- `zxing-wasm` should be configured for multi-barcode detection per frame; throttle full-resolution decoding if the frame rate drops below ~20 FPS.
- Bundle zxing-wasm's `.wasm` with the app and point its loader at the local asset. A CDN fallback silently breaks the offline promise; fail visibly if the local WASM is missing.
- For dropped PNGs, disable `tryDownscale` and allow up to 64 symbols. A4 sheets are large; downscaling can erase the small QR modules (an early test recovered 16/20 A4 tiles when downscaled). If detection is still incomplete, split the image into quadrants and merge results.
- The viewfinder is `60dvh`; the control zone is `40dvh`; the root is `100dvh` with no vertical scroll at 375/390/412 px.

---

### Demo Fiches — `src/data/demo-fiches.ts`

```typescript
export interface DemoFiche {
  id: string;
  label: string;
  type: FicheType;
  chunks: string[];
  issuerPublicKey: string;    // 64 hex chars, embedded in the payload
  issuerFingerprint: string;  // first 16 hex chars
  tampered: boolean;
  sheetPng: string;           // e.g. '/demo/indie-zine-a6.png'
  sheetPdf: string;           // e.g. '/demo/indie-zine-a6.pdf'
}

export const DEMO_FICHES: DemoFiche[] = [
  { id: 'indie-zine',        label: 'Indie Zine',               type: 'zine',    tampered: false, ... },
  { id: 'medical-dossier',   label: 'Signed Medical Dossier',    type: 'dossier', tampered: false, ... },
  { id: 'field-manual',      label: 'Field Manual',             type: 'manual',  tampered: false, ... },
  { id: 'tampered-dossier',  label: 'Tampered Medical Dossier', type: 'dossier', tampered: true,  ... },
  { id: 'year-archive',      label: '100-Year Archive',         type: 'archive', tampered: false, ... },
];
```

Demo fiches are generated by `scripts/generate-demo-fiches.ts`, which:
1. Builds each manifest from typed fixtures.
2. Encodes with the real `fflate` + Web Crypto Ed25519 ops and a seeded demo keypair (the seed is a development constant, never a production secret).
3. Renders A6 and/or A4 PNG sheets via the same SheetCanvas code path (node-canvas or a headless canvas shim).
4. Writes `src/data/demo-fiches.ts` and `src/data/demo-sheets.ts`, plus `public/demo/*.png` and `public/demo/*.pdf`.
5. Creates the tampered dossier by flipping one byte in the **compressed body** of the signed payload and re-chunking; the issuer key and signature stay unchanged, so verification fails cleanly.
6. Verifies each generated PNG decodes with zxing-wasm before writing it.

The script runs in `prebuild` and is idempotent. If the script cannot render PNGs in Node, it writes the chunks and a browser-side `/studio` export step is used instead; the committed PNGs are still required for the landing marquee and judge demo.

---

## Data Models

### Signed Payload (v2, before chunking)

```
Offset  Size  Field
0       32    issuerPubKey — raw Ed25519 public key, or 32 zero bytes for anonymous
32      64    signature — Ed25519 over compressedBytes, or 64 zero bytes for anonymous
96      N     compressedBytes — fflate deflate of UTF-8 manifest JSON
```

`FicheID` and `docHash` are SHA-256 of the **entire** signed payload (issuer + signature + compressed), not just the compressed bytes.

### Chunk Wire Format (binary, before Base45)

```
Offset  Size  Field
0       2     FicheID (uint16 BE) — first 2 bytes of SHA-256 of full signed payload
2       1     FrameIndex (uint8) — 0-based
3       1     TotalFrames (uint8)
4       2     CRC16 (uint16 BE) — CRC-16/CCITT-FALSE over bytes[0..3] + body bytes
6       N     Body slice of signedPayload
```

### `.fiche` Container (optional file format)

```
Offset  Size  Field
0       6     ASCII magic "FICHE1"
6       1     formatVersion (uint8, currently 1)
7       4     payloadLength (uint32 BE)
11      N     signedPayload — exactly the bytes that would be chunked
```

The container is not signed separately; the embedded payload already carries the issuer key and signature. Reject bad magic, version, length, or truncation with `FicheFileError`.

### localStorage Keys

```
tiles_v1_private_jwk    — JWK string of Ed25519 private key (MVP; see security note)
tiles_v1_public_jwk     — JWK string of Ed25519 public key
tiles_v1_issuer_pins    — JSON array of { fingerprint, label, pinnedAt }
```

Pins and keys never leave the device. No key material is placed in a URL, a fiche payload, or a log line.

---

## Error Catalogue

| Class | Code | Thrown when |
|---|---|---|
| `ManifestVersionError` | `MANIFEST_VERSION` | `v !== 1` |
| `ManifestTypeError` | `MANIFEST_TYPE` | unknown Fiche type |
| `PageFormatError` | `PAGE_FORMAT` | unknown page format |
| `ManifestEmptyPagesError` | `MANIFEST_EMPTY_PAGES` | `pages.length === 0` |
| `ManifestShapeError` | `MANIFEST_SHAPE` | missing/empty `meta`, bad ISO date, duplicate/empty page id, non-string body |
| `PayloadTooLargeError` | `PAYLOAD_TOO_LARGE` | payload, decompressed bytes, page count, or body exceeds a limit |
| `ChunkCorruptError` | `CHUNK_CORRUPT` | CRC16 mismatch, short header, `FrameIndex >= TotalFrames` |
| `ChunkLimitExceededError` | `CHUNK_LIMIT` | `totalFrames > 255` |
| `ChunkMixedError` | `CHUNK_MIXED` | inconsistent FicheID or TotalFrames across chunks |
| `DecompressError` | `DECOMPRESS` | fflate inflate throws |
| `ManifestParseError` | `MANIFEST_PARSE` | decompressed bytes are not valid manifest JSON |
| `FicheFileError` | `FICHE_FILE` | bad `.fiche` magic, version, length, or truncation |
| `IssuerKeyError` | `ISSUER_KEY` | issuer key is not 32 bytes or cannot be imported |
| `SignatureError` | `SIGNATURE` | `sign()` returns anything other than 64 bytes, or the hash is too short |

All extend `Error` with a `code: string` property matching the table above.

---

## PBT Arbitraries

```typescript
// fast-check arbitraries used across P1, P2, P3

const arbFicheType = fc.constantFrom('zine', 'dossier', 'manual', 'archive');
const arbPageFormat = fc.constantFrom('md', 'svg', 'json', 'text', 'midi');

const arbPage = fc.record({
  id: fc.string({ minLength: 1, maxLength: 10 }),
  format: arbPageFormat,
  body: fc.string({ maxLength: 2000 }),
});

const arbManifest = fc.record({
  v: fc.constant(1 as const),
  type: arbFicheType,
  meta: fc.record({
    title:   fc.string({ minLength: 1, maxLength: 80 }),
    author:  fc.string({ minLength: 1, maxLength: 60 }),
    created: fc.date().map(d => d.toISOString()),
  }),
  pages: fc.array(arbPage, { minLength: 1, maxLength: 8 }),
});
```

Inject deterministic test doubles:

```typescript
const testSign   = async (data: Uint8Array, _key: CryptoKey) => hmacSha256(data, TEST_SECRET);
const testVerify = async (data: Uint8Array, sig: Uint8Array, _key: CryptoKey) =>
  timingSafeEqual(hmacSha256(data, TEST_SECRET), sig);
const testCompress   = (data: Uint8Array) => data;  // identity — tests codec, not fflate
const testDecompress = (data: Uint8Array) => data;
const testHash       = async (data: Uint8Array) => sha256Node(data);
const testImportPublicKey = async (raw: Uint8Array) => ({ raw } as unknown as CryptoKey);
```

### PBT Properties

| ID | Property | Runs |
|---|---|---|
| P1 | `decode(encode(m))` returns `m` and `status: 'verified'` | 100 |
| P2 | any permutation of chunks decodes identically | 100 examples; all perms ≤ 8 chunks, 50 shuffles > 8 |
| P3 | any single-byte flip in issuer/signature/compressed payload yields `tampered` | 200 |
| P4 | duplicates are idempotent: `decode(C ∪ dup(C)) === decode(C)` | 100 |
| P5 | any proper subset yields `incomplete`, never `tampered` or manifest data | 100 |
| P6 | any flip in the 32-byte issuer key yields `tampered`, never `verified` | 200 |

Kiro's spec-correctness PBT integration derives properties from the EARS requirements. Requirements 2, 3, 4, 14, 19, and 22 are the canonical sources for P1–P6. A codec change is not complete until all six pass.

---

## Infrastructure

### Tailwind Config (`tailwind.config.ts`)

```typescript
theme: {
  extend: {
    colors: {
      // Light industrial catalogue
      paper:    '#ECECEA',
      surface:  '#F5F5F2',
      ink:      '#111111',
      muted:    '#666660',
      rule:     '#D2D2CC',
      accent:   '#B83A12',
      // Hardware / print only
      void:     '#0A0A0C',
      phosphor: '#39FF14',
      amber:    '#FFB000',
      crimson:  '#FF2A2A',
      dim:      '#1A1A1E',
    },
    fontFamily: {
      sans:  ['"Helvetica Neue"', 'Helvetica', 'Arial', 'sans-serif'],
      mono:  ['"JetBrains Mono"', 'monospace'],
      serif: ['Georgia', '"Times New Roman"', 'serif'],
    },
  },
}
```

### Next.js Config (`next.config.ts`)

```typescript
import withSerwistInit from '@serwist/next';

const withSerwist = withSerwistInit({
  swSrc: 'src/sw.ts',
  swDest: 'public/sw.js',
  disable: process.env.NODE_ENV === 'development',
});

const config: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
};

export default withSerwist(config);
```

### Service Worker — Serwist

Pre-cache manifest includes:
- All Next.js JS/CSS bundles (Serwist auto-generates)
- `/zxing-wasm/*.wasm` — explicit entry
- `/fonts/JetBrainsMono-*.woff2` — explicit entries
- `/manifest.webmanifest`, `/icons/*.png`
- `/demo/*.png`, `/demo/*.pdf`, `/demo/*.fiche`
- The landing page, `/studio`, `/reader`, and the offline fallback route

The SW must be verified with DevTools → Network → Offline and on a real phone in Airplane Mode. A cached shell is not enough; the demo sheets and WASM must be present in the cache before the first offline scan.

### CSP for the static export

Because the app is statically exported, set the CSP in the hosting layer (`_headers` for Netlify/Cloudflare Pages, `vercel.json` for Vercel) **and** add a `<meta http-equiv="Content-Security-Policy">` fallback:

```
default-src 'self';
script-src 'self' 'wasm-unsafe-eval';
connect-src 'self'; /* same-origin WASM/assets; no external origins */
img-src 'self' data: blob:;
style-src 'self' 'unsafe-inline';
font-src 'self';
worker-src 'self' blob:;
object-src 'none';
base-uri 'self';
frame-ancestors 'none';
```

`wasm-unsafe-eval` is required by zxing-wasm. `connect-src 'self'` allows only same-origin WASM/assets (which the Service Worker serves from cache); all external origins remain blocked. Verify camera, WASM, and Blob downloads still work under this policy.

### Vitest Config (`vitest.config.ts`)

```typescript
{
  test: {
    environment: 'node',  // codec tests run in Node — no DOM needed
    include: ['src/lib/__tests__/**/*.test.ts'],
  }
}
```

---

## Trust and Verification Model

The issuer key is embedded in the signed payload, so a reader can verify without a second channel. This is self-contained integrity, not identity.

```
payload = [issuerPubKey(32B) | signature(64B) | compressedBytes]
signature = Ed25519.sign(privateKey, compressedBytes)
fingerprint = hex(SHA-256(issuerPubKey))[0..16]
```

| Situation | Result | UI |
|---|---|---|
| Signature valid, fingerprint pinned | `status: 'verified', trust: 'pinned'` | `SIG OK · PINNED` (phosphor) |
| Signature valid, not pinned | `status: 'verified', trust: 'self-signed'` | `SIG OK · SELF-SIGNED` (amber) |
| All-zero issuer/signature | `status: 'anonymous'` | `UNVERIFIED — NO PUBKEY` (amber) |
| Signature/CRC/hash mismatch | `status: 'tampered'` | `INTEGRITY FAILURE — SIGNATURE MISMATCH` (crimson) |
| Fewer than TotalFrames | `status: 'incomplete'` | `TILES: n / N` (no error) |

Threat model:
- **Bit rot / print damage** → CRC16 + Ed25519.
- **Single-byte tamper** → Ed25519; P3 and P6.
- **Re-signed by another key** → fingerprint changes; the reader shows `SELF-SIGNED` with the new fingerprint, not a false `PINNED`.
- **Malicious content in a valid fiche** → sanitization + CSP; the signature says "this is what the issuer signed", not "this is safe".
- **Malicious QR causing memory exhaustion** → size limits before allocation.
- **XSS stealing the private key** → CSP, no raw HTML, and (P1) non-extractable keys in IndexedDB.

## Decode State Machine

```
idle
  → scanning        (camera or dropzone)
  → collecting      (chunks < total; show progress)
  → decoding        (all chunks; base45 → crc → payload → verify)
  → viewing         (verified | anonymous)
  → error           (tampered | typed exception)
```

`incomplete` is a collecting state, not an error. The UI maps `decode()` results as follows:

```
incomplete → progress bar, keep scanning
verified   → TrustSeal + renderer
anonymous  → unverified badge + renderer
tampered   → crimson failure screen; no page component mounted
exception  → [ERR] message with code; no binary dump
```

## Sheet Pagination and Optical Stream

`totalFrames` is independent of sheet layout. The same chunk set can be printed as one A6 card per frame, one A4 contact sheet, or several A4 sheets.

```
framesPerSheet = 1 (A6) | 24 (A4)
plan = getSheetPlan(sheetSize, totalFrames)
page i contains frames [plan[i].start, plan[i].end)
```

- A6 is one QR per card, issue card 1/N. A4 is a dense contact sheet of up to 24 frames.
- The canvas draws one page at a time; the PDF exporter iterates the whole plan.
- The scanner ignores sheet boundaries and collects by `FrameIndex`.
- PNG export writes one file per card and bundles multi-card issues as a ZIP. PDF export writes one card per page.
- Stream mode is still not implemented. It will reuse the same chunk strings: frame `i` displays `chunks[i % totalFrames]` at 5–10 FPS. The receiver uses the same collector; no separate wire format.

**Hard capacity ceiling:** 255 frames × 850 B = **212 KB signed payload**. At 70–85% text compression that is roughly 700 KB–1.4 MB of raw Markdown/JSON, but a 1 MB raw payload is only possible for highly compressible text. A payload that needs more than 255 frames must be split into multiple fiches or use a larger chunk body size with an explicit spec change. Never truncate.

## Landing Page Data Flow

```
demo sheet PNG ──zxing-wasm image decode──▶ chunks
      │                                        │
      └── metadata (title/type/theme)          ▼
                                        decode(chunks)
                                               │
                          ┌────────────────────┼────────────────────┐
                          ▼                    ▼                    ▼
                     telemetry            TrustSeal            renderer
              INK→RAW / frames / 0 net   PINNED/SELF/ANON     zine/dossier/...
```

The hero dropzone and `/reader` share the same `decodeSheetImage(file)` helper and the same state machine. Demo cards carry the expected `sheetPng` path; dragging a card is a visual affordance for the same file input.

## Renderer Data Flow

- **Zine:** pages rendered in order; `md` sanitized; inline `svg` sanitized; lens is a CSS transform with a pan/zoom gesture layer. Optional synth reads a `midi`/JSON score, never remote audio.
- **Dossier:** `text`/`json` pages mapped to labeled credential fields; TrustSeal is driven only by `DecodeResult.trust`, not page content.
- **Manual:** build a client-side index `{ pageId, text }` once; search is a simple case-insensitive substring/rank pass. No server, no worker required for demo sizes.
- **Archive:** page `id` doubles as a virtual path. Build a tree from `/`-separated ids; preview via the same sanitized renderers; download via `Blob` + `URL.createObjectURL`.
- All renderers receive `manifest`, `trust`, and `issuerFingerprint` as props; they never re-verify or fetch.

## Security Boundaries

| Boundary | Control |
|---|---|
| QR → chunk | Base45 decode, 6-byte header, CRC16, size cap |
| Chunk set → payload | FicheID/TotalFrames consistency, dedupe, size cap |
| Payload → manifest | Ed25519 verify, decompression cap, JSON parse |
| Manifest → DOM | DOMPurify Markdown/SVG, no raw HTML, CSP |
| Manifest → file download | safe slug, no path traversal, Blob only |
| Key storage | local only, never serialized into a fiche, CSP, no logs |

## Kiro Development Workflow

This project uses Kiro as an engineering tool, not just an editor:

- **Spec:** `.kiro/specs/tiles-engine/` is the source of truth; requirements are EARS-style and tasks reference them.
- **Steering:** four always-on files (`product.md`, `tiles-architecture.md`, `tiles-standards.md`, `tiles-scope.md`) plus a manual submission runbook.
- **Hooks:** `.kiro/hooks/verify-codec.json` runs `vitest` + `tsc` on agent saves of codec/crypto files and after each spec task.
- **PBT:** P1–P6 in `src/lib/__tests__/fiche-codec.property.test.ts`; the Kiro correctness workflow can derive additional properties from Requirements 2–4, 14, and 19.
- **Agents:** `.kiro/agents/codec-verifier.md` and `.kiro/agents/submission-reviewer.md`.

When Kiro generates code, it should read the spec and steering first, implement one task, run the verification command, and update the checkbox. Do not batch unrelated tasks into one spec execution.

## Dependency List

| Package | Purpose | Version constraint |
|---|---|---|
| `next` | App Router, static export | `^15` |
| `typescript` | Type safety | `^5` |
| `tailwindcss` | Styling | `^4` |
| `fflate` | Deflate compression | `^0.8` |
| `qrcode` | QR code generation | `^1.5` |
| `jspdf` | PDF export | `^2.5` |
| `zxing-wasm` | QR decoding (WASM) | `^1.3` |
| `serwist` + `@serwist/next` | Service Worker / PWA | `^9` |
| `marked` | Offline Markdown rendering | `^18` |
| `dompurify` | Sanitize Markdown HTML and SVG | `^3.5` |
| `fast-check` | Property-based testing | `^3.22` |
| `vitest` | Test runner | `^2` |
| `@napi-rs/canvas` | Build-time demo sheet PNG composition | `^1.2` (dev) |
| `tsx` | Run the demo/icon generators | `^4` (dev) |
| `jsdom` | DOMPurify sanitization tests | `^31` (dev) |

If `marked`/`dompurify` cannot be bundled without a network fetch, replace them with a small in-repo sanitizer. Do not load either from a CDN at runtime.
