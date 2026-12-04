# Requirements Document

> **STATUS: SUPERSEDED (2026-12-01).** This is the early requirements draft. Do not implement from this file. The active spec is `.kiro/specs/tiles-engine/`. Kept only for history.

## Introduction

TILES is a mobile-first Progressive Web App that encodes multi-page documents into tiled QR grids (`.fiche` format) which can be printed, shared, and scanned with zero network connectivity. Each document is compressed with Deflate, cryptographically signed with Ed25519, chunked across a grid of QR codes, and reconstructed entirely in-browser. The system functions identically in Airplane Mode — no servers, no URLs, no link rot.

The app supports two primary workflows: **publishing** (a user encodes a document into a printable or exportable TILES sheet) and **reading** (a user scans a TILES sheet with their camera and reads the verified, decompressed content).

## Glossary

- **TILES**: The application; also the name of the optical format using tiled QR codes.
- **Fiche**: A single encoded document artifact — the grid of QR tiles plus its manifest. Stored with the `.fiche` extension when exported as binary.
- **Manifest**: The JSON structure describing a document's metadata and pages.
- **Tile**: A single QR code representing one chunk of the encoded payload.
- **Sheet**: The full N×M grid of tiles that together encode one complete Fiche document.
- **Chunk**: One fragment of the Base64url-encoded compressed payload assigned to one Tile.
- **Chunk Header**: A human-readable prefix embedded in every Tile: `FICHE/v1/{total}/{index}/{doc_hash}`.
- **Doc Hash**: A SHA-256 hex digest of the compressed, signed payload, used for chunk assembly integrity.
- **Codec**: The pure TypeScript module (`src/lib/fiche-codec.ts`) implementing the full encode/decode pipeline.
- **Keypair**: An Ed25519 public/private key pair generated in-browser and persisted in `localStorage`.
- **Signature**: An Ed25519 digital signature over the compressed payload bytes.
- **Service Worker**: The background script that pre-caches the full app shell for offline use.
- **PWA**: Progressive Web App — a web application installable on mobile and desktop with offline support.
- **ZXing**: The WebAssembly barcode decoder (`zxing-wasm`) used to detect and read QR tiles from camera frames.
- **fflate**: The JavaScript Deflate compression library used for client-side compression.
- **jsPDF**: The client-side PDF generation library used for print-ready export.
- **Page**: One logical content unit within a Manifest, with a format (`md`, `svg`, `json`, or `text`) and a body string.
- **Fiche Type**: The document classification — one of `zine`, `dossier`, `manual`, or `archive`.
- **Viewer**: The in-app component that renders decoded Pages for reading.
- **Scanner**: The in-app component that uses the device camera and ZXing to detect and decode Tiles.
- **Publisher**: The in-app component through which a user authors and encodes a Fiche.

---

## Requirements

### Requirement 1: Fiche Manifest Schema

**User Story:** As a publisher, I want a well-defined document structure, so that any TILES-compatible reader can understand the content I encode.

#### Acceptance Criteria

1. THE Codec SHALL define the Manifest schema with a version field `v` (integer), a `type` field (one of `zine`, `dossier`, `manual`, or `archive`), a `meta` object containing `title` (string), `author` (string), and `created` (ISO-8601 timestamp string), and a `pages` array.
2. THE Codec SHALL define each Page as an object with an `id` string, a `format` field (one of `md`, `svg`, `json`, or `text`), and a `body` string.
3. WHEN a Manifest is constructed with a `v` value other than `1`, THE Codec SHALL reject it with a descriptive validation error.
4. WHEN a Manifest is constructed with a `type` value not in the allowed set, THE Codec SHALL reject it with a descriptive validation error.
5. WHEN a Manifest is constructed with a Page whose `format` is not in the allowed set, THE Codec SHALL reject it with a descriptive validation error.
6. THE Codec SHALL enforce that the `pages` array contains at least one Page.

---

### Requirement 2: Encoding Pipeline

