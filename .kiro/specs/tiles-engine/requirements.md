# Requirements Document

## Introduction

TILES is a mobile-first PWA (Next.js App Router, TypeScript, Tailwind CSS) that encodes multi-page documents into printable QR microfiche sheets, with an optional `.fiche` container for filesystem transport. Documents are Deflate-compressed with `fflate`, signed with Ed25519 via the Web Crypto API using an embedded issuer key, chunked into a 6-byte-headered binary format, Base45-encoded into QR tiles, and reconstructed entirely in-browser with zero network dependency. The system must function identically in Airplane Mode — no servers, no URLs, no link rot.

There are five primary surfaces:

- **`/`** — Landing: three-beat archival story, demo marquee, hero Virtual Reader with live decode telemetry.
- **`/studio`** — Publisher: compose a document, render one or more A6 cards or A4 contact sheets, export as PNG ZIP/PDF/`.fiche`.
- **`/reader`** — Reader: live-camera pan-and-collect HUD + drag-and-drop virtual reader; decode, verify, and render.
- **`src/lib/fiche-codec.ts`** — Pure codec module: encode/decode pipeline with injectable crypto/hash/compression.
- **`src/data/demo-fiches.ts`** — Five pre-built demo sheets including one intentionally tampered dossier.

---

## Glossary

- **Manifest**: JSON document describing metadata and pages. Schema version `v: 1`.
- **Fiche Type**: One of `zine | dossier | manual | archive`.
- **Page**: One content unit — `{ id, format: "md"|"svg"|"json"|"text"|"midi", body: string }`.
- **Chunk**: One QR tile's payload: a 6-byte binary header prepended to a body slice of the Base45-encoded signed payload.
- **6-Byte Header**: `[ FicheID(2B) | FrameIndex(1B) | TotalFrames(1B) | CRC16(2B) ]`.
- **FicheID**: `uint16 BE` — first two bytes of SHA-256 of the full signed payload.
- **FrameIndex**: `uint8` — 0-based chunk index (0–254 max).
- **TotalFrames**: `uint8` — total chunk count for this document.
- **CRC16**: `uint16 BE` — CRC-16/CCITT-FALSE over `[FicheID + FrameIndex + TotalFrames + chunk_body_bytes]`.
- **ChunkCorruptError**: Thrown when CRC16 validation fails. Never silently swallowed.
- **Signed Payload**: `[ issuerPubKey(32B) | signature(64B) | compressedBytes ]` — the self-contained bytes that are chunked and signed.
- **Issuer**: The Ed25519 public key (32 raw bytes) embedded in the signed payload. It identifies the signer but is not, by itself, a trust anchor.
- **Issuer Fingerprint**: Hex SHA-256 of the 32-byte issuer key, truncated to 16 hex chars for display. Used to pin an issuer.
- **Pin**: A locally stored issuer fingerprint the reader has chosen to trust. A match yields the `pinned` trust state.
- **Trust State**: One of `pinned | self-signed | anonymous | tampered | incomplete`.
- **Doc Hash**: SHA-256 hex of the full signed payload for display/audit purposes.
- **Keypair**: Ed25519 keypair generated in-browser via Web Crypto; persisted as JWK in `localStorage`.
- **Sheet**: One printed N×M grid of QR tiles. A fiche may span multiple sheets.
- **Sheet Plan**: `getSheetPlan(SheetSize, TotalFrames)` — A6 is one QR per card, A4 holds up to 24 frames.
- **Studio**: The `/studio` route — authoring and sheet-generation surface.
- **Reader**: The `/reader` route — scanning and decoding surface.
- **Codec**: `src/lib/fiche-codec.ts` — pure, side-effect-free, dependency-injectable.
- **PBT**: Property-Based Testing using `fast-check` + Vitest.
- **Service Worker**: Serwist-managed SW pre-caching all app shell assets, WASM, and fonts.
- **`.fiche` File**: Optional binary container: `FICHE1` magic + format version + payload length + signed payload. Used for import/export without QR tiles.

---

## Requirements

### Requirement 1: Fiche Manifest Schema

**User Story:** As a publisher, I want a formally typed document structure, so that any TILES-compatible reader can correctly reconstruct and display my content.

#### Acceptance Criteria

1. THE Codec SHALL define Manifest as `{ v: 1, type: FicheType, meta: { title: string, author: string, created: ISO-8601 }, pages: Page[] }`.
2. THE Codec SHALL define `FicheType` as the union `"zine" | "dossier" | "manual" | "archive"`.
3. THE Codec SHALL define `PageFormat` as the union `"md" | "svg" | "json" | "text" | "midi"`.
4. THE Codec SHALL define Page as `{ id: string, format: PageFormat, body: string }`.
5. WHEN a Manifest is validated with `v !== 1`, THE Codec SHALL throw a `ManifestVersionError` with the received version number.
6. WHEN a Manifest is validated with an unrecognised `type`, THE Codec SHALL throw a `ManifestTypeError`.
7. WHEN a Page is validated with an unrecognised `format`, THE Codec SHALL throw a `PageFormatError` naming the offending page id.
8. THE Codec SHALL enforce that `pages` contains at least one Page; an empty array SHALL throw `ManifestEmptyPagesError`.
9. THE Codec SHALL validate `meta` as an object with non-empty `title` (≤ 200 chars), non-empty `author` (≤ 120 chars), and a valid ISO-8601 `created` timestamp; a violation SHALL throw `ManifestShapeError` with the offending field name.
10. THE Codec SHALL validate each Page as an object with a non-empty unique `id` (≤ 128 chars) and a string `body`; a violation SHALL throw `ManifestShapeError` naming the page index.
11. THE Codec SHALL enforce `pages.length ≤ 255` and `page.body` UTF-8 length ≤ 1 MB; a violation SHALL throw `PayloadTooLargeError`.
12. `meta.author` SHALL be treated as a human-readable display name, not as a public key. The issuer key is carried in the signed payload, not in `meta`.

