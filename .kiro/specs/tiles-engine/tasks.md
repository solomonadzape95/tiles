# Implementation Plan: tiles-engine

## Overview

Implementation of the TILES engine — a zero-server PWA that encodes multi-page documents into printable QR cards or A4 contact sheets, with a full encode/decode/verify pipeline, Studio publisher, mobile Reader HUD, and offline Service Worker.

> **Current state:** the multi-card milestone supersedes the original 3×4/4×6 task details below. Pagination now lives in `getSheetPlan`: A6 is one QR per card, A4 is up to 24 frames per contact sheet. References to `gridDims`, `sheetCount`, `getSheetDims`, and `computeGridDims` in this historical task list are obsolete.

## Tasks

---

- [x] 1. Project scaffold and configuration
  - Initialise Next.js 15 App Router project with TypeScript, Tailwind CSS 4, and `output: 'export'` in `next.config.ts`
  - Configure `tailwind.config.ts` with the five colour tokens (`void`, `phosphor`, `amber`, `crimson`, `dim`) and `JetBrains Mono` / system-serif font families
  - Add CSS custom properties for all five tokens in `globals.css`
  - Install all production dependencies: `fflate`, `qrcode`, `jspdf`, `zxing-wasm`, `serwist`
  - Install all dev dependencies: `vitest`, `fast-check`, `@vitest/coverage-v8`
  - Configure `vitest.config.ts` for `environment: 'node'`, include pattern `src/lib/__tests__/**/*.test.ts`, coverage thresholds: lines/functions/statements 90%, branches 85%
  - Add `scripts/generate-demo-fiches.ts` as a build-time script entry in `package.json`
  - **Verification:** `npx tsc --noEmit` passes; `npx vitest run` exits 0 with no tests (empty suite)
  - _Requirements: 1, 12_

- [x] 2. CRC16 and Base45 utility modules
  - Implement `src/lib/crc16.ts`: CRC-16/CCITT-FALSE with a 256-entry lookup table; export `crc16(bytes: Uint8Array): number`
  - Verify against RFC 1662 test vector: `crc16(new TextEncoder().encode("123456789"))` === `0x29B1`
  - Implement `src/lib/base45.ts`: RFC 9285 Base45 encode/decode; export `base45Encode(bytes: Uint8Array): string` and `base45Decode(str: string): Uint8Array`
  - Verify round-trip: `base45Decode(base45Encode(bytes))` deep-equals `bytes` for 0, 1, 2, 3, 100-byte inputs
  - Write `src/lib/__tests__/crc16.test.ts` and `src/lib/__tests__/base45.test.ts` with ≥10 test vectors each
  - **Verification:** `npx vitest run src/lib/__tests__/crc16.test.ts src/lib/__tests__/base45.test.ts` — all pass
  - _Requirements: 2, 13_

