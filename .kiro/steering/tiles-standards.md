# TILES — Engineering Standards

These standards extend `tiles-architecture.md` with deeper implementation contracts. Both files are always active.

---

## 1. Zero-Server Core

All encode, decode, compress, sign, and verify flows MUST run 100% client-side with no network dependency.

- No Next.js API routes or Edge Functions for codec/crypto/compression.
- No external CDN font loads at runtime — JetBrains Mono must be bundled and pre-cached by the Service Worker.
- No third-party analytics, telemetry beacons, or error-reporting services that require a network call.
- `output: 'export'` in `next.config.ts` — the build produces a static site with zero server runtime.
- WASM binaries (`zxing-wasm`) and all fonts must appear in the Service Worker's pre-cache manifest.

---

## 2. Binary Codec Integrity — 6-Byte Chunk Header

Every QR tile payload MUST begin with this exact 6-byte binary header before the Base45-encoded body:

```
[ FicheID(2B) | FrameIndex(1B) | TotalFrames(1B) | CRC16(2B) ]
```

| Field        | Size | Encoding  | Description                                     |
|--------------|------|-----------|-------------------------------------------------|
| FicheID      | 2 B  | uint16 BE | First 2 bytes of SHA-256 of the full signed payload |
| FrameIndex   | 1 B  | uint8     | 0-based index of this chunk (0–254 max)         |
| TotalFrames  | 1 B  | uint8     | Total number of chunks for this document        |
| CRC16        | 2 B  | uint16 BE | CRC-16/CCITT-FALSE over [FicheID + FrameIndex + TotalFrames + chunk_body_bytes] |

### Rules
- Out-of-order reassembly: a decoder MUST accept chunks in any permutation and use `FrameIndex` to reconstruct order.
- CRC16 validation: a failed CRC MUST throw `ChunkCorruptError` and MUST NOT silently continue.
- Single-byte tamper sensitivity: flipping any single bit in the issuer key, signature, or compressed payload bytes MUST cause verification to fail, returning `status: 'tampered'`. No partial content is ever surfaced on failure.
- The 6-byte header format is frozen at v1. Any change requires an explicit format version bump and a migration note in the active spec.

### Encoding Stack (in order)
1. Serialize Manifest → UTF-8 JSON
2. Deflate-compress with `fflate` (target ≤30% of original byte length for ASCII text)
3. Sign compressed bytes with Ed25519 private key (Web Crypto API) → 64-byte signature
4. Build the self-contained payload: `[ issuerPubKey(32B) | signature(64B) | compressedBytes ]`
5. Prepend the 6-byte binary header to each payload slice
6. Encode chunk (header + body) with Base45 for QR density, or Base64url as fallback
7. Render each encoded chunk as a QR code (error correction level M)

Anonymous publishing uses an all-zero 32-byte issuer key and an all-zero 64-byte signature. A fiche with a non-zero issuer key but an all-zero signature is invalid.

### Decoding Stack (in order)
1. Decode Base45/Base64url from each scanned QR tile
2. Extract and validate 6-byte header (CRC16 check, `FrameIndex < TotalFrames`, consistent `TotalFrames`)
3. Collect chunks; deduplicate by FrameIndex
4. If fewer than TotalFrames chunks are present, return `{ status: 'incomplete', collected, total }` — never label it tampered
5. When TotalFrames chunks are collected, sort by FrameIndex and concatenate bodies
6. Recompute `FicheID` and compare with the chunk headers; mismatch → `{ status: 'tampered', reason: 'FICHE_ID' }`
7. Extract `issuerPubKey`, `signature`, `compressedBytes`
8. If issuer key is all-zero and signature is all-zero: inflate → parse → return `{ status: 'anonymous', manifest }`
9. Otherwise import the issuer key and Ed25519-verify the signature over the compressed bytes
10. On verify success: inflate → parse → return `{ status: 'verified', trust: 'self-signed' | 'pinned', manifest, issuerFingerprint }`
11. On verify failure: return `{ status: 'tampered', reason }` — NEVER return Manifest data

### Trust states

| State | Meaning | UI |
|---|---|---|
| `pinned` | Signature valid and issuer key matches a locally pinned fingerprint | `SIG OK · PINNED` in phosphor |
| `self-signed` | Signature valid with the embedded issuer key, but key is not pinned | `SIG OK · SELF-SIGNED` in amber/phosphor |
| `anonymous` | No issuer key or signature | `UNVERIFIED — NO PUBKEY` in amber |
| `tampered` | CRC, signature, or payload consistency failure | `TAMPER DETECTED` in crimson; no content |
| `incomplete` | Not all chunks collected yet | `FRAMES 007 / 024`; never an error |

A self-signed fiche proves the bytes have not changed since the issuer signed them. It does **not** prove the issuer is who they claim to be. Never label self-signed content as `VERIFIED` without the `SELF-SIGNED` qualifier.