---

### Requirement 2: 6-Byte Binary Chunk Header

**User Story:** As a developer, I want every QR tile to carry a self-describing binary header, so that a decoder can validate integrity and reassemble out-of-order chunks without external state.

#### Acceptance Criteria

1. WHEN encoding, THE Codec SHALL prepend a 6-byte header `[ FicheID(2B BE) | FrameIndex(1B) | TotalFrames(1B) | CRC16(2B BE) ]` to each chunk body before Base45 encoding.
2. `FicheID` SHALL be the first 2 bytes (big-endian uint16) of the SHA-256 digest of the full signed payload (issuer key + signature + compressed bytes).
3. `CRC16` SHALL be computed as CRC-16/CCITT-FALSE over the bytes `[FicheID_hi, FicheID_lo, FrameIndex, TotalFrames, ...chunk_body_bytes]`.
4. WHEN decoding a chunk whose recomputed CRC16 does not match the header CRC16, THE Codec SHALL throw `ChunkCorruptError` immediately and SHALL NOT continue reassembly.
5. THE Codec SHALL deduplicate received chunks by `FrameIndex`; a duplicate SHALL be silently discarded.
6. THE Codec SHALL accept chunks in any arrival order and sort by `FrameIndex` before concatenating bodies.
7. THE Codec SHALL enforce `TotalFrames ≤ 255` at encode time; exceeding this limit SHALL throw `ChunkLimitExceededError`.
8. WHEN chunks declare inconsistent `TotalFrames` values, THE Codec SHALL throw `ChunkMixedError`.
9. WHEN a chunk's `FrameIndex` is greater than or equal to its `TotalFrames`, THE Codec SHALL throw `ChunkCorruptError`.
10. THE Codec SHALL treat duplicate chunk delivery as idempotent: a duplicate `FrameIndex` SHALL NOT change the collected count, payload, or trust state.
11. `FicheID` SHALL be computed over the full signed payload (`issuerPubKey + signature + compressedBytes`), and the decoder SHALL recompute it after reassembly and compare it with the headers.

---

### Requirement 3: Encoding Pipeline

**User Story:** As a publisher, I want my document encoded into a verifiable, compressed, chunked tile grid so that the artifact is entirely self-contained and tamper-evident.

#### Acceptance Criteria

1. WHEN `encode(manifest, privateKey, issuerPublicKey, { compress, sign, hash })` is called with a valid Manifest, THE Codec SHALL execute this sequence:
   a. Serialize Manifest → UTF-8 JSON bytes.
   b. Deflate-compress with the injected `compress` function (`fflate`).
   c. Sign compressed bytes with the injected `sign` function (Ed25519 private key) → 64-byte signature.
   d. Accept the 32-byte raw issuer public key as an explicit argument (the caller derives it from the signing key via Web Crypto).
   e. Concatenate `[issuerPubKey(32B) | signature(64B) | compressedBytes]` to form the signed payload.
   f. Compute `FicheID` = first 2 bytes of SHA-256 of the signed payload.
   g. Split signed payload into body slices of `chunkBodySize` bytes (default 850).
   h. For each slice at index `i`, build the 6-byte header and prepend it to form a raw chunk.
   i. Base45-encode each raw chunk → QR-ready string.
2. WHEN `privateKey` is `null`, THE Codec SHALL build an anonymous payload with a 32-byte all-zero issuer key and a 64-byte all-zero signature, and SHALL mark the result `anonymous: true`.
3. THE Codec SHALL return `{ chunks: string[], ficheId: number, totalFrames: number, docHash: string, issuerPublicKey: string, issuerFingerprint: string | null, anonymous: boolean, stats: { rawBytes: number; compressedBytes: number; payloadBytes: number } }`.
4. THE Codec SHALL NOT own print pagination; `sheet-layout.ts` is the single source for card/sheet planning.
5. THE Studio SHALL call `getSheetPlan(sheetSize, totalFrames)` to paginate A6 cards and A4 contact sheets, and print `CARD n/N` or `SHEET n/N` as appropriate.
6. THE Codec SHALL be deterministic: identical Manifest + identical key → identical `chunks` array on every call.
7. THE Codec SHALL achieve compressed size ≤ 30% of the original UTF-8 JSON byte length for ASCII-dominant text inputs.
8. THE Codec SHALL ensure each Base45-encoded chunk fits a Version 20 QR symbol at error-correction level M in alphanumeric mode, including the 6-byte header.
9. THE Codec SHALL throw `ChunkLimitExceededError` when `totalFrames > 255`; it SHALL NOT truncate or silently drop frames.