- [x] 3. Core codec module (`src/lib/fiche-codec.ts`) — prototype
  - **Note:** this prototype uses `[signature | compressed]` and a separate public key. Task 14 migrates it to the self-contained v2 payload before any UI work. Do not build new features on the prototype API.
  - Export all error classes: `ChunkCorruptError`, `ChunkLimitExceededError`, `ChunkMixedError`, `ManifestVersionError`, `ManifestTypeError`, `PageFormatError`, `ManifestEmptyPagesError` — each extending `Error` with `code: string`
  - Export `validateManifest(m: unknown): Manifest` — throws typed errors for all invalid inputs
  - Implement `encode(manifest, privateKey, ops, options?)` per the encoding sequence in the design doc
    - Serialise manifest → UTF-8 → compress → sign → build signed payload
    - Compute `ficheId` (uint16 BE, first 2 bytes of SHA-256 of signed payload)
    - Compute `docHash` (hex SHA-256 of signed payload)
    - Slice into body chunks of `options.chunkBodySize ?? 850` bytes
    - Build 6-byte header per chunk: `[ficheId_hi, ficheId_lo, frameIndex, totalFrames, crc16_hi, crc16_lo]`
    - Base45-encode each `concat(header, body)` chunk
    - Return `EncodeResult` with `chunks`, `ficheId`, `totalFrames`, `docHash`, `gridDims`
    - Throw `ChunkLimitExceededError` if `totalFrames > 255`
  - Implement `decode(chunks, publicKey, ops)` per the decoding sequence in the design doc
    - Base45-decode each chunk string
    - Parse and CRC16-validate the 6-byte header; throw `ChunkCorruptError` on mismatch
    - Throw `ChunkMixedError` if `ficheId` values differ across chunks
    - Deduplicate by `frameIndex`; sort; concatenate bodies
    - If `publicKey === null`: decompress and return `DecodeAnonymous` result
    - Otherwise: verify signature; on success return `DecodeSuccess`; on failure return `DecodeTampered`
  - Implement `computeGridDims(n: number): { cols: number; rows: number }` — prefers 3×4 then 4×6
  - **Verification:** `npx tsc --noEmit` passes with zero type errors in `src/lib/`
  - _Requirements: 1, 2, 3, 4, 13_

- [x] 4. Unit test suite (`src/lib/__tests__/fiche-codec.test.ts`) — prototype
  - **Note:** keep these tests green during the Task 14 migration; extend them for the v2 payload and decode states.
  - Write tests using injected deterministic test doubles (identity compress/decompress, HMAC-based sign/verify)
  - Test `validateManifest`: valid input accepted; each of the 7 error classes thrown for the correct invalid input
  - Test `encode` → `decode` round-trip for all four Fiche types and all four page formats
  - Test out-of-order chunk supply: provide chunks in reversed order, assert decoded manifest equals original
  - Test `ChunkCorruptError`: mutate one byte in a chunk's body, assert decode throws
  - Test `ChunkMixedError`: supply chunks with differing `ficheId` values, assert decode throws
  - Test `ChunkLimitExceededError`: set `chunkBodySize: 1` on a large manifest to force >255 chunks
  - Test anonymous decode (`publicKey: null`): assert `anonymous: true` and manifest is returned
  - Test tamper detection: flip one byte in the signed payload, re-chunk, assert `decoded.verified === false`
  - Test `computeGridDims`: assert 3×4 for 1–12 chunks; 4×6 for 13–24; next rectangle for >24
  - **Verification:** `npx vitest run src/lib/__tests__/fiche-codec.test.ts` — all pass, ≥95% branch coverage
  - _Requirements: 1, 4, 13_

- [x] 5. Property-based test suite (`src/lib/__tests__/fiche-codec.property.test.ts`) — P1–P3
  - **Note:** Task 14 adds P4 (duplicate idempotence), P5 (incomplete safety), and P6 (issuer-key tamper).
  - Define `arbManifest` using `fast-check` as specified in the design doc
  - Implement **P1 — Round-Trip Invariance**: `fc.assert(fc.asyncProperty(arbManifest, async m => { const r = await encode(m, ...); const d = await decode(r.chunks, ...); return d.verified && deepEqual(d.manifest, m); }), { numRuns: 100 })`
  - Implement **P2 — Order Independence**: generate manifest, encode, then apply `fc.shuffleArbitrary` on `chunks`; assert decoded manifest equals original for all shuffles; test all permutations for `totalFrames ≤ 8`, 50 shuffles for larger
  - Implement **P3 — Tamper Sensitivity**: for each encoded manifest, draw a random byte index from the signed payload range and a non-zero flip mask; flip the byte; re-chunk; assert `decoded.verified === false`; run 200 examples
  - All three properties use injected test doubles — no Web Crypto API required
  - **Verification:** `npx vitest run src/lib/__tests__/fiche-codec.property.test.ts` — P1, P2, P3 all pass
  - _Requirements: 5, 6, 7_

