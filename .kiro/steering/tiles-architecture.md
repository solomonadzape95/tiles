# TILES — Project-Wide Architecture Rules

These rules apply to every task, file edit, and code generation across the TILES project.

## 0. Naming and Scope

- **TILES** is the application. **fiche** (lowercase) is one encoded document artefact. **Sheet** is one printed page of QR tiles. Do not use "FICHE" as a second product name in code, UI copy, specs, or submission text.
- The active spec is `.kiro/specs/tiles-engine/`. `.kiro/specs/tiles-digital-microfiche/` is a superseded early draft and must not be implemented.
- Scope is governed by `tiles-scope.md`. If a feature is not in the P0 list, do not build it without an explicit scope decision.

## 1. Zero-Server Guarantee

**All core encode, decode, and verify flows must run 100% client-side in Airplane Mode.**

- Never introduce Next.js API routes (`/app/api/**`, `/pages/api/**`) for codec, compression, signing, or verification logic.
- Never add external CDN fetches, remote font loads, or third-party analytics that would fail offline.
- Never call a cloud database (Supabase, Firebase, PlanetScale, etc.) from any part of the encode/decode/verify pipeline.
- WASM binaries (`zxing-wasm`), fonts, and app shell assets must all be pre-cached by the Service Worker at install time.
- Allowed server-side usage: Next.js static export (`output: 'export'`) and build-time asset generation only. No runtime server.

**Checklist before any network-touching code:**
- [ ] Does this work with the device in Airplane Mode?
- [ ] Is the asset/binary pre-cached in the Service Worker manifest?
- [ ] Is there a fallback for the first-load offline case?

## 2. Binary Codec Safety

**`src/lib/fiche-codec.ts` is the trust boundary of the entire system. Treat it like cryptographic firmware.**

- Every change must preserve **round-trip determinism**: `decode(encode(manifest))` returns the same manifest on every call.
- **CRC16 validation** must be computed and checked on every chunk header. A failed CRC must throw, never silently continue.
- **Ed25519 signature verification** must gate all content rendering. Never display page content when the trust state is `tampered`. An `anonymous` fiche may render content only with the `UNVERIFIED — NO PUBKEY` badge. A `self-signed` fiche may render with `SIG OK · SELF-SIGNED`; only a pinned issuer may display `SIG OK · PINNED`.
- The chunk header is the **6-byte binary header**, frozen at v1: `[ FicheID(2B BE) | FrameIndex(1B) | TotalFrames(1B) | CRC16(2B BE) ]`. There is no human-readable `FICHE/v1/...` prefix. Do not alter field order or encoding without a format version bump.
- The signed payload is self-contained: `[ issuerPubKey(32B) | signature(64B) | compressedBytes ]`. The issuer key travels with the fiche; a reader must never need an out-of-band key to check the signature. A 32-byte all-zero issuer key marks an anonymous fiche.
- Codec functions must remain **pure and dependency-injectable** (crypto, hashing, and compression passed as arguments) so Vitest can test them without browser API mocking.
- Any refactor of `fiche-codec.ts` requires all existing Vitest round-trip, ordering, duplicate, and tamper-detection tests to continue passing.

## 3. Design Discipline — Industrial Catalogue / Optical Hardware

**This app looks like a Teenage Engineering field-system catalogue, not a SaaS dashboard and not a neon terminal.**

### Light Surface Palette (app chrome and editorial pages)
| Token | Hex | Usage |
|---|---|---|
| `--paper` | `#ECECEA` | Primary page background |
| `--surface` | `#F5F5F2` | Panels, specimen cards, product tiles |
| `--ink` | `#111111` | Primary text, buttons, rules |
| `--muted` | `#666660` | Secondary prose, labels, captions |
| `--rule` | `#D2D2CC` | Hairline dividers and grid borders |
| `--accent` | `#B83A12` | Alerts, tamper states, active accents |

### Hardware / Print Palette (reader/camera and sheet artifacts)
| Token | Hex | Usage |
|---|---|---|
| `--void` | `#0A0A0C` | Camera viewport, device screens, print ink |
| `--phosphor` | `#39FF14` | Optical lock states inside the camera HUD only |
| `--amber` | `#FFB000` | Print-tint stock and camera metadata only |
| `--crimson` | `#FF2A2A` | Sensor-level alerts only; use `--accent` on light surfaces |
| `--dim` | `#1A1A1E` | Hardware panel separators |

### Typography
- **Display / body:** Helvetica Neue, Helvetica, Arial, sans-serif (`font-sans`). Sentence case. Tight tracking on large headings.
- **Data / micro-labels:** JetBrains Mono (`font-mono`), uppercase, tracking `0.14em–0.20em`.
- **Document prose:** system serif only inside the zine renderer.
- No all-uppercase paragraphs. Uppercase is for small labels, years, tags, and telemetry only.