---

### Requirement 4: Decoding Pipeline

**User Story:** As a reader, I want to scan a TILES sheet and have the document reconstructed, signature-verified, and displayed so that I can trust the content I read.

#### Acceptance Criteria

1. WHEN `decode(chunks, { decompress, verify, hash }, options?)` is called, THE Codec SHALL Base45-decode each chunk string, extract and validate the 6-byte header (CRC16 check, `FrameIndex < TotalFrames`, consistent `TotalFrames`), and collect chunk bodies.
2. WHEN fewer than `TotalFrames` distinct chunks have been collected, THE Codec SHALL return `{ status: 'incomplete', collected: number, total: number }` and SHALL NOT return manifest data or a tamper warning.
3. WHEN all `TotalFrames` chunks have been collected, THE Codec SHALL sort by `FrameIndex`, concatenate bodies, recompute `FicheID` (a mismatch SHALL return `{ status: 'tampered', reason: 'FICHE_ID' }`), and split the payload into `issuerPubKey(32B)`, `signature(64B)`, and `compressedBytes`; a payload shorter than 96 bytes SHALL return `{ status: 'tampered', reason: 'PARSE' }`.
4. WHEN the issuer key is all-zero and the signature is all-zero, THE Codec SHALL decompress and parse the payload and return `{ status: 'anonymous', manifest, ficheId, docHash, issuerFingerprint: null }`.
5. WHEN the issuer key is non-zero, THE Codec SHALL import the Ed25519 public key and verify the signature over `compressedBytes` using the embedded issuer key, without requiring an out-of-band public key.
6. WHEN verification succeeds, THE Codec SHALL decompress and JSON-parse the payload, returning `{ status: 'verified', trust: 'self-signed' | 'pinned', manifest, ficheId, docHash, issuerFingerprint }`.
7. WHEN `options.expectedIssuerFingerprint` is provided and matches the embedded issuer fingerprint, THE Codec SHALL set `trust: 'pinned'`; when it does not match, THE Codec SHALL return `{ status: 'tampered', reason: 'ISSUER_MISMATCH' }` without manifest data.
8. WHEN signature verification fails, THE Codec SHALL return `{ status: 'tampered', reason }` and SHALL NOT return any Manifest data.
9. WHEN any chunk fails CRC16 validation, THE Codec SHALL throw `ChunkCorruptError` before attempting reassembly.
10. WHEN chunks contain inconsistent `FicheID` values or `TotalFrames` values across the set, THE Codec SHALL throw `ChunkMixedError`.
11. WHEN decompression fails or the decompressed bytes are not valid JSON, THE Codec SHALL return `{ status: 'tampered', reason: 'DECOMPRESS' | 'PARSE' }`; it SHALL NOT surface a raw exception or partial manifest.
12. THE Codec SHALL enforce payload and decompressed-size limits before allocation, throwing `PayloadTooLargeError` when exceeded.

---

### Requirement 5: Property-Based Testing — Round-Trip Invariance (P1)

**User Story:** As a developer, I want an automated proof that encoding then decoding any valid Manifest is lossless, so that I can trust the codec handles the full input space.

#### Acceptance Criteria

1. THE test suite SHALL implement PBT property P1 using `fast-check` + Vitest: `∀ valid Manifest m: decode(encode(m, keypair)) ≡ { status: 'verified', trust: 'self-signed', manifest: m }`.
2. THE `fast-check` arbitrary SHALL generate Manifests with random `title` (1–80 chars), `author` (1–60 chars), `created` (valid ISO-8601), `type` chosen from all four FicheTypes, and `pages` arrays of 1–8 Pages with randomly chosen `format` and `body` (0–2000 chars).
3. THE property SHALL run a minimum of 100 examples per CI execution (`numRuns: 100`).
4. THE property SHALL fail if any generated Manifest does not round-trip exactly (deep equality check on all fields).
5. THE property SHALL use injected test doubles for `sign`, `verify`, and `hash` to run deterministically without the Browser Web Crypto API.

---

### Requirement 6: Property-Based Testing — Order Independence (P2)

**User Story:** As a developer, I want an automated proof that chunk order does not affect decoding outcome, so that scanning sheets out of sequence always works correctly.

#### Acceptance Criteria

1. THE test suite SHALL implement PBT property P2: `∀ chunk array C = encode(m).chunks: decode(shuffle(C)) ≡ decode(C)`.
2. THE `fast-check` arbitrary SHALL generate Manifests as in P1, encode them, then apply `fc.shuffleArbitrary` (or equivalent) to the resulting chunk array.
3. FOR chunk arrays of length ≤ 8, THE property SHALL test all permutations exhaustively.
4. FOR chunk arrays of length > 8, THE property SHALL test a minimum of 50 random shuffles per example.
5. THE property SHALL assert deep equality of decoded Manifests for all shuffled inputs.

---

### Requirement 7: Property-Based Testing — Tamper Sensitivity (P3)

**User Story:** As a developer, I want an automated proof that any single-byte mutation in the payload causes verification to fail, so that tamper detection is provably complete.

#### Acceptance Criteria