- [x] 6. Crypto utilities, keypair store, and issuer pins
  - Implement `src/lib/crypto-utils.ts` with Web Crypto Ed25519: `generateKeypair`, `signBytes`, `verifyBytes`, `sha256`, `sha256Hex`, `exportRawPublicKey`, `importRawPublicKey`, `exportKeypairJWK`, `importKeypairJWK`, `issuerFingerprint`
  - All functions use `globalThis.crypto.subtle` — this module is browser-only and never imported by `fiche-codec.ts`
  - Implement `src/lib/keypair-store.ts`: `loadOrGenerateKeypair`, `persistKeypair`, `getPublicKeyHex16`, `exportPublicKeyText`
  - `loadOrGenerateKeypair` checks `localStorage` for `tiles_v1_private_jwk` and `tiles_v1_public_jwk`; if absent, generates and persists a new keypair; if `localStorage` is unavailable, throws with a descriptive message
  - Implement `src/lib/pin-store.ts`: `listPins`, `pinIssuer`, `unpinIssuer`, `isPinned` under `tiles_v1_issuer_pins`
  - Document the localStorage private-key trade-off in the README; do not log or transmit key material
  - **Verification:** `npx tsc --noEmit` passes; manual browser console smoke test: `loadOrGenerateKeypair()` returns a `CryptoKeyPair`; `exportRawPublicKey()` returns 32 bytes; `issuerFingerprint()` returns 16 hex chars
  - _Requirements: 13, 14_

- [x] 7. Studio — ManifestForm and CapacityMeter components
  - Implement `src/components/studio/ManifestForm.tsx`
    - Fields: title (text), author (text), type (select: zine/dossier/manual/archive), pages list
    - Each page row: id (text), format (select: md/svg/json/text), body (textarea)
    - Add page / remove page / drag-to-reorder buttons (48×48px min)
    - On submit: call `validateManifest`; display inline `[ERR]` messages next to invalid fields
    - Styling: `#0A0A0C` background, `#FFB000` labels in `font-mono`, `border border-phosphor/30` inputs
  - Implement `src/components/studio/CapacityMeter.tsx`
    - Props: `manifest: Partial<Manifest>`, `sheetSize: SheetSize`
    - Display (updated on every edit): raw JSON byte length, **actual** `fflate` compressed size (debounced), payload bytes, chunk count at 850 B/chunk, grid dimensions, sheet count, and `STREAM REQUIRED` when `totalFrames > 24`
    - Format: telemetry block — `JSON     : 2,841 B`, `COMPRESS : 796 B (72%)`, `CHUNKS   : 004`, `SHEETS   : 001 / 3×4 A6`
    - Use the real codec stats (`EncodeResult.stats`) when available; the approximate estimate is a fallback only and must be labelled `~`
  - **Verification:** `npx tsc --noEmit` passes; manual render check in browser; capacity numbers match a real encode within 5%
  - _Requirements: 1, 8_