**User Story:** As a publisher, I want my document encoded into a verifiable, compressed, chunked tile grid, so that the encoded artifact is self-contained and tamper-evident.

#### Acceptance Criteria

1. WHEN a valid Manifest is provided to the encode function, THE Codec SHALL serialize it to JSON, compress the JSON bytes using fflate Deflate, sign the compressed bytes using the provided Ed25519 private key, Base64url-encode the concatenation of the signature and compressed bytes, and return the encoded string.
2. WHEN the encode function is called, THE Codec SHALL compute a SHA-256 Doc Hash over the compressed signed payload bytes.
3. WHEN the encode function is called, THE Codec SHALL split the Base64url string into Chunks of a configurable maximum byte size (defaulting to a size compatible with QR code version 40 at error correction level M).
4. WHEN the encode function produces Chunks, THE Codec SHALL prepend each Chunk with the header `FICHE/v1/{total_chunks}/{chunk_index}/{doc_hash}` where `chunk_index` is zero-based.
5. THE Codec SHALL produce Chunks in deterministic order such that the same input always produces the same Chunk sequence.
6. THE Codec SHALL expose the total Chunk count, the grid dimensions (N columns × M rows), and each Chunk string as part of the encode result.

---

### Requirement 3: Decoding Pipeline

**User Story:** As a reader, I want to scan a TILES sheet and have the document reconstructed, verified, and displayed, so that I can read the content with confidence it has not been tampered with.

#### Acceptance Criteria

1. WHEN a complete set of Chunk strings is provided to the decode function, THE Codec SHALL parse the Chunk Header from each Chunk to extract `total_chunks`, `chunk_index`, and `doc_hash`.
2. WHEN all expected Chunks are present and their Doc Hash values are consistent, THE Codec SHALL reassemble the Base64url payload in `chunk_index` order, Base64url-decode it, separate the Ed25519 signature bytes from the compressed payload bytes, verify the signature against the provided public key, and decompress the payload using fflate inflate.
3. WHEN signature verification succeeds, THE Codec SHALL parse the decompressed bytes as JSON and return the Manifest.
4. WHEN signature verification fails, THE Codec SHALL return a structured error indicating tamper detection and SHALL NOT return any Manifest data.
5. WHEN Chunks are provided with inconsistent Doc Hash values across the set, THE Codec SHALL return a structured error indicating a corrupt or mixed sheet.
6. WHEN Chunks are provided and the reassembled payload Doc Hash does not match the header-declared Doc Hash, THE Codec SHALL return a structured error.
7. THE Codec SHALL accept Chunks supplied in any order and assemble them correctly by `chunk_index`.

---

### Requirement 4: Round-Trip Determinism

**User Story:** As a developer, I want encode then decode to reproduce the original Manifest exactly, so that I can trust the codec is lossless and correct.

#### Acceptance Criteria

1. FOR ALL valid Manifest objects, encoding then decoding with the matching Keypair SHALL produce a Manifest that is structurally and semantically equivalent to the original input.
2. THE Codec SHALL produce identical Chunk sequences when encoding the same Manifest with the same Keypair on repeated calls (deterministic encoding).
3. THE Codec SHALL correctly decode Chunks provided in shuffled order, returning the same Manifest as when Chunks are provided in natural order.

---

### Requirement 5: Keypair Management

**User Story:** As a publisher, I want to generate and persist an Ed25519 keypair in my browser, so that I can sign documents and readers can verify my identity offline.

#### Acceptance Criteria

1. WHEN a user requests keypair generation, THE Publisher SHALL generate an Ed25519 keypair using the native Browser Web Crypto API.
2. WHEN a Keypair is generated, THE Publisher SHALL export and persist the private key and public key as JWK strings in `localStorage` under stable, versioned keys.
3. WHEN a user returns to the app with an existing Keypair in `localStorage`, THE Publisher SHALL load the persisted Keypair without regenerating.
4. WHEN a user requests Keypair export, THE Publisher SHALL offer the public key as a downloadable text string suitable for sharing with readers.
5. WHEN `localStorage` is unavailable or access is denied, THE Publisher SHALL surface a descriptive error and SHALL NOT silently lose key material.