1. THE test suite SHALL implement PBT property P3: `∀ signed payload bytes B, ∀ index i ∈ [0, B.length), ∀ flip f ≠ 0: decode(re-chunk(flip_byte(B, i, f))).status === 'tampered'`.
2. THE `fast-check` arbitrary SHALL generate random byte positions covering the 32-byte issuer key, the 64-byte signature, and the compressed body region.
3. THE flip mask `f` SHALL be drawn from `fc.integer({ min: 1, max: 255 })` (all non-zero single-byte XOR masks).
4. THE property SHALL run a minimum of 200 examples per CI execution.
5. THE property SHALL assert that `status === 'tampered'` for every tampered input — no tampered input may ever return `verified`/`anonymous` or surface Manifest data.

---

### Requirement 8: Sheet Generator — Studio (`/studio`)

**User Story:** As a publisher, I want a visual interface to compose a document and render a printable QR microfiche sheet, so that I can distribute my content as a physical artefact.

#### Acceptance Criteria

1. THE Studio SHALL provide form inputs for: document title, author, Fiche type (dropdown: zine/dossier/manual/archive), and a list of Pages each with a format selector and body textarea.
2. THE Studio SHALL allow adding, removing, and reordering Pages; there must always be at least one Page.
3. THE Studio SHALL display a live capacity meter showing: current JSON byte length, **actual** Deflate-compressed size, payload bytes, chunk count, grid dimensions, and sheet count — updated on every edit.
4. WHEN the user submits the form, THE Studio SHALL validate all required fields and display inline `[ERR]` messages for missing or invalid values before invoking the codec.
5. THE Studio SHALL offer template presets for the four types (Zine, Dossier, Manual, Archive) that pre-fill a valid manifest skeleton without preventing edits.
6. WHEN encoding succeeds, THE Studio SHALL render a Sheet on an HTML5 `<canvas>` at 300 DPI:
   a. Top 15% of canvas: archival header strip with title, type, FicheID, TotalFrames, `SHEET n/N`, issuer fingerprint, and creation date in JetBrains Mono telemetry format on the selected print tint.
   b. Bottom 85%: QR tile grid, left-to-right top-to-bottom, labelled with alphanumeric coordinates (`A1`…`D6`).
   c. Crop marks at each card corner and hairline grid borders in `#1A1A1E`.
   d. Empty cells in the final sheet render `[NO FRAME]`; no payload is duplicated.
7. THE Studio SHALL support two formats: **A6 single card** (portrait, 105×148mm) and **A4 contact sheet** (portrait, 210×297mm).
8. THE Studio SHALL offer at least four print tints: Archival Amber, Cyanotype Blue, Brutalist Acid Lime, and Monochrome/Obsidian. These are print-only and do not enter the app palette.
9. WHEN the user requests PNG export, THE Studio SHALL export one PNG per sheet at 300 DPI.
10. WHEN the user requests PDF export, THE Studio SHALL use `jsPDF` to place one sheet per page at full bleed and trigger a download as `{title}-fiche.pdf`.
11. THE Studio SHALL allow the user to generate, display, copy, export, and import an Ed25519 keypair; the public key export SHALL be a `.pub` text file and the fingerprint SHALL be 16 hex chars.
12. WHEN a payload exceeds 24 frames and Optical Stream is not available, THE Studio SHALL block export with `[ERR] PAYLOAD EXCEEDS ONE SHEET` and SHALL NOT truncate.

---

### Requirement 9: Digital Microfiche Reader — Live Camera HUD (`/reader`)

**User Story:** As a reader, I want to pan my phone camera over a printed TILES sheet and have the app automatically collect all tiles and decode the document, so that I can read content anywhere offline.

#### Acceptance Criteria

1. THE Reader SHALL request camera access on mount and render a live `<video>` feed occupying the top `60dvh` of the viewport.
2. WHEN a live frame is available, THE Reader SHALL pass it to `zxing-wasm` and detect all QR codes present.
3. WHEN a detected payload begins with a valid 6-byte FICHE header (CRC16 passes), THE Reader SHALL record the chunk and visually highlight the detected tile region with a `#39FF14` overlay rectangle.
4. THE Reader SHALL overlay a retro-technical coordinate grid (`A1`–`C4` or `A1`–`D6`) matching the selected sheet size; locked cells stay phosphor, uncollected cells stay dim.
5. THE Reader SHALL display a persistent status bar in the bottom control zone: `TILES: 007 / 024` format, in `font-mono` on `#1A1A1E` background.
6. WHEN all `TotalFrames` chunks are collected, THE Reader SHALL automatically invoke `decode` and transition to the Viewer.
7. IF camera access is denied, THE Reader SHALL surface `[ERR] CAMERA ACCESS DENIED` and reveal a drag-and-drop zone for PNG and `.fiche` upload (virtual reader).
8. WHEN a PNG is dropped, THE Reader SHALL use `zxing-wasm` in image-decode mode to extract all QR codes from the PNG, treating the result identically to camera capture.
9. WHEN a `.fiche` file is dropped, THE Reader SHALL decode the container payload directly without a camera.
10. THE Reader SHALL accept chunks in any order, deduplicate by `FrameIndex`, and play a muted-by-default mechanical click on each first lock.
11. THE Reader root element SHALL have `height: 100dvh; overflow: hidden` with zero vertical scroll at all three required breakpoints.
12. ALL interactive controls in the Reader SHALL meet the `48×48px` minimum touch target size.
13. THE Reader SHALL expose progress and trust state to assistive technology via `role="status"` and `aria-live="polite"`.

