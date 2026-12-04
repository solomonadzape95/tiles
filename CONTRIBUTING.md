# Contributing to TILES

This guide explains how the project is organised, how the `.kiro/` folder works, and what every contributor needs to know before writing a line of code.

---

## Table of Contents

1. [What is TILES?](#what-is-tiles)
2. [Project structure](#project-structure)
3. [The `.kiro/` folder](#the-kiro-folder)
4. [Non-negotiable rules](#non-negotiable-rules)
5. [Getting started](#getting-started)
6. [Running tests](#running-tests)
7. [Task workflow](#task-workflow)
8. [Design vocabulary](#design-vocabulary)
9. [Kiro conventions](#kiro-conventions)
10. [Repo compliance (Kiroween)](#repo-compliance-kiroween)

---

## What is TILES?

TILES encodes multi-page documents into printable QR microfiche sheets. Documents are Deflate-compressed, Ed25519-signed with an embedded issuer key, split into 6-byte-headered binary chunks, and Base45-encoded into individual QR codes. A reader scans the sheet offline — no server, no URL, no internet — and reports a trust state (`pinned`, `self-signed`, `anonymous`, `tampered`, or `incomplete`).

The app is a **100% statically-exported Next.js PWA**. There is no server runtime.

---

## Project structure

```
tiles/
├── .kiro/                   ← project intelligence (read this first)
│   ├── steering/            ← always-on rules + manual submission runbook
│   ├── specs/               ← active spec (tiles-engine) + superseded draft
│   ├── hooks/               ← agent-save and post-task verification
│   └── agents/              ← codec-verifier and submission-reviewer
├── src/
│   ├── app/                 ← Next.js App Router routes
│   │   ├── page.tsx         ← landing + hero Virtual Reader
│   │   ├── studio/          ← publisher
│   │   └── reader/          ← camera HUD + viewer
│   ├── lib/                 ← pure codec modules (no browser globals at top level)
│   │   ├── fiche-codec.ts   ← core encode/decode pipeline
│   │   ├── fiche-file.ts    ← .fiche container
│   │   ├── crc16.ts         ← CRC-16/CCITT-FALSE
│   │   ├── base45.ts        ← RFC 9285 Base45
│   │   ├── crypto-utils.ts  ← Web Crypto Ed25519 + SHA-256
│   │   ├── keypair-store.ts ← local JWK persistence
│   │   ├── pin-store.ts     ← local issuer pins
│   │   ├── sanitize.ts      ← Markdown/SVG sanitization
│   │   └── __tests__/       ← Vitest unit + property-based tests
│   ├── components/          ← landing, studio, reader UI
│   ├── data/                ← pre-built demo fiches
│   └── sw.ts                ← Serwist service worker
├── public/
│   ├── fonts/               ← JetBrains Mono (bundled, not CDN)
│   └── demo/                ← pre-generated demo PNG/PDF/fiche assets
├── scripts/
│   └── generate-demo-fiches.ts
├── LICENSE                  ← required by Kiroween, visible in GitHub About
├── README.md                ← run instructions + demo URL
├── next.config.ts
├── tailwind.config.ts
└── vitest.config.ts
```
---

## The `.kiro/` folder

`.kiro/` is the project's formal specification layer. It is not documentation written after the fact — it is the **source of truth that code is written against**. Read it before touching any source file.

---

### steering/

Steering documents contain project-wide rules that apply to **every task, every file, and every AI-assisted code generation session**. They have no front matter, so they are always active.

```
.kiro/steering/
├── product.md                 ← thesis, audience, four utilities, voice
├── tiles-architecture.md      ← hard constraints + security boundary
├── tiles-standards.md         ← binary format, PBT, UI, print calibration
├── tiles-scope.md             ← P0/P1/P2 scope discipline (always-on)
└── kiroween-submission.md     ← manual-inclusion submission runbook
```

Steering files with no front matter are always active. The submission runbook uses `inclusion: manual` so it does not load during normal coding sessions; reference it with `#kiroween-submission` when preparing the demo or Devpost entry.

**`tiles-architecture.md`** defines four non-negotiable constraints:

| Rule | What it means in practice |
|---|---|
| Zero-Server Guarantee | No API routes, no CDN fetches, no cloud DB in any encode/decode/verify flow |
| Binary Codec Safety | CRC16 must throw on failure, Ed25519 gates all rendering, 6-byte binary header is frozen |
| Self-Contained Verification | Payload is `[issuerPubKey(32B) | signature(64B) | compressed]`; no out-of-band key required |
| Untrusted Content Safety | Sanitize Markdown/SVG, enforce size limits, no `eval`/raw `innerHTML`, CSP |
| Industrial Catalogue UI | Light `paper`/`surface`/`ink`/`muted`/`rule`/`accent` chrome; dark `void`/`phosphor`/`amber` scoped to the camera HUD and print artifacts; JetBrains Mono for data |
| Mobile-First Reader HUD | `/reader` fits in `100dvh`, viewfinder >= `60dvh`, touch targets >= `48x48px` |

**`tiles-standards.md`** extends those rules with:

- The exact 6-byte chunk header binary layout: `[FicheID(2B) | FrameIndex(1B) | TotalFrames(1B) | CRC16(2B)]`
- Three formal PBT properties (P1 round-trip, P2 order independence, P3 tamper sensitivity) that must stay green
- Tailwind colour token definitions with their CSS hex values
- The telemetry display format (`FICHE-ID : 0xA3F2`, fixed-width columns)

**If your change conflicts with anything in steering, the steering doc wins.** Ask before you override it.

---

### specs/

Specs are formal feature descriptions organised as `requirements → design → tasks`.

```
.kiro/specs/
├── tiles-digital-microfiche/   ← SUPERSEDED early draft (do not implement)
│   └── requirements.md
└── tiles-engine/               ← active spec — this is what gets built
    ├── requirements.md         ← 21 requirements with acceptance criteria
    ├── design.md               ← module map, payload v2, trust model, sequences
    └── tasks.md                ← 21 tasks with sub-steps and verification commands
```

**`requirements.md`** — start here when you need to understand *what* a feature must do. Each requirement has a user story and acceptance criteria written as `SHALL` / `MUST` / `WHEN` statements. If your implementation does not satisfy an acceptance criterion, it is not done.

**`design.md`** — read this when you need to understand *how* something is built:

- Full directory tree with file purposes
- TypeScript type definitions for every exported type
- Self-contained payload v2 and trust-state model
- Pseudocode encode/decode sequences with byte-level detail
- Decode state machine, sheet pagination, stream protocol, and security boundaries
- The `fast-check` arbitraries and P1–P6 property table
- Error class catalogue with error codes
- Kiro development workflow and dependency version constraints

**`tasks.md`** — the actionable work breakdown. Each task has:

- A list of concrete sub-steps
- A `**Verification:**` line with the exact command to run
- Checkbox status: `[ ]` not started, `[-]` in progress, `[x]` completed
- A DAG JSON block at the top defining which tasks must complete before each one can start

#### How to pick up a task

1. Open `tasks.md` and find the first unchecked task whose dependencies are all `[x]`.
2. Read the corresponding acceptance criteria in `requirements.md`.
3. Read the relevant section of `design.md` for types and implementation sequences.
4. Check both steering docs for rules that apply to what you are building.
5. Implement, then run the **Verification** command exactly as written.
6. Mark the task `[x]` when the command passes.

---

### hooks/

Hooks fire automatically when you save certain files. They are defined as JSON and run shell commands.

```
.kiro/hooks/
├── verify-codec.json         ← active: agent-save + post-task verification
└── verify-fiche-codec.json   ← legacy alias, disabled on purpose
```

**`verify-codec.json`** has two hooks:

1. `verify-codec-on-save` — `PostFileSave`, matcher on `src/lib/(fiche-codec|crypto-utils|keypair-store|pin-store|fiche-file).ts`, runs the codec unit + PBT suite and `tsc --noEmit`.
2. `verify-after-spec-task` — `PostTaskExecution`, runs `npm test && npx tsc --noEmit` after each spec task.

The first hook verifies **P1–P6 on every agent save of the codec/crypto modules**. A failure on save means you broke a codec invariant. Fix it before committing.

**Important:** Kiro file hooks fire on **agent-made** saves, not manual editor saves. If you edit a file yourself, run `npm test` before committing. The post-task hook is the safety net for spec-driven execution.

The legacy `verify-fiche-codec.json` is set `"enabled": false` so the suite does not run twice.

Hook files follow the current Kiro standalone schema (`https://kiro.dev/docs/hooks/`):

```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "hook-name",
      "description": "optional",
      "trigger": "PostFileSave",
      "matcher": "regex-against-file-path",
      "action": {
        "type": "command",
        "command": "shell command to run"
      },
      "timeout": 120,
      "enabled": true
    }
  ]
}
```

### agents/

```
.kiro/agents/
├── codec-verifier.md         ← read-only codec trust-boundary review
└── submission-reviewer.md    ← read-only Kiroween rubric/compliance review
```

Custom agents use Markdown front matter + a prompt body. `codec-verifier` runs the PBT suite and reports `[BLOCKER]`/`[RISK]`/`[NIT]`; `submission-reviewer` scores the build against the five Kiroween criteria. Neither agent has write permission.
---

## Non-negotiable rules

### On the codec (`src/lib/fiche-codec.ts`)

- It must remain **pure** — no `window`, `document`, `localStorage`, or `navigator` at the top level.
- Crypto, hashing, and compression are **injected** as function arguments. Never import `fflate` or call `crypto.subtle` directly inside `fiche-codec.ts`.
- The 6-byte header format is **frozen**: `[FicheID(2B) | FrameIndex(1B) | TotalFrames(1B) | CRC16(2B)]`. Do not change field order or encoding without a format version bump.
- The signed payload is **self-contained**: `[issuerPubKey(32B) | signature(64B) | compressed]`. A non-zero issuer key with an all-zero signature is invalid.
- A failed CRC16 **must throw** `ChunkCorruptError`. Never swallow it silently.
- A failed Ed25519 verify **must return** `status: 'tampered'` with no manifest data. Never render content on a failed verification.
- An incomplete scan **must return** `status: 'incomplete'`, not `tampered`.
- Trust states mean: `pinned` (signature valid + key pinned), `self-signed` (signature valid, key unknown), `anonymous` (no key/signature), `tampered` (failure), `incomplete` (still scanning).
- Any change to `fiche-codec.ts` must keep all six PBT properties (P1–P6) passing.

### On the UI

| Do | Do not |
|---|---|
| Use `paper`, `surface`, `ink`, `muted`, `rule`, `accent` for app chrome | Use neon `phosphor`/`amber` panels on the landing, Studio, or Reader idle/viewer |
| Use `font-sans` (Helvetica Neue/Arial) for display and prose | Use all-uppercase paragraphs or Inter/Geist |
| Use `font-mono` (JetBrains Mono) for data, telemetry, and micro-labels | Use mono for long body prose |
| Use `[OK]`, `[ERR]`, ASCII glyphs | Use emoji in UI chrome |
| Use 1px `border border-rule` and black pill buttons | Use `shadow-md`, `shadow-lg`, or `rounded-2xl` on content surfaces |
| Keep `void`/`phosphor`/`amber` inside the camera HUD and print artifacts | Bring the dark terminal palette back into the catalogue pages |
| Keep sheet print tints inside `SheetCanvas`/export only | Use Cyanotype Blue or Acid Lime as app UI tokens |
| Sanitize Markdown/SVG with DOMPurify before rendering | Insert manifest text with raw `innerHTML`, `eval`, or `new Function` |

### On network access

Before adding any network-touching code, answer all three questions:

1. Does this work with the device in Airplane Mode?
2. Is the asset pre-cached by the Service Worker?
3. Is there an offline fallback for first-load?

If the answer to any of these is no, do not ship it without discussion.

The static export should also ship a restrictive CSP (`connect-src 'self'` for the same-origin WASM, `wasm-unsafe-eval` for zxing-wasm). A new external network call is not just a performance regression — it breaks the product promise.

### On untrusted content

Every fiche is untrusted, even a signed one. A signature proves integrity, not safety. Before rendering: sanitize Markdown/SVG, disable raw HTML, reject path traversal in archive filenames, and enforce payload/decompressed-size limits. See `tiles-standards.md` §3.2.

---

## Getting started

```bash
npm install            # install dependencies
npm run dev            # start dev server
npx tsc --noEmit       # type-check without building
npm test               # run all tests
npm run test:coverage  # lines/functions/statements >=90%, branches >=85%
npm run generate-demo  # generate demo fiche data (run before first build)
```

To build and preview the static export:

```bash
npm run build
npx serve out/
```

---

## Running tests

The test suite lives in `src/lib/__tests__/`. Vitest runs in `node` environment — no DOM, no browser APIs. All codec tests use injected test doubles instead of mocking browser globals.

```bash
npm test                                                       # all tests
npx vitest run src/lib/__tests__/crc16.test.ts                 # CRC16 vectors
npx vitest run src/lib/__tests__/base45.test.ts                # Base45 round-trips
npx vitest run src/lib/__tests__/fiche-codec.test.ts           # codec unit tests
npx vitest run src/lib/__tests__/fiche-codec.property.test.ts  # PBT (P1–P6)
npx vitest run src/lib/__tests__/sanitize.test.ts              # malicious Markdown/SVG/path fixtures
npm run test:watch                                             # watch mode
npm run test:coverage                                          # coverage report
```

The property-based tests are the most important. P1–P6 each run 100–200 random examples. If any fail, stop and fix the codec before proceeding with any other work. An incomplete scan returning `tampered` is a P5 regression; a duplicate chunk changing the result is a P4 regression.

---

## Task workflow

The 22-task implementation plan lives in `.kiro/specs/tiles-engine/tasks.md`. Current progress:

| # | Task | Status |
|---|---|---|
| 1 | Project scaffold and configuration | Done |
| 2 | CRC16 and Base45 utilities | Done |
| 3 | Core codec (prototype) | Done |
| 4 | Unit test suite (prototype) | Done |
| 5 | PBT suite (P1–P3) | Done |
| 6 | Crypto utilities + keypair/pin store | Done |
| 7 | Studio — ManifestForm + CapacityMeter | Done |
| 8 | Studio — SheetCanvas + controls + export | Done |
| 9 | Reader — CameraHUD + DropZone | Done |
| 10 | Reader — Viewer + TrustSeal + 4 renderers | Done |
| 11 | Demo fiches + PNG/PDF assets | Done |
| 12 | Service Worker + PWA manifest + CSP | Done |
| 13 | Integration + sanitization tests | Done |
| 14 | **Codec v2** — self-contained issuer + trust states | Done |
| 15 | Landing page + hero Virtual Reader | Done |
| 16 | Sheet pagination + print calibration | In progress |
| 17 | Renderer depth (search/tree/lens/high contrast) | Done |
| 18 | Security + accessibility hardening | Done |
| 19 | Demo asset pack + tamper demo | Done |
| 20 | `.fiche` container + Optical Stream (stretch) | In progress |
| 21 | Kiroween submission package | In progress (README/LICENSE/write-up done; deploy/video pending) |
| 22 | Industrial catalogue redesign (TE language) | Done |

**Task 14 is a gate.** The current codec is a working prototype, but its payload is `[sig | compressed]` and it needs an out-of-band public key. Do not build Studio or Reader features on that API. Migrate to the self-contained v2 payload first.

Each task has a `**Verification:**` command. Run it. If it does not pass, the task is not done.

---

## Design vocabulary

The spec uses precise terms. Use them consistently in code, comments, and conversation:

| Term | Meaning |
|---|---|
| **Manifest** | The JSON document structure: `{ v, type, meta, pages }` |
| **Fiche** | One encoded document artifact — the full set of QR tiles or a `.fiche` payload |
| **Chunk** | One QR tile's payload: 6-byte header + body slice |
| **FicheID** | `uint16 BE` — first 2 bytes of SHA-256 of the signed payload |
| **FrameIndex** | `uint8` — 0-based chunk index |
| **TotalFrames** | `uint8` — total chunk count for the document |
| **CRC16** | `uint16 BE` — CRC-16/CCITT-FALSE over header bytes + body |
| **SignedPayload** | `concat(issuerPubKey[32B], sig[64B], compressed[...B])` — the full binary before chunking |
| **Issuer** | The 32-byte Ed25519 public key embedded in the signed payload |
| **IssuerFingerprint** | First 16 hex chars of SHA-256(issuer key), used for display and pinning |
| **TrustState** | `pinned \| self-signed \| anonymous \| tampered \| incomplete` |
| **DocHash** | Hex SHA-256 of the signed payload, displayed in the Viewer for audit |
| **Sheet** | One printed N×M grid; an issue may span multiple cards/sheets |
| **SheetPlan** | `getSheetPlan(SheetSize, TotalFrames)`; A6 = 1 QR per card, A4 = up to 24 frames per sheet |
| **FicheFile** | Optional `.fiche` container: `FICHE1` magic + version + length + signed payload |
| **Codec** | `src/lib/fiche-codec.ts` — pure, injectable, the security trust boundary |
| **Studio** | The `/studio` route — document authoring and sheet generation |
| **Reader** | The `/reader` route — scanning, decoding, and document viewing |
| **PBT** | Property-Based Testing using `fast-check` + Vitest, P1–P6 |

Full glossary with every term defined: `.kiro/specs/tiles-engine/requirements.md` Glossary section.

---

## Kiro conventions

- **Specs:** `.kiro/specs/tiles-engine/` only. Keep `requirements.md` → `design.md` → `tasks.md` in sync. Add `_Requirements: 1.1_` references to new tasks.
- **Steering:** always-on files have no front matter or `inclusion: always`; the submission runbook is `inclusion: manual`. Front matter must be the first content in the file.
- **Hooks:** standalone JSON in `.kiro/hooks/`, current schema `version` + `hooks[]` with `trigger`, `matcher`, `action`. File hooks only fire on agent-made saves. Run `npm test` yourself after manual edits.
- **PBT:** Kiro's spec-correctness workflow can derive properties from Requirements 2–4, 14, 19, and 22. Keep P1–P6 green.
- **Agents:** `.kiro/agents/*.md` are read-only reviewers. Use them before a codec merge or a submission check.
- **Official docs:** <https://kiro.dev/docs/specs/>, <https://kiro.dev/docs/steering/>, <https://kiro.dev/docs/hooks/>, <https://kiro.dev/docs/specs/correctness/>, <https://kiro.dev/docs/custom-agents/creating/>.

## Repo compliance (Kiroween)

The submission is disqualified without these. Check them before the deadline:

- [ ] Public **GitHub** repository (not GitLab/Bitbucket).
- [ ] OSI licence file (`LICENSE`) visible in the GitHub About section.
- [ ] `.kiro/` committed at the repo root and **not** in `.gitignore`.
- [ ] Working app URL, free to access until 29 January 2027.
- [ ] Demo video under 3 minutes, public on YouTube, shows the app on the intended device.
- [ ] Kiro usage write-up covering specs, steering, hooks, PBT, and custom agents.

Full runbook: `.kiro/steering/kiroween-submission.md` (manual inclusion; reference with `#kiroween-submission`).