- [x] 8. Studio — SheetCanvas, sheet controls, KeypairPanel, and export
  - Implement `src/components/studio/SheetCanvas.tsx`
    - Props: `encodeResult: EncodeResult`, `manifest: Manifest`, `sheetSize: SheetSize`, `sheetIndex: number`, `theme: SheetTheme`
    - Canvas sizes: 3×4 A6 at 1240×1748px; 4×6 A4 at 2480×3508px
    - Draw archival header strip (top 15%): print-tint background, mono text — title, type, fiche-id hex, frame count, `SHEET n/N`, issuer fingerprint, ISO date, `ED25519` or `ANON`
    - Draw QR grid (bottom 85%): render each chunk via `qrcode` at error-correction M; label each tile with coordinate (`A1`…`D6`); draw hairline borders and corner crop marks; render `[NO FRAME]` for empty cells
    - Render at ≥ 4 px/module at 300 DPI, or print at 600 DPI; record the calibration result
    - Export PNG per sheet: `canvas.toBlob('image/png')` → `{title}-sheet-01.png`
    - Export PDF: `jsPDF` A4/A6 portrait → one sheet per page → `{title}-fiche.pdf`
    - Sheet theme selector: Archival Amber, Cyanotype Blue, Brutalist Acid Lime, Thermal White, Obsidian. These are print-only, not Tailwind tokens.
  - Implement `src/components/studio/SheetControls.tsx`
    - A6/A4 toggle, theme swatches, sheet pagination `◀ SHEET 01/02 ▶`, 48×48px targets
  - Implement `src/components/studio/KeypairPanel.tsx`
    - On mount: call `loadOrGenerateKeypair()`
    - Display: `ISSUER : 9B1C A3F2 …` (16-char fingerprint), copy button, pin toggle
    - Export button: download raw public key as `tiles-pubkey.pub`; import existing keypair
  - Wire `src/app/studio/page.tsx`: compose `ManifestForm` + `CapacityMeter` + `SheetControls` + `SheetCanvas` + `KeypairPanel`; manage encode state with `useReducer`
  - **Verification:** encode a 1-page zine; canvas renders a valid QR grid; PNG downloads; PDF downloads; a 30-chunk document produces 2 A4 sheet pages labelled `SHEET 01/02` and `SHEET 02/02`
  - _Requirements: 8, 16_

- [x] 9. Reader — CameraHUD and DropZone components
  - Implement `src/components/reader/CameraHUD.tsx`
    - Root: `height: 100dvh; overflow: hidden` — verified at 375px, 390px, 412px
    - Viewfinder: `<video autoPlay playsInline>` at `height: 60dvh`, `width: 100%`, `objectFit: cover`
    - Overlay canvas (same dimensions as video): draws `#39FF14` rectangles over detected tile regions and a faint A1–C4/A1–D6 coordinate grid
    - `requestAnimationFrame` loop: pass current video frame to `zxing-wasm` multi-barcode decode; throttle if FPS drops
    - On valid FICHE header + CRC16 pass: feed `ChunkCollector`; update `ChunkProgress`; flash tile overlay; play a short muted-by-default Web Audio click
    - Accept chunks in any order; deduplicate by `FrameIndex`; never show tamper for incomplete
    - On `totalFrames` collected: call `onComplete(chunks: string[])`
    - On camera denied: show `[ERR] CAMERA ACCESS DENIED` in crimson; reveal `DropZone` with `.fiche` import
    - Control zone (bottom 40dvh): `ChunkProgress` bar + `[◼ CANCEL]` + `[► SCAN DEMO]` + mute toggle (min 48×48px)
  - Implement `src/components/reader/DropZone.tsx`
    - Drag-and-drop zone accepting PNG and `.fiche` files
    - On PNG drop: decode image with `zxing-wasm` image mode; extract all QR codes; call `onComplete(chunks)`
    - On `.fiche` drop: parse the container, decode the embedded payload, call `onComplete` with a synthetic single payload or a direct `decodePayload` path
    - Display: `DROP SHEET PNG / .FICHE` in `font-mono #FFB000`; border `border-dashed border-amber/40`
  - Implement `src/components/reader/ChunkProgress.tsx`
    - Props: `collected: number`, `total: number | null`
    - Render: `TILES: 007 / 024` or `TILES: 007 / ---` before total is known
    - Always visible in control zone; never overlaps viewfinder; `role="status"` + `aria-live="polite"`
  - **Verification:** open `/reader` on iPhone SE viewport (375px); camera feed fills `60dvh`; no vertical scroll; cancel button ≥48px; dragging a demo PNG fills `TILES: 012 / 012`
  - _Requirements: 9, 20_