---

### Requirement 10: Document Viewer — 4 Render Modes

**User Story:** As a reader, I want decoded content displayed in a format appropriate to the document type, with a clear verification status, so that I can trust and consume the content.

#### Acceptance Criteria

1. THE Viewer SHALL display a telemetry header panel showing: `FICHE-ID`, `FRAMES`, `SIG` status, `CRC16` status, `COMPRESS` ratio, `DOC-HASH` (truncated to 16 hex chars), and issuer fingerprint.
2. WHEN `status === 'verified'` and `trust === 'pinned'`, THE Viewer SHALL show `SIG OK · PINNED` in `#39FF14`.
3. WHEN `status === 'verified'` and `trust === 'self-signed'`, THE Viewer SHALL show `SIG OK · SELF-SIGNED` in `#FFB000` with the issuer fingerprint.
4. WHEN `status === 'tampered'`, THE Viewer SHALL show `INTEGRITY FAILURE — SIGNATURE MISMATCH` in `#FF2A2A` and SHALL NOT render any Page content.
5. WHEN `status === 'anonymous'`, THE Viewer SHALL show `UNVERIFIED — NO PUBKEY` in `#FFB000` and SHALL render Page content.
6. WHEN `status === 'incomplete'`, THE Viewer SHALL show frame progress and SHALL NOT show a tamper badge.
7. THE Viewer SHALL implement four render modes keyed to Fiche type, with the depth requirements in Requirement 17:
   - **`zine`** → "Micro-Zine": two-column serif layout with pull quotes, page borders, and (P1) lens zoom/pan.
   - **`dossier`** → "Offline Dossier": full-width monospace credential layout with a prominent trust seal, issuer fingerprint, and doc hash.
   - **`manual`** → "Field Manual": chapter index, numbered sections, code blocks, and full-text search.
   - **`archive`** → "100-Year Archive": file tree, file preview, provenance metadata, and per-file download.
8. THE Viewer SHALL provide Previous/Next page navigation, a jump-to-page-id selector, and keyboard arrow support.
9. THE Viewer SHALL render sanitized `md`, sanitized inline `svg`, syntax-highlighted `json`, and `<pre>` `text`; `midi` is reserved for the synth player.

---

### Requirement 11: Pre-Built Demo Fiches (`src/data/demo-fiches.ts`)

**User Story:** As a user evaluating TILES, I want ready-to-scan demo sheets so that I can experience the full scan-to-read flow without creating my own document first.

#### Acceptance Criteria

1. `src/data/demo-fiches.ts` SHALL export five pre-encoded `DemoFiche` objects, each containing `chunks: string[]`, `issuerPublicKey`, `issuerFingerprint`, `tampered`, and `sheetPng`.
2. Demo fiche 1 — **Indie Zine**: type `zine`, 3 pages of markdown prose, signed with a demo keypair, `status: 'verified'` on decode.
3. Demo fiche 2 — **Signed Medical Dossier**: type `dossier`, 2 pages of structured text, signed with a demo keypair, `status: 'verified'` on decode.
4. Demo fiche 3 — **Field Manual**: type `manual`, 4 pages mixing markdown and JSON, signed with a demo keypair, `status: 'verified'` on decode.
5. Demo fiche 4 — **Tampered Medical Dossier**: identical to Demo 2 but one byte flipped in the compressed payload, re-chunked with valid CRC, `status: 'tampered'` on decode — used to demonstrate tamper detection.
6. Demo fiche 5 — **100-Year Archive**: type `archive`, 5 small files, signed, `status: 'verified'` on decode.
7. `public/demo/` SHALL contain a pre-rendered A6 or A4 PNG and PDF for each demo fiche, generated through the same SheetCanvas code path.
8. THE Reader and landing page SHALL display the demo fiches as scannable QR sheet thumbnails, loadable with one tap or drag.

---

### Requirement 12: Offline PWA — Service Worker Pre-Cache

**User Story:** As a user, I want the full TILES app to work in Airplane Mode after the first load, so that I can scan and read documents anywhere without network access.

#### Acceptance Criteria

1. THE Service Worker (Serwist) SHALL pre-cache on first install: all Next.js route JS bundles, the `zxing-wasm` WASM binary, JetBrains Mono font files, all static assets under `/public`, and all demo sheet PNG/PDF/`.fiche` assets.
2. WHEN the app is opened with no network, THE Service Worker SHALL serve all assets from cache, allowing the full encode → scan → verify → read workflow without any network request.
3. THE PWA manifest (`public/manifest.webmanifest`) SHALL declare `name: "TILES"`, `short_name: "TILES"`, `display: "standalone"`, `start_url: "/reader"`, `background_color: "#0A0A0C"`, `theme_color: "#39FF14"`, and icons at 192px and 512px.
4. WHEN a new app version is available, THE Service Worker SHALL activate on the next navigation after the user closes all tabs.
5. THE app SHALL pass a Lighthouse PWA audit with all installability checks passing.

---

### Requirement 13: Codec Purity and Testability