---

## 3. Property-Based Testing (PBT) Contract

PBT is first-class. Every codec change must keep these three `fast-check` + Vitest properties green:

### P1 — Round-Trip Invariance
```
∀ valid Manifest m: decode(encode(m, keypair)) ≡ { status: 'verified', trust: 'self-signed', manifest: m }
```
Arbitraries: random titles, authors, 1–8 pages, mixed formats (md/svg/json/text), all Fiche types.

### P2 — Order Independence
```
∀ chunk array C produced by encode(m): decode(shuffle(C), pubkey) ≡ decode(C, pubkey)
```
Arbitraries: all permutations of C for small N; random shuffles for N > 8.

### P3 — Tamper Sensitivity
```
∀ payload bytes B, ∀ byte index i, ∀ flip mask f ≠ 0:
  decode(rechunk(flip_byte(B, i, f))).status === 'tampered'
```
Arbitraries: random byte positions, random flip masks; must hold for the issuer-key region, signature region, and compressed-body region alike. No tampered input may return a manifest or a success state.

### P4 — Duplicate Idempotence
```
∀ chunk array C produced by encode(m):
  decode(C ∪ duplicates(C)) ≡ decode(C)
```
A repeated tile must never change the collected count, the decoded manifest, or the trust state.

### P5 — Incomplete Safety
```
∀ proper prefix/subset S ⊂ C: decode(S).status === 'incomplete'
```
An incomplete scan must be distinguishable from a tampered fiche and must never surface partial manifest data or a `tampered` warning.

### P6 — Issuer-Key Tamper
```
∀ signed fiche f, ∀ byte i in issuerPubKey(32B), ∀ flip f ≠ 0:
  decode(rechunk(flip_byte(f.payload, i, f))).status === 'tampered'
```
Changing the embedded issuer key must fail verification. Re-signing with a different key is a different fiche and must show a different fingerprint, not a false `pinned` state.

Properties live in `src/lib/__tests__/fiche-codec.property.test.ts`. They run in CI and on every save of `src/lib/fiche-codec.ts`, `src/lib/crypto-utils.ts`, `src/lib/keypair-store.ts`, or `src/lib/fiche-file.ts`.

---

## 3.1 Sheet Capacity and Pagination

- **A6 card:** 1 QR per card (portrait, 105×148 mm). A larger document is a `CARD n/N` issue.
- **A4 contact sheet:** up to 24 QR frames on one portrait sheet (210×297 mm).
- `getSheetPlan(sheetSize, totalFrames)` is the single pagination source. A 30-frame fiche is 30 A6 cards or two A4 contact sheets, not one oversized sheet.
- Every card metadata line includes the frame range and `CARD n/N` (A6) or `SHEET n/N` (A4), plus title, type, and FicheID.
- A4 empty cells in the last sheet are rendered as registration cells; never fabricate or duplicate a QR payload to fill the grid.
- The scanner collects chunks across cards/sheets in any order. Physical boundaries are not part of the wire format; only `FrameIndex` and `TotalFrames` matter.
- The codec ceiling is 255 frames. The Studio must never silently truncate; multi-card PNG and PDF export are required.
- A6 is always 1×1. A4 uses a compact grid based on the page's frame count, up to 4×6. The codec does not own print pagination.

## 3.2 Untrusted Content and Export Safety

