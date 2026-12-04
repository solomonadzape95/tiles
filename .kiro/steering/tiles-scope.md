---
inclusion: always
---

# TILES — Scope Discipline

**Deadline:** Kiroween 2026 submissions close **Friday, 4 December 2026 at 2:00 PM PT**. There are no extensions. Freeze features 24 hours before the deadline and spend the last day on the demo, deployment, and submission text.

The core loop is: **author → encode → print/display → scan → verify → read, with zero network**. Protect that loop. A polished core loop beats four half-built utilities and a gallery.

## P0 — Must ship

1. **Codec v2** — self-contained payload `[issuerPubKey(32B) | signature(64B) | compressed]`, Ed25519 sign/verify, CRC16, Base45, out-of-order chunks, duplicate handling, explicit `incomplete` / `tampered` / `anonymous` / `verified` states.
2. **Crypto + keypair** — generate, persist, export/import Ed25519 keys locally; no network.
3. **Studio** — title/author/type/pages editor, live real-size capacity meter, keypanel, A6 (3×4) and A4 (4×6) sheet preview, 300 DPI PNG, print PDF.
4. **Sheet generator** — header band, A1–C4 coordinates, crop marks, issuer fingerprint, `SHEET n/N`, empty-cell registration, one of the four print tints, and a real printed-sheet calibration pass.
5. **Virtual Reader** — drag/drop a sheet PNG, decode all tiles with zxing-wasm, show telemetry, boot the correct renderer. Must work on the landing page in under 5 seconds.
6. **Live camera HUD** — rear camera, multi-code detection, phosphor tile overlays, `TILES: 007 / 024` progress, any-order collection, denied-camera fallback.
7. **Four renderers** — Zine (paginated), Dossier (trust seal, fingerprint, doc hash), Manual (chapter index + full-text search), Archive (file tree + per-file download). Sanitize all content.
8. **Tamper demo** — one intentionally altered dossier that produces `SIGNATURE MISMATCH` and no content.
9. **Five demo sheets** — pre-generated PNGs and payloads in `public/demo/` (including the tampered dossier), plus the landing marquee.
10. **PWA offline** — Serwist pre-cache of shell, WASM, fonts, demo assets; verified in Airplane Mode.
11. **Landing page** — 3-beat story, demo marquee, embedded Virtual Reader, telemetry with `0 NETWORK REQUESTS`.
12. **Submission package** — public GitHub repo, OSI licence, README with run instructions, live URL, <3 min video, Kiro usage write-up.

## P1 — Ship if the core loop is green

- Multi-sheet pagination for payloads > 24 chunks; P0 shows `SHEET 01/01` only.
- `.fiche` binary container export/import (`FICHE1` magic + version + payload).
- Zine lens zoom/pan; manual search ranking/highlighting polish; archive preview.
- Issuer pinning UI (`pin this issuer`) and `pinned` trust badge.
- Accessibility pass: keyboard nav, focus states, reduced motion, screen-reader labels.

## P2 — Stretch only

- Optical Stream (animated 5–10 FPS screen-to-screen beaming).
- Web Audio synth / MIDI page (`midi` page format).
- Sheet stock/stamp customisation beyond one tint.
- Vault gallery, upvotes, prompts, density-score leaderboard.
- Multi-device beaming, Web Bluetooth/NFC, native wrappers.

## Explicitly out of scope

- Any server runtime, API route, cloud database, account system, or analytics.
- Supabase/Vault publishing during the hackathon.
- NFTs, on-chain provenance, wallets, token gating.
- Remote fonts, CDNs, telemetry, error reporting, or anything that fails in Airplane Mode.
- A second product name. The app is **TILES**; a document is a **fiche**.

## Cut rule

If a feature is not demoable in the 3-minute video, it is not P0. If a P0 item is at risk, cut P1/P2 and protect the end-to-end scan → verify → read sequence.

## Kiroween compliance gate

Before submitting, confirm:

- Public GitHub repo with an OSI licence visible in the About section.
- `.kiro/` committed at the repo root and **not** in `.gitignore`.
- Working app URL, free to access until 29 January 2027.
- Video under 3 minutes, public on YouTube, shows the app on its intended device.
- Written description + Kiro usage write-up covering specs, steering, hooks, PBT, and custom agents.
- No third-party trademarks or copyrighted music in the video.

See `.kiro/steering/kiroween-submission.md` for the full checklist and write-up template.