**User Story:** As a developer, I want the codec implemented as a pure, side-effect-free module with injectable dependencies, so that it can be fully tested in Vitest without browser API mocking.

#### Acceptance Criteria

1. `src/lib/fiche-codec.ts` SHALL export only pure functions — no access to `window`, `document`, `localStorage`, `navigator`, or any browser global.
2. ALL cryptographic operations SHALL be passed as injectable function arguments: `sign(data: Uint8Array, privateKey: CryptoKey): Promise<Uint8Array>`, `verify(data: Uint8Array, signature: Uint8Array, publicKey: CryptoKey): Promise<boolean>`, `hash(data: Uint8Array): Promise<Uint8Array>`, and `importPublicKey(raw: Uint8Array): Promise<CryptoKey>`.
3. ALL compression operations SHALL be passed as injectable function arguments: `compress(data: Uint8Array): Uint8Array` and `decompress(data: Uint8Array): Uint8Array`.
4. THE Base45 encode/decode functions SHALL be exported as named functions and tested independently.
5. THE CRC16 function SHALL be exported as a named function and tested independently with known vectors.
6. ALL thrown error types (`ChunkCorruptError`, `ChunkLimitExceededError`, `ChunkMixedError`, `ManifestVersionError`, `ManifestTypeError`, `PageFormatError`, `ManifestEmptyPagesError`, `ManifestShapeError`, `PayloadTooLargeError`, `DecompressError`, `ManifestParseError`, `IssuerKeyError`, `SignatureError`, `FicheFileError`) SHALL be exported classes extending `Error` with a `code: string` property.
7. THE `CryptoOps` interface SHALL include an injected `hash(data: Uint8Array): Promise<Uint8Array>` function so SHA-256 is a testable dependency and the codec never reaches for a global at runtime.
8. THE `DecodeResult` type SHALL be a discriminated union of `verified`, `anonymous`, `tampered`, and `incomplete` states, not a boolean-plus-optional-fields shape.

---

### Requirement 14: Self-Contained Issuer Verification and Trust States

**User Story:** As a reader, I want a scanned fiche to prove its own integrity without a separately loaded key, and I want to know whether I trust the issuer, so that I can read offline without confusing "not tampered" with "identity confirmed".

**Priority:** P0

#### Acceptance Criteria

1. THE signed payload SHALL include the 32-byte raw Ed25519 issuer public key before the signature; a decoder SHALL verify the signature using only bytes carried by the fiche.
2. WHEN the signature is valid and the issuer key is not in the local pin store, THE Viewer SHALL display `SIG OK · SELF-SIGNED` in amber or phosphor, plus the 16-hex issuer fingerprint.
3. WHEN the issuer fingerprint matches a locally pinned issuer, THE Viewer SHALL display `SIG OK · PINNED` in phosphor and the pinned label.
4. WHEN the user pins an issuer, THE app SHALL store `{ fingerprint, label, pinnedAt }` in local persistence; no network call is permitted.
5. WHEN the embedded issuer key is changed by even one byte, verification SHALL fail and the Viewer SHALL display `SIGNATURE MISMATCH` in crimson with no page content.
6. THE Viewer SHALL display the issuer fingerprint and full document hash in the telemetry panel for manual comparison.
7. THE app SHALL NOT label a self-signed fiche as `VERIFIED` without the `SELF-SIGNED` qualifier. "Verified" alone is reserved for a pinned issuer.
8. THE Studio SHALL print the issuer fingerprint in the sheet header and offer a `.pub` export of the raw public key.

---

### Requirement 15: Landing Page and Hero Virtual Reader

**User Story:** As a judge or first-time visitor, I want to understand the idea and test the decode loop in under 10 seconds, so that I can evaluate the product without creating a document first.

**Priority:** P0

#### Acceptance Criteria

1. THE landing page SHALL open with a three-beat archival story: 1974 (microfiche shrank libraries), 2026 (cloud links rot), now (point a camera, bring the archive back to physical space).
2. THE landing page SHALL show a marquee of at least four stylised demo fiche cards: an indie zine, a signed medical dossier, a field manual, and an archive.
3. THE landing page SHALL embed a Virtual Reader dropzone that accepts a fiche PNG by drag-and-drop, file picker, or keyboard activation.
4. WHEN a demo card or PNG is dropped, THE landing page SHALL decode it locally and display telemetry before booting the renderer: `INK → RAW`, `FRAMES n/n`, trust state, and `0 NETWORK REQUESTS`.
5. THE decode-and-boot transition SHALL complete in under 500 ms for a 12-tile A6 sheet on a mid-range phone, excluding renderer paint.
6. THE landing page SHALL link prominently to `/studio` and `/reader`.
7. THE landing page SHALL be usable with no network after the first visit; all demo assets, fonts, and WASM SHALL be pre-cached.
8. THE landing page SHALL NOT autoplay audio and SHALL respect `prefers-reduced-motion` for the marquee.
9. WHEN decoding completes, THE Reader SHALL play a short binary-to-text decompression wipe before rendering the document; under `prefers-reduced-motion` it SHALL render immediately.

---

### Requirement 16: Sheet Capacity, Pagination, and Optical Stream