### Layout
- 12-column grid, generous whitespace, 1px hairline rules, full-bleed product strips.
- Buttons are black pills (`rounded-full bg-ink text-paper`) or outline pills. Cards are square-cornered.
- Products are presented like hardware: large object image, small mono tag, sentence-case name, short body, pill action.
- The Reader camera viewport is deliberately dark: it is a device screen inside a light catalogue.

### Forbidden UI Patterns
- ❌ Neon terminal panels on the landing page, Studio, or Reader idle/viewer.
- ❌ Generic SaaS cards with soft drop shadows (`shadow-md`, `shadow-lg`, `rounded-2xl` on content cards).
- ❌ Default Tailwind blue (`blue-500`, `blue-600`, `indigo-*`) anywhere in app chrome.
- ❌ Gradient hero sections, marketing SaaS layout, or centred sans-serif headlines.
- ❌ Animated skeleton loaders — use static telemetry placeholders (`▓▓▓▓▓▓`).
- ❌ Emoji in UI chrome (use ASCII glyphs: `[OK]`, `[ERR]`, `[--]`, `►`, `◼`).

### Required Formatting Style
- Status readouts, counters, and metadata use **monospace telemetry formatting**: `font-mono`, uppercase labels, fixed-width columns.
- Example: `CHUNKS  : 024/024`, `SIG     : ED25519 OK`, `CRC16   : 0xA3F2`
- Use `border border-rule` for light panel outlines. No `divide-*` or `ring-*` from default Tailwind palette.
- Typography hierarchy: `font-sans` for headings/body, `font-mono` for data, `font-serif` for zine prose only.

## 4. Mobile-First Reader — `/reader` Camera HUD

**The scanner must be usable one-handed on a phone without scrolling.**

- The `/reader` route layout must fit entirely within `100dvh` with `overflow: hidden` on the root element. Zero vertical scroll.
- Camera viewfinder must occupy at minimum `60dvh` to give adequate scanning area on small screens.
- All interactive controls (scan trigger, cancel, chunk progress indicator) must be in the bottom `40dvh` zone, reachable by thumb without repositioning grip.
- Minimum touch target size: `48×48px` (`min-h-12 min-w-12` in Tailwind) for all buttons in the reader HUD.
- Chunk progress must be visible as a persistent status bar (e.g., `TILES: 007 / 024`) without covering the viewfinder.
- Never use `position: fixed` modals or sheets that obscure the camera feed during active scanning.
- Test breakpoints: `375px` (iPhone SE), `390px` (iPhone 14), `412px` (Pixel 7). All must render without horizontal scroll.

## 5. Untrusted Content Safety

**Every fiche is untrusted input, even a signed one.** A valid signature proves integrity, not that the content is safe.

- Markdown and SVG from a manifest MUST be sanitized before rendering. Strip `<script>`, `<iframe>`, `<object>`, `<embed>`, event-handler attributes (`on*`), `javascript:` URLs, external `href`/`src` references, and SVG `foreignObject`.
- Never pass manifest text to `innerHTML`, `eval`, `new Function`, or a dynamic `<script>`.
- Enforce size limits before decompression and rendering: payload, decompressed manifest, page count, and per-page body. A fiche is not allowed to exhaust memory.
- Archive exports MUST sanitize filenames and reject path traversal (`..`, absolute paths, NUL bytes). Export stays inside a virtual download list.
- The private key never leaves the device. Do not log it, serialise it into analytics, or send it to any network endpoint.
- Add a restrictive CSP for the static export: `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `connect-src 'self'` (same-origin WASM/assets only), `img-src 'self' data: blob:`, `style-src 'self' 'unsafe-inline'`. Verify the camera/WASM paths still work.

## 6. Print Tints Are Not App Colours

The sheet's printed header may use archival stock tints from the PRD (Kodak Amber `#FFB000`, Cyanotype Blue `#0055FF`, Acid Lime `#C6FF00`, Thermal White, Obsidian). These are **print artefacts only**, confined to `SheetCanvas` and exported PNG/PDF. They are not Tailwind app tokens and must never appear in app chrome, navigation, or status panels. The five app tokens in `tiles-standards.md` remain the only UI palette.

## Enforcement Notes

- These rules apply to **all agents, all tasks, and all code generation** in this workspace.
- When in doubt about a UI decision, ask: *"Does this look like it belongs on a 1972 Xerox microfiche reader?"*
- When in doubt about a codec decision, ask: *"Would this change break offline verification on a device that has never connected to the internet?"*