- [x] 10. Reader — Viewer, TrustSeal, and four render mode components
  - Implement `src/components/reader/TrustSeal.tsx`
    - `trust: 'pinned'` → `SIG OK · PINNED` in `#39FF14`
    - `trust: 'self-signed'` → `SIG OK · SELF-SIGNED` in `#FFB000` with issuer fingerprint
    - `anonymous` → `UNVERIFIED — NO PUBKEY` in `#FFB000`
    - `tampered` → `INTEGRITY FAILURE — SIGNATURE MISMATCH` in `#FF2A2A`
    - `incomplete` → progress only, never a tamper badge
  - Implement `src/components/reader/Viewer.tsx`
    - Props: `result: DecodeResult`
    - Telemetry header panel: `FICHE-ID`, `FRAMES`, `SIG`, `CRC16`, `COMPRESS`, `DOC-HASH`, issuer fingerprint in fixed-width mono
    - Render content only for `verified` and `anonymous`; no page component mounted for `tampered`
    - Route to render mode by `manifest.type`: `zine` → `MicroZine`, `dossier` → `OfflineDossier`, `manual` → `FieldManual`, `archive` → `ArchiveViewer`
    - Previous / Next navigation + jump-to-page-id selector + keyboard arrows
  - Implement `src/components/reader/viewers/MicroZine.tsx`
    - Two-column serif layout; pull-quote blocks in `#FFB000` italic; thin rule page borders in `#1A1A1E`
    - P1: microfiche lens zoom/pan (CSS transform + gesture layer, reduced-motion safe)
    - Sanitized `md` via `marked` + DOMPurify; sanitized inline `svg`; `text` as `<pre>` serif; `midi` only via SynthPlayer (P2)
  - Implement `src/components/reader/viewers/OfflineDossier.tsx`
    - Full-width `font-mono` credential layout; trust seal + issuer fingerprint + doc hash
    - Diagonal watermark: `PINNED`, `SELF-SIGNED`, `UNVERIFIED`, or `COMPROMISED`; opacity 0.15, 45° rotation
    - Print action for the credential
  - Implement `src/components/reader/viewers/FieldManual.tsx`
    - Chapter index sidebar; numbered section layout; `<pre>` code blocks with `#1A1A1E` background; inset callout boxes in `#FFB000` border
    - Instant full-text search across all pages with match highlighting and jump-to-page; high-contrast reading toggle
  - Implement `src/components/reader/viewers/ArchiveViewer.tsx`
    - File tree built from page IDs/paths; selected-file preview; provenance metadata block
    - Per-file local download as a Blob; sanitize filenames and reject traversal
  - Wire `src/app/reader/page.tsx`: state machine — `idle | scanning | collecting | decoding | viewing | error`; show demo fiche thumbnails on `idle`
  - **Verification:** load `tampered-dossier`; Viewer shows `INTEGRITY FAILURE`; no page content. Load `field-manual`; search a known term and jump to the match. Load `year-archive`; download one file.
  - _Requirements: 10, 17, 19_

- [x] 11. Pre-built demo fiches (`src/data/demo-fiches.ts`, `public/demo/*`)
  - Implement `scripts/generate-demo-fiches.ts`: runs the real codec with a fixed demo keypair (development seed constant, never a production secret)
  - Demo 1 — Indie Zine: type `zine`, 3 markdown pages, signed, `status: 'verified'`
  - Demo 2 — Signed Medical Dossier: type `dossier`, 2 structured-text pages, signed, `status: 'verified'`
  - Demo 3 — Field Manual: type `manual`, 4 pages mixing markdown and JSON, signed, `status: 'verified'`
  - Demo 4 — Tampered Medical Dossier: same as Demo 2 but one byte flipped in the compressed body, re-chunked with valid CRC; `status: 'tampered'`, no manifest
  - Demo 5 — 100-Year Archive: type `archive`, 5 small files (.md/.json/.txt), signed, `status: 'verified'`
  - Render A6 and A4 PNG sheets through the same SheetCanvas path; write `public/demo/*.png` and `public/demo/*.pdf`
  - Write `src/data/demo-fiches.ts` and `src/data/demo-sheets.ts`
  - Verify each generated PNG decodes with zxing-wasm before writing
  - Add `"generate-demos": "tsx scripts/generate-demo-fiches.ts"` and a `prebuild` entry to `package.json`
  - **Verification:** `npx tsx scripts/generate-demo-fiches.ts` succeeds; `npx tsc --noEmit` passes; loading Demo 4 in Reader shows `INTEGRITY FAILURE`; dragging a generated PNG on the landing page boots the renderer
  - _Requirements: 11_