- `marked` (or equivalent) output MUST be sanitized with DOMPurify before insertion. Raw HTML in Markdown is disabled by default.
- SVG pages MUST be parsed and sanitized before inline rendering. Remove scripts, event handlers, external references, `<foreignObject>`, and `javascript:` URLs. If a safe render cannot be guaranteed, show the SVG source in a `<pre>` instead.
- Enforce hard limits before allocating: `payloadBytes ≤ 2 MB`, `decompressedBytes ≤ 10 MB`, `pages ≤ 255`, `page.body ≤ 1 MB`, `title/author ≤ 256 chars`. Exceeding a limit returns a typed `PayloadTooLargeError`, not an unbounded allocation.
- Archive filenames are display-only. Map page IDs to safe slugs; reject `..`, `/`, `\`, NUL, leading dots, and absolute paths. Downloaded files are generated from a Blob, never from a filesystem path.
- No `eval`, `new Function`, `document.write`, or unsanitized `innerHTML`. No remote image/font/script fetch from rendered content.
- External links in Markdown are rendered as inert text plus a copy action when offline; if clickable, they use `rel="noopener noreferrer"` and are never prefetched.

## 3.3 Print Calibration

The PRD's "1×1 inch, Version 20 QR" combination is a hypothesis, not a guarantee. At 300 DPI a 1-inch tile is 300 px; a Version 20 symbol has 97 modules plus a 4-module quiet zone (105 modules), giving only ~2.9 px per module. That is below a comfortable print-scan margin.

- Target **≥ 4 px per module at 300 DPI** (≥ 420 px per tile) or print at 600 DPI.
- Validate with a real phone camera on a printed A6 sheet at 100% scale before freezing tile size, QR version, error-correction level, and chunk body size.
- If 4 px/module cannot fit the chosen sheet, reduce QR version / chunk body size or move to A4. Do not "fix" it by shrinking the quiet zone.
- Record the calibration result in `design.md` and the demo script.

## 4. Industrial Catalogue UI Contract

### Colour Tokens (Tailwind CSS config)
```js
colors: {
  paper:    '#ECECEA',   // light page background
  surface:  '#F5F5F2',   // light panels / product tiles
  ink:      '#111111',   // primary text / black pill buttons
  muted:    '#666660',   // secondary prose / labels
  rule:     '#D2D2CC',   // hairline dividers
  accent:   '#B83A12',   // tamper / alert / active accent
  void:     '#0A0A0C',   // camera viewport / device screens / print ink only
  phosphor: '#39FF14',   // optical lock states inside the camera HUD only
  amber:    '#FFB000',   // print-tint stock / camera metadata only
  crimson:  '#FF2A2A',   // sensor-level alerts only
  dim:      '#1A1A1E',   // hardware panel separators
}
```

### Typography
- **Display / body:** Helvetica Neue, Helvetica, Arial, sans-serif (`font-sans`). Sentence case for headings and prose. Tight tracking on large display type.
- **Data / telemetry / micro-labels:** `JetBrains Mono` (`font-mono`), uppercase, tracking `0.14em–0.20em`.
- **Zine prose only:** system serif (`Georgia, 'Times New Roman', serif`).
- **Never use:** Inter, Geist, Söhne, or all-uppercase paragraphs.

### Layout
- 12-column grid, generous whitespace, 1px `border-rule` hairlines, full-bleed product strips.
- Black pill buttons (`rounded-full bg-ink text-paper`) or outline pills. Square-cornered cards only.
- Product tiles: large object image, mono tag, sentence-case name, short body, pill action.
- The Reader camera viewport remains dark as a device screen inside the light catalogue.

### Telemetry Format (all status displays)
```
FICHE-ID : 0xA3F2
FRAMES   : 024 / 024
SIG      : ED25519 [OK]
CRC16    : PASS
COMPRESS : 847B → 203B (76%)
```
Fixed-width label column (10 chars), ` : ` separator, value. No variable-width prose in status panels.

### Forbidden Patterns (enforced in all code generation)
- Neon terminal panels on the landing page, Studio, or Reader idle/viewer
- `shadow-md`, `shadow-lg`, `shadow-xl` on content surfaces
- `rounded-2xl`, `rounded-3xl` on cards or panels
- `blue-*`, `indigo-*`, `violet-*` from Tailwind's default palette
- `animate-pulse` or animated skeleton loaders
- Emoji in UI chrome — use `[OK]`, `[ERR]`, `[--]`, `►`, `◼`, `▓`

---

## 5. Mobile-First Reader HUD Contract (`/reader`)

- Root element: `height: 100dvh; overflow: hidden` — zero scroll on any viewport.
- Viewfinder zone: top `60dvh` — camera feed fills this region edge-to-edge.
- Control zone: bottom `40dvh` — all buttons, progress bar, and status telemetry live here.
- Minimum touch target: `48 × 48 px` (`min-h-12 min-w-12`).
- Progress bar format: `TILES: 007 / 024` — always visible, never covers viewfinder.
- No `position: fixed` overlays that obscure the camera feed during active scanning.
- Required test breakpoints: `375px` (iPhone SE), `390px` (iPhone 14), `412px` (Pixel 7).

## 6. Kiro Workflow Contract

Kiro is part of the deliverable, not just the editor. Keep these artefacts current:

- **Specs:** `.kiro/specs/tiles-engine/` is the only active spec. Requirements are EARS-style; every new task references the requirement numbers it satisfies.
- **Steering:** `product.md`, `tiles-architecture.md`, `tiles-standards.md`, and `tiles-scope.md` are always-on. `kiroween-submission.md` is manual-inclusion.
- **Hooks:** `.kiro/hooks/verify-codec.json` runs codec tests + typecheck on agent saves of codec/crypto files, and the same verification after each spec task. File hooks fire on **agent-made** saves, not manual editor saves; run `npm test` before committing manually.
- **PBT:** P1–P6 live in `src/lib/__tests__/fiche-codec.property.test.ts`. A codec change is not done until all properties pass.
- **Agents:** `.kiro/agents/codec-verifier.md` reviews codec changes; `.kiro/agents/submission-reviewer.md` scores the build against the Kiroween rubric.
- **Official references:** hooks `https://kiro.dev/docs/hooks/`, steering `https://kiro.dev/docs/steering/`, specs `https://kiro.dev/docs/specs/`, PBT `https://kiro.dev/docs/specs/correctness/`.