---

### Requirement 6: QR Tile Rendering

**User Story:** As a publisher, I want each Chunk rendered as a high-density QR code on a printable sheet, so that the full document can be physically reproduced and distributed.

#### Acceptance Criteria

1. WHEN encoding is complete, THE Publisher SHALL render each Chunk as an individual QR code on an HTML5 Canvas element using the `qrcode` library.
2. THE Publisher SHALL display all Tiles in a grid layout, ordered left-to-right, top-to-bottom, matching the natural Chunk order.
3. THE Publisher SHALL label each Tile with its `chunk_index` (human-readable as 1-of-N) and the Fiche title.
4. WHEN the user requests PDF export, THE Publisher SHALL use jsPDF to compose all Tile canvases into a single print-ready PDF with one Sheet per page, optimized for A4 and US Letter paper sizes.
5. THE Publisher SHALL display the grid dimensions (columns × rows) and total Tile count to the user before export.

---

### Requirement 7: Camera Scanning

**User Story:** As a reader, I want to point my phone camera at a TILES sheet and have the app automatically detect and collect all tiles, so that I can reconstruct the document without manual input.

#### Acceptance Criteria

1. WHEN the Scanner is opened, THE Scanner SHALL request camera access from the browser and render a live video feed.
2. WHEN a live video frame is available, THE Scanner SHALL pass the frame to zxing-wasm and attempt to detect one or more QR codes.
3. WHEN a detected QR code payload begins with `FICHE/v1/`, THE Scanner SHALL extract the Chunk Header and payload, record the Chunk, and visually indicate the tile has been captured.
4. WHEN a Chunk with a previously captured `chunk_index` is detected again, THE Scanner SHALL deduplicate it without counting it twice.
5. THE Scanner SHALL display a progress indicator showing how many distinct Chunks have been captured out of the total declared in the Chunk Header.
6. WHEN all Chunks for a document have been captured, THE Scanner SHALL automatically invoke the decode function and transition to the Viewer.
7. IF camera access is denied, THEN THE Scanner SHALL display a descriptive error and offer a manual text-paste fallback for Chunk input.

---

### Requirement 8: Document Viewer

**User Story:** As a reader, I want to browse the decoded document pages in a readable format, so that I can consume the content on my device.

#### Acceptance Criteria

1. WHEN a Manifest is successfully decoded, THE Viewer SHALL display the document title, author, creation date, Fiche type, and total page count.
2. WHEN a Page with format `md` is selected, THE Viewer SHALL render the body as formatted Markdown.
3. WHEN a Page with format `svg` is selected, THE Viewer SHALL render the body as inline SVG.
4. WHEN a Page with format `json` is selected, THE Viewer SHALL render the body as syntax-highlighted JSON.
5. WHEN a Page with format `text` is selected, THE Viewer SHALL render the body as preformatted plain text.
6. THE Viewer SHALL provide navigation controls to move between Pages sequentially and to jump to a Page by its `id`.
7. WHEN decoding failed due to tamper detection, THE Viewer SHALL display a prominent tamper-detected warning and SHALL NOT render any Page content.
8. WHEN decoding failed for any other reason, THE Viewer SHALL display a descriptive error message indicating the failure cause.

---

### Requirement 9: Offline PWA Shell

**User Story:** As a user, I want the full TILES app to work in Airplane Mode after the first load, so that I can scan and read documents anywhere without network access.

#### Acceptance Criteria