- [x] 12. Service Worker and PWA manifest
  - Configure Serwist in `next.config.ts`: `swSrc: 'src/sw.ts'`, `swDest: 'public/sw.js'`, disabled in development
  - Implement `src/sw.ts`: import Serwist, pre-cache all Next.js route bundles (auto-injected), plus explicit entries for `zxing-wasm/*.wasm`, `fonts/JetBrainsMono-*.woff2`, `/icons/*.png`, and `/demo/*.png|pdf|fiche`
  - Create `public/manifest.webmanifest`: `name: "TILES"`, `short_name: "TILES"`, `display: "standalone"`, `background_color: "#0A0A0C"`, `theme_color: "#39FF14"`, `start_url: "/reader"`, icons at 192px and 512px
  - Add the manifest link, apple-touch icon, and theme-color in `src/app/layout.tsx`
  - Register the Service Worker via the Serwist integration (not a hand-written `/sw.js` register if Serwist already injects it)
  - Add a hosting CSP header/meta (`connect-src 'none'`, `wasm-unsafe-eval`) and verify camera/WASM/Blob downloads still work
  - **Verification:** DevTools → Application → Service Workers shows SW active; Network → Offline → reload → app loads and a demo PNG decodes; real phone Airplane Mode test passes; Lighthouse installability checks pass
  - _Requirements: 12, 20_

- [x] 13. Integration smoke tests
  - Write `src/lib/__tests__/integration.test.ts` and `src/lib/__tests__/sanitize.test.ts`
  - Test: encode Indie Zine with real `fflate` + injected deterministic sign/hash → decode with embedded issuer → `status: 'verified'`, `trust: 'self-signed'`, manifest deep-equals original
  - Test: random chunk permutation → same result
  - Test: encode Medical Dossier → flip one compressed byte → re-chunk → `status: 'tampered'`, no manifest
  - Test: encode anonymous → decode → `status: 'anonymous'`, manifest present
  - Test: omit one chunk → `status: 'incomplete'`, no tamper, no manifest
  - Test: duplicate every chunk → `status: 'verified'`, same manifest
  - Test: consistency check `totalFrames` / `frameIndex` / `FicheID` failures throw the right typed error
  - Test: `.fiche` container round-trip and malformed magic/length rejection
  - Test: malicious Markdown `<script>`, SVG `onload`, and `../../etc/passwd` filename are blocked
  - **Verification:** `npx vitest run src/lib/__tests__/integration.test.ts src/lib/__tests__/sanitize.test.ts` — all pass
  - _Requirements: 4, 13, 18, 19_