**User Story:** As a publisher, I want to know exactly how many sheets my document needs and how to transmit payloads that exceed one sheet, so that I never ship a truncated fiche.

**Priority:** P0 for single-sheet A6/A4 and print calibration; P1 for multi-sheet pagination; P2 for animated stream

#### Acceptance Criteria

1. THE Studio SHALL support **A6 (1 QR per card)** and **A4 (up to 24 frames per contact sheet)** portrait formats.
2. (P1 multi-card) THE Studio SHALL display the plan from `getSheetPlan` and label every card/sheet `CARD n/N` or `SHEET n/N`.
3. (P1 multi-sheet) WHEN a fiche spans multiple sheets, THE scanner SHALL collect chunks across all sheets in any order and decode once `TotalFrames` is reached.
4. WHEN the last sheet has empty cells, THE SheetCanvas SHALL render them as `[NO FRAME]` registration cells; it SHALL NOT duplicate a QR payload.
5. WHEN `totalFrames > 24` and Optical Stream is not implemented, THE Studio SHALL block export with a clear `[ERR] PAYLOAD EXCEEDS ONE SHEET` message and suggest reducing content or enabling stream mode. It SHALL NOT silently truncate.
6. WHEN Optical Stream is implemented, THE player SHALL flash indexed frames at 5–10 FPS in one viewport, loop continuously, and include `FicheID`, `FrameIndex`, and `TotalFrames` in every frame.
7. THE stream receiver SHALL accept frames in any order, deduplicate by `FrameIndex`, and display `TILES: n / N` until complete.
8. THE Studio SHALL provide a print calibration check: at least one real A6 sheet printed at 100% and scanned successfully before the demo is recorded.
9. THE PDF export SHALL paginate one sheet per page at full bleed and preserve 300 DPI raster quality.
10. THE stream SHALL respect the 255-frame ceiling (≈212 KB signed payload). A payload that exceeds it SHALL be rejected or split into multiple fiches, never truncated.

---

### Requirement 17: Utility Renderer Depth

**User Story:** As a reader, I want each fiche type to use its medium properly, so that a zine feels like a zine, a manual is searchable, and an archive is inspectable.

**Priority:** P0 for basic renderers; P1 for the depth features marked below

#### Acceptance Criteria

1. **Micro-Zine:** THE Viewer SHALL render Markdown pages with a two-column serif layout, page borders, and pull quotes; P1: a microfiche lens zoom/pan control.
2. **Micro-Zine:** THE Viewer SHALL support inline sanitized SVG and a Web Audio synth player for `midi` pages; the synth is P2, but `midi` SHALL be reserved in `PageFormat`.
3. **Offline Dossier:** THE Viewer SHALL render structured text/JSON as a credential record with a prominent trust seal, issuer fingerprint, doc hash, and print action.
4. **Field Manual:** THE Viewer SHALL provide a chapter index and instant client-side full-text search across all pages, with match highlighting and jump-to-page.
5. **Field Manual:** THE Viewer SHALL offer a high-contrast reading mode that keeps the phosphor/amber palette but raises text contrast.
6. **100-Year Archive:** THE Viewer SHALL build a file tree from page IDs/paths, preview a selected file, and download individual files locally as Blobs.
7. **100-Year Archive:** THE Viewer SHALL sanitize export paths and reject traversal, absolute paths, and control characters.
8. ALL renderers SHALL provide previous/next page navigation, a jump-to-page-id selector, keyboard arrow support, and visible focus states.
9. ALL renderers SHALL render `md` via a sanitized Markdown renderer, `svg` as sanitized inline SVG, `json` as highlighted `<pre>`, `text` as `<pre>`, and `midi` only through the synth path.
10. THE Viewer SHALL route by `manifest.type` and SHALL NOT allow a page to choose an arbitrary renderer or inject HTML.

---

### Requirement 18: Untrusted Content Security

**User Story:** As a reader, I want scanning a malicious fiche to be harmless, so that a QR code cannot steal my signing key or execute code in my reader.

**Priority:** P0

#### Acceptance Criteria