1. THE Service_Worker SHALL pre-cache the full app shell including all Next.js route bundles, WASM binaries (zxing-wasm), fonts, and static assets on first install.
2. WHEN the app is opened with no network connection, THE Service_Worker SHALL serve the cached app shell and all required assets, allowing the full encode, scan, and read workflows to complete without any network request.
3. WHEN a new version of the app is deployed, THE Service_Worker SHALL update the cache on the next visit with an active network connection.
4. THE PWA SHALL declare a Web App Manifest with a name, short name, icons, `display: standalone`, and `start_url` enabling installation on iOS and Android home screens.
5. WHEN installed as a PWA on a mobile device, THE PWA SHALL function identically to the browser experience with no features degraded by the installed context.

---

### Requirement 10: Compression Behavior

**User Story:** As a publisher, I want text-heavy documents compressed before encoding, so that fewer QR tiles are needed and the sheet fits on fewer printed pages.

#### Acceptance Criteria

1. WHEN encoding a Manifest whose serialized JSON is 1 KB or larger, THE Codec SHALL compress the JSON using fflate Deflate before signing and chunking.
2. WHEN encoding a Manifest, THE Codec SHALL achieve a compressed size no greater than 30% of the original JSON byte length for inputs consisting primarily of ASCII text (the complement of the stated 70–85% reduction goal).
3. WHEN decoding, THE Codec SHALL correctly inflate payloads regardless of the original uncompressed size.
4. WHEN the compressed payload is larger than the uncompressed payload (pathological inputs), THE Codec SHALL still use the compressed form to maintain a uniform decode pipeline.

---

### Requirement 11: Tamper Detection and Verification UI

**User Story:** As a reader, I want clear visual feedback on whether a document's signature is valid, so that I know I can trust the content.

#### Acceptance Criteria

1. WHEN a document is decoded and signature verification succeeds, THE Viewer SHALL display a verified badge showing the signer's public key (truncated to the first 16 characters) and the verification timestamp.
2. WHEN a document is decoded and signature verification fails, THE Viewer SHALL display a prominent red tamper-detected warning before any content is shown.
3. WHEN a document is decoded without an attached public key for verification (anonymous publish), THE Viewer SHALL display an unverified badge indicating the signature could not be checked, and SHALL still render Page content.
4. THE Viewer SHALL display the Doc Hash of the decoded document so that users can manually compare against a known-good hash.

---

### Requirement 12: Publisher Authoring Interface

**User Story:** As a publisher, I want a simple interface to compose a multi-page document and configure its metadata, so that I can create a Fiche without writing raw JSON.

#### Acceptance Criteria

1. THE Publisher SHALL provide form fields for the document title, author name, and Fiche type selector (zine, dossier, manual, archive).
2. THE Publisher SHALL allow adding, removing, and reordering Pages, each with a format selector and a body text area.
3. WHEN the user submits the authoring form, THE Publisher SHALL validate that all required Manifest fields are populated before invoking the encode function.
4. WHEN the user submits the authoring form with invalid or missing fields, THE Publisher SHALL highlight each invalid field with a descriptive inline error message.
5. THE Publisher SHALL display a live tile count estimate that updates as the user types, based on the current content length and the target Chunk size.

---

### Requirement 13: Codec Unit Testability

**User Story:** As a developer, I want the Codec implemented as a pure, side-effect-free TypeScript module, so that it can be fully tested with Vitest without mocking browser APIs.

#### Acceptance Criteria

1. THE Codec SHALL expose all encode and decode operations as pure functions accepting and returning plain TypeScript types, with no direct access to `window`, `document`, `localStorage`, or `navigator`.
2. THE Codec SHALL accept the compression function and the cryptographic sign/verify functions as injectable dependencies, enabling test doubles in unit tests.
3. WHEN tested with Vitest, THE Codec SHALL pass round-trip tests for all four Page formats (`md`, `svg`, `json`, `text`).
4. WHEN tested with Vitest, THE Codec SHALL pass tamper-detection tests confirming that mutating any byte of the payload causes signature verification to fail.
5. WHEN tested with Vitest, THE Codec SHALL pass chunk-ordering tests confirming that supplying Chunks in reverse order produces the same decoded Manifest as natural order.
```