- [x] 14. Codec v2 — self-contained issuer, trust states, and typed errors
  - Change the signed payload from `[sig | compressed]` to `[issuerPubKey(32B) | sig(64B) | compressed]`
  - Add `hash` and `importPublicKey` to `CryptoOps`; remove the codec's internal `globalThis.crypto`/Node fallback
  - Add `issuerPublicKey`, `issuerFingerprint`, `anonymous`, `sheetCount`, and `stats` to `EncodeResult`
  - Replace the boolean decode result with the discriminated union: `verified | anonymous | tampered | incomplete`
  - Verify using the embedded issuer key; add `options.expectedIssuerFingerprint` for the `pinned` state
  - Enforce `FrameIndex < TotalFrames`, consistent `TotalFrames`, recomputed `FicheID` (mismatch → tampered `FICHE_ID`, not `ChunkMixedError`), payload/decompressed size limits
  - Extend `validateManifest` for `meta` shape, ISO date, unique page IDs, page/body limits, and `midi` format
  - Add `ManifestShapeError`, `PayloadTooLargeError`, `DecompressError`, `ManifestParseError`, `IssuerKeyError`
  - Keep prototype tests green; extend them for the v2 payload and new states
  - Add P4 duplicate idempotence, P5 incomplete safety, P6 issuer-key tamper
  - **Verification:** `npx vitest run src/lib/__tests__/fiche-codec.test.ts src/lib/__tests__/fiche-codec.property.test.ts` — all pass; `npx tsc --noEmit` passes
  - _Requirements: 2, 3, 4, 13, 14, 19, 22_

- [x] 15. Landing page — requiem, marquee, and hero Virtual Reader
  - Implement `src/components/landing/Requiem.tsx`, `FicheMarquee.tsx`, `HeroReader.tsx`, `Telemetry.tsx`
  - Three-beat 1974 → 2026 → now story with reduced-motion support
  - Marquee of demo sheets; drag a card into the dropzone; file picker and keyboard alternative
  - Shared `decodeSheetImage(file)` helper used by both the hero and `/reader`
  - Telemetry: actual raw/compressed bytes, frames, trust state, `0 NETWORK REQUESTS`
  - Binary-to-text decompression wipe on boot, reduced-motion aware
  - **Verification:** drag a demo PNG on the landing page; renderer boots in <500ms; telemetry numbers match the codec; no network requests in DevTools
  - _Requirements: 15, 20_

- [-] 16. Sheet pagination and print calibration
  - **Done:** A6/A4 selection, `SHEET n/N`, per-sheet PNG, multi-page PDF, 20-frame → 2-sheet A6 verified in headless Chrome, >24-frame export blocked with no truncation. **Pending:** >24-frame multi-sheet pagination and a physical print/scan calibration pass.
  - Add `getSheetDims`, `computeSheetCount`, and `SHEET n/N` header rendering
  - Render `[NO FRAME]` registration cells for empty cells; never duplicate a QR payload
  - Multi-page PDF export; per-sheet PNG export
  - Print an A6 sheet at 100%; scan with a real phone; record px/module and adjust chunk size/tile size if needed
  - Block export with a clear error when `totalFrames > 24` and stream is not implemented
  - **Verification:** encode >24 chunks → 2+ A4 sheets; PDF page count matches `sheetCount`; a printed sheet scans
  - _Requirements: 16, 3, 8_

- [x] 17. Renderer depth — zine lens, manual search, archive tree, high contrast
  - Zine: lens zoom/pan (P1), sanitized SVG/Markdown, pull quotes
  - Manual: chapter index, full-text search, match highlighting, jump-to-page, high-contrast mode
  - Archive: file tree from page IDs, preview, per-file Blob download, safe slugs
  - Dossier: trust seal, issuer fingerprint, doc hash, print
  - `midi`/SynthPlayer is P2; reserve the page format but do not block P0
  - **Verification:** search finds a term in a 4-chapter manual; archive downloads one file; lens works with pointer and keyboard; reduced motion disables animation
  - _Requirements: 17, 18, 20_

- [x] 18. Security and accessibility hardening
  - Add `src/lib/sanitize.ts` using DOMPurify profiles for Markdown and SVG
  - Disable raw Markdown HTML; strip `script`/`iframe`/`object`/`embed`/`on*`/`javascript:`/`foreignObject`
  - Enforce payload/decompressed/page/body limits before allocation
  - Add CSP header/meta; verify camera, WASM, and Blob downloads
  - Sanitize archive filenames; reject traversal/absolute/NUL
  - Add keyboard navigation, focus states, `role="status"`, reduced-motion, mute control
  - **Verification:** `sanitize.test.ts` blocks malicious fixtures; Lighthouse accessibility pass; keyboard-only reader run; real Airplane Mode run
  - _Requirements: 18, 20_

