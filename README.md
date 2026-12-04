# TILES

**Printable, signed, self-verifying QR microfiche. Zero servers. Zero link rot.**

TILES turns a document into a physical optical artefact: a sheet of QR tiles that carries the entire file, its compression, and its Ed25519 signature. A phone scans the sheet, verifies the issuer locally, and reads the document in Airplane Mode.

Microfiche died because it required a $5,000 desk reader. Today every phone is a high-resolution optical reader. TILES brings the format back without the machine, the server, or the link.

![A TILES A6 card for SIGNAL LOST #01](public/demo/indie-zine-a6.png)

## What it does

| Utility | Problem | Renderer |
|---|---|---|
| **Micro-Zine** | Indie creators are trapped in feeds and subscriptions | Paginated zine reader, lens zoom, sanitized SVG/Markdown |
| **Offline Dossier** | Paper records are forgeable; cloud portals fail in blackouts | Credential view with trust seal, issuer fingerprint, doc hash |
| **Crisis / Field Manual** | Cloud wikis die; 200-page paper manuals are unsearchable | Chapter index + instant client-side full-text search |
| **100-Year Archive** | Accounts get banned; drives fail; links rot | File tree, preview, per-file local download |

## Product directions

See [`docs/PRODUCT_DIRECTIONS.md`](docs/PRODUCT_DIRECTIONS.md) for capacity math, multi-card issues, binary/audio storage, Paper Shaders patterns, and the NFT/gamification position.

## Design language

The landing surface is an industrial catalogue, not a SaaS dashboard: warm gray paper, black ink, Helvetica-style grotesk, JetBrains Mono micro-labels, hairline rules, generous whitespace, and black pill buttons. A horizontal timeline marquee carries the medium from 1839 to 2076. The Reader camera is the one deliberate dark surface — a device screen inside the catalogue.

## The optical loop

```
author → encode → print/display → scan → verify → read
```

- **Encode:** JSON manifest → Deflate (`fflate`) → Ed25519 sign → self-contained payload.
- **Payload v2:** `[ issuerPubKey(32B) | signature(64B) | compressedBytes ]`.
- **Chunk:** 6-byte header `[ FicheID(2B) | FrameIndex(1B) | TotalFrames(1B) | CRC16(2B) ]` + body, Base45-encoded.
- **Decode:** accept frames in any order, CRC16-check, dedupe, reassemble, verify the embedded issuer, decompress, render.

An incomplete scan is a first-class `incomplete` state — never a false tamper warning. A valid signature is displayed as `SIG OK · SELF-SIGNED` until the issuer is pinned, then `SIG OK · PINNED`. A failed signature is `INTEGRITY FAILURE — SIGNATURE MISMATCH` and no content is mounted.

## Offline / PWA

The app is a statically exported Next.js PWA:

- Serwist pre-caches the app shell, `/reader`, `/studio`, the zxing WASM, fonts, demo cards, and icons.
- `zxing-wasm` loads from `/zxing/zxing_reader.wasm`, never a CDN.
- No API routes, no cloud DB, no analytics, no remote fonts.
- A restrictive CSP allows only same-origin assets (`connect-src 'self'`) and WASM (`wasm-unsafe-eval`).
- Offline fallback: `/offline`.

## Quick start

```bash
npm install
npm run dev
# open http://localhost:3000
```

Build the static export:

```bash
npm run build
npx serve out
```

Generate the demo cards and printable assets:

```bash
npm run generate-demo
# writes src/data/demo-fiches.ts, public/demo/*.png, *.pdf, *.fiche
```

Run the test suite:

```bash
npm test                 # 152 unit, integration, demo, and PBT checks
npx tsc --noEmit         # type-check
```

## Demo cards

`public/demo/` contains five generated artefacts:

1. **SIGNAL LOST #01** — indie zine.
2. **FIELD CLINIC / PATIENT 0x7A** — signed medical dossier.
3. **BLACKOUT PROTOCOL** — field manual with search.
4. **TAMPERED MEDICAL DOSSIER** — one compressed byte flipped; verification fails.
5. **THE PUBLIC VAULT #001** — 100-year archive.

Each is available as an A6 PNG, print PDF, and `.fiche` container. The generator verifies every PNG decodes with zxing-wasm before writing it.

## Demo video

A silent end-to-end walkthrough is recorded to `demo/tiles-demo.mp4` with a poster at `demo/tiles-demo-poster.jpg`. To reproduce it:

```bash
npm install --no-save --package-lock=false playwright-core
npx serve out -l 53380
node scripts/demo-video.mjs
node scripts/export-smoke.mjs
```

Requires Google Chrome and `ffmpeg`. The first script asserts the landing hero, Studio encode, and Reader verification before recording. The second drives a nine-card issue and verifies the ZIP PNG and multi-page PDF downloads.

## Architecture

```
src/lib/
  fiche-codec.ts      pure encode/decode, self-contained payload, trust states
  fiche-file.ts       .fiche container + chunk <-> payload helpers
  crc16.ts            CRC-16/CCITT-FALSE
  base45.ts           RFC 9285 Base45
  crypto-utils.ts     Ed25519 keygen/sign/verify, SHA-256, raw key import/export
  keypair-store.ts    local JWK persistence
  pin-store.ts        local issuer pins
  sanitize.ts         DOMPurify Markdown/SVG profiles + path safety
  compression-ops.ts  fflate wrappers
  chunk-collector.ts  any-order, CRC-validating frame accumulator
src/app/
  page.tsx            landing + hero Virtual Reader
  studio/             authoring, capacity meter, sheet preview, PNG/PDF/.fiche export
  reader/             camera HUD + virtual reader + four renderers
scripts/              demo fiche, demo sheet, icon generators
```

## Kiro usage

TILES is built spec-first with Kiro:

- **Spec:** `.kiro/specs/tiles-engine/` — Requirements 1–22, design, 21-task plan.
- **Steering:** `.kiro/steering/` — product thesis, architecture, binary/security standards, scope, submission runbook.
- **Hooks:** `.kiro/hooks/verify-codec.json` — runs codec PBT + typecheck on agent saves and after each spec task.
- **PBT:** P1 round-trip, P2 order independence, P3 tamper sensitivity, P4 duplicate idempotence, P5 incomplete safety, P6 issuer-key tamper.
- **Agents:** `.kiro/agents/codec-verifier.md` and `submission-reviewer.md`.

See `.kiro/steering/kiroween-submission.md` for the submission checklist and demo shot list.

## Security model

- Signatures prove **integrity**, not identity. Self-signed fiches are labelled as such. Only a pinned issuer shows `PINNED`.
- Every scanned fiche is untrusted input. Markdown is sanitized with DOMPurify; SVG is sanitized with an SVG profile and stripped of scripts, event handlers, external refs, and `foreignObject`.
- Archive paths are validated; downloads use Blobs, never filesystem paths.
- Payload and decompressed sizes are capped before allocation.
- The private key never leaves the device, but MVP stores it as a JWK in `localStorage`. Do not treat this as XSS-proof; a production build should move to a non-extractable `CryptoKey` in IndexedDB.

## Known limitations

- Optical Stream (animated screen-to-screen) is a stretch goal; the `.fiche` container covers file transport.
- A6 cards decode reliably. A4 PNG import is being hardened against downscaling; `tryDownscale` is disabled for file imports.
- Print calibration is manual: print an A6 card at 100% and scan with a real phone before freezing tile/chunk size.
- The demo keypair is public and development-only.

## Kiroween 2026

Category: **Resurrection**.

The core inversion: **the file is the artefact, the signature is the provenance, and the reader is already in your pocket.** No server, no URL, no subscription.

## License

MIT. See [LICENSE](LICENSE).