1. THE app SHALL treat every manifest, page body, SVG, Markdown document, and filename as untrusted input, including signed fiches.
2. THE Markdown renderer SHALL disable raw HTML or sanitize its output with DOMPurify before insertion; `<script>`, `<iframe>`, `<object>`, `<embed>`, `on*` attributes, and `javascript:` URLs SHALL be removed.
3. THE SVG renderer SHALL sanitize with an SVG-safe profile and remove scripts, event handlers, external references, `<foreignObject>`, and `javascript:` URLs. If sanitization cannot be guaranteed, it SHALL show the source in a `<pre>`.
4. THE app SHALL NOT use `eval`, `new Function`, `document.write`, or unsanitized `innerHTML` anywhere in the render path.
5. THE app SHALL enforce `payloadBytes ≤ 2 MB`, `decompressedBytes ≤ 10 MB`, `pages ≤ 255`, and `page.body ≤ 1 MB` before allocation and return a typed error on violation.
6. THE app SHALL apply a restrictive CSP consistent with a static export: `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `connect-src 'self'` (same-origin WASM/assets only), `img-src 'self' data: blob:`, `style-src 'self' 'unsafe-inline'`, `worker-src 'self' blob:`.
7. THE app SHALL never log, transmit, or embed the private key in a fiche, URL, or analytics event.
8. THE app SHALL open external links with `rel="noopener noreferrer"` and SHALL NOT prefetch or auto-fetch remote content from a rendered page.
9. THE test suite SHALL include malicious Markdown, malicious SVG, and path-traversal archive fixtures that assert sanitization/blocking.

---

### Requirement 19: Decode State and Error Taxonomy

**User Story:** As a reader, I want the app to distinguish "still scanning" from "tampered", so that an incomplete scan never accuses a valid document of forgery.

**Priority:** P0

#### Acceptance Criteria

1. `DecodeResult` SHALL be a discriminated union: `{ status: 'verified', trust, manifest, ... }`, `{ status: 'anonymous', manifest, ... }`, `{ status: 'tampered', reason }`, and `{ status: 'incomplete', collected, total }`.
2. WHEN `collected < total`, THE Reader SHALL show frame progress `TILES: n / N` and SHALL NOT show the tamper screen.
3. WHEN `status === 'tampered'`, THE Viewer SHALL show `INTEGRITY FAILURE — SIGNATURE MISMATCH` and SHALL NOT render page content.
4. WHEN `status === 'anonymous'`, THE Viewer SHALL show `UNVERIFIED — NO PUBKEY` and MAY render content.
5. WHEN a typed codec error is thrown, THE UI SHALL map it to a readable `[ERR]` message and SHALL NOT leak a stack trace or raw binary.
6. THE Reader state machine SHALL be `idle → scanning → decoding → viewing | error`, with an explicit `incomplete` progress state during scanning.

---

### Requirement 20: Accessibility, Performance, and Offline Telemetry

**User Story:** As a user on a phone in a blackout, I want the reader to be fast, legible, and operable without a mouse, so that I can actually use it when it matters.

**Priority:** P1

#### Acceptance Criteria

1. THE app SHALL meet WCAG 2.1 AA contrast for body text and controls in both normal and high-contrast reading modes.
2. ALL interactive controls SHALL meet the 48×48 px touch-target minimum and have visible keyboard focus.
3. THE app SHALL respect `prefers-reduced-motion`: CRT flicker, marquee, lens animations, and frame-lock flashes SHALL reduce to static states.
4. THE Reader SHALL expose frame progress and trust state to assistive technology via `role="status"` and `aria-live="polite"`.
5. Audio clicks SHALL be muted by default and SHALL have a persistent mute/unmute control.
6. THE landing page decode telemetry SHALL report actual byte counts and `0 NETWORK REQUESTS`, not hard-coded numbers.
7. THE app SHALL avoid layout shift when fonts and demo cards load; font files are bundled and preloaded.
8. THE app SHALL function in Airplane Mode after first load, and the test plan SHALL include a real-device offline run.

---

### Requirement 21: `.fiche` Container File

**User Story:** As an archivist, I want a single binary `.fiche` file I can store or transfer without QR tiles, so that the same payload can be kept in a filesystem or read directly by the app.

**Priority:** P1

#### Acceptance Criteria

1. THE `.fiche` file format SHALL begin with the ASCII magic `FICHE1`, followed by a 1-byte format version, a 4-byte big-endian payload length, and the signed payload bytes.
2. THE file SHALL contain exactly the same signed payload used for QR chunking; a `.fiche` and its printed sheet SHALL decode to the same manifest and trust state.
3. THE Studio SHALL export a `.fiche` download alongside PNG/PDF.
4. THE Reader SHALL import a `.fiche` file via file picker or drag-and-drop and decode it without a camera.
5. THE container SHALL reject a bad magic, unsupported version, truncated payload, or declared length mismatch with a typed `FicheFileError`.
6. THE container SHALL NOT contain executable content or any field that is not covered by the signature.

---

### Requirement 22: Property-Based Testing — Reassembly and Issuer Safety (P4–P6)

**User Story:** As a developer, I want automated proofs that duplicate tiles, partial scans, and issuer-key changes cannot produce a false success, so that the reader's trust states are provably safe.

**Priority:** P0

#### Acceptance Criteria

1. THE test suite SHALL implement **P4 — Duplicate Idempotence**: `∀ chunk array C produced by encode(m): decode(C ∪ duplicates(C)) ≡ decode(C)`. A duplicate `FrameIndex` SHALL NOT change `collected`, the manifest, or the trust state.
2. THE test suite SHALL implement **P5 — Incomplete Safety**: for any proper subset `S ⊂ C`, `decode(S).status === 'incomplete'`; it SHALL NOT be `tampered`, `verified`, or `anonymous`, and it SHALL NOT contain manifest data.
3. THE test suite SHALL implement **P6 — Issuer-Key Tamper**: for any single-byte flip in the 32-byte issuer key, `decode(rechunk(flip_byte(payload, i, f))).status === 'tampered'`; it SHALL NOT return `verified`.
4. P4 and P5 SHALL run a minimum of 100 examples; P6 SHALL run a minimum of 200 examples.
5. P4–P6 SHALL use injected `sign`, `verify`, and `hash` test doubles and SHALL run deterministically in Vitest's Node environment.
6. A re-signed fiche with a different issuer key SHALL decode as `self-signed` with the new fingerprint, never as `pinned` for the old key.