- [x] 19. Demo asset pack and tamper demo
  - Generate 5 demo fiches (zine, dossier, manual, tampered dossier, archive)
  - Render A6/A4 PNGs and PDFs; write `src/data/demo-fiches.ts` and `public/demo/*`
  - Verify every PNG decodes with zxing-wasm before writing
  - Seed the landing marquee and `/reader` idle screen from the same data
  - **Verification:** `npm run generate-demo`; all PNGs decode; tampered dossier shows `INTEGRITY FAILURE`; demo data is committed
  - _Requirements: 11, 15_

- [-] 20. `.fiche` container and Optical Stream (stretch)
  - **Done:** `src/lib/fiche-file.ts` (magic/version/length, chunk <-> payload helpers), Studio `.fiche` export, Reader `.fiche` import, demo `.fiche` assets. **Pending:** Optical Stream player/receiver.
  - Implement `src/lib/fiche-file.ts`: `FICHE1` magic, version, length, payload; encode/decode + typed errors
  - Studio `.fiche` export; Reader/DropZone `.fiche` import
  - Optical Stream player at 5–10 FPS, loop, indexed frames; receiver reuses ChunkCollector
  - **Verification:** `.fiche` round-trip equals the QR decode; malformed magic/length rejected; stream completes in any order
  - _Requirements: 16, 21_

- [-] 21. Kiroween submission package
  - **Done:** `README.md`, `LICENSE` (MIT), `docs/KIRO_USAGE.md`. **Pending:** deploy URL, public repo push, demo video, Devpost fields.
  - Write `README.md` (what it is, run instructions, architecture, offline proof, demo URL)
  - Add `LICENSE` (MIT or Apache-2.0) and confirm it is visible in GitHub About
  - Deploy the static export; test in incognito and on a phone
  - Write `docs/KIRO_USAGE.md` covering specs, steering, hooks, PBT, custom agents, and one honest failure/iteration
  - Record the <3 min video from `.kiro/steering/kiroween-submission.md` shot list
  - Confirm `.kiro/` is committed and not gitignored
  - **Verification:** public repo has `LICENSE` + `.kiro/`; app URL works offline after first load; video is public and <3:00; Devpost fields complete
  - _Requirements: submission compliance (not an app requirement)_

- [x] 22. Industrial catalogue redesign — Teenage Engineering language
  - Replace the dark neon landing with warm-gray paper, ink text, Helvetica grotesk, JetBrains mono labels, hairline rules, black pill buttons, and product-grid whitespace.
  - Add the horizontal `TimelineMarquee` with 1839–2076 moments, pause control, reduced-motion fallback, and a draggable/decodable demo strip.
  - Re-theme Studio and Reader idle/viewer to the light catalogue; keep the camera viewfinder dark as a device screen.
  - Keep the printed sheet tints (amber/cyan/lime/thermal/obsidian) inside the artifact renderer.
  - Verify landing, Studio, and Reader at 1000px and mobile widths; run Lighthouse accessibility.
  - _Requirements: 15, 17, 20_

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3"] },
    { "id": 3, "tasks": ["4", "5"] },
    { "id": 4, "tasks": ["14"] },
    { "id": 5, "tasks": ["6"] },
    { "id": 6, "tasks": ["7", "9"] },
    { "id": 7, "tasks": ["8", "10"] },
    { "id": 8, "tasks": ["11", "17"] },
    { "id": 9, "tasks": ["12", "15", "16"] },
    { "id": 10, "tasks": ["13", "18"] },
    { "id": 11, "tasks": ["19"] },
    { "id": 12, "tasks": ["20"] },
    { "id": 13, "tasks": ["21"] },
    { "id": 14, "tasks": ["22"] }
  ]
}
```
