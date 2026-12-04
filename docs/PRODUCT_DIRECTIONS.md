# TILES — next product directions

This note captures the research behind the current card/landing iteration. It is deliberately opinionated: the card stays primary, offline verification stays non-negotiable, and anything that weakens scan reliability is rejected.

**Implemented:** A6 is one QR per card, larger documents become a `CARD n/N` issue, PNG export is a ZIP of per-card files, PDF export is one card per page, and A4 remains the dense contact sheet. See `src/lib/sheet-layout.ts` and `src/app/studio/page.tsx`.

## Why a card had two QR codes

A TILES QR is one transport frame, not the whole document.

1. The manifest is JSON-serialized, Deflate-compressed, and signed.
2. The signed bytes are sliced into 850-byte bodies by default.
3. Each body gets a 6-byte frame header and is Base45-encoded.
4. Each frame becomes one QR code.

Two codes meant two indexed slices of the same file — not a signature copy plus a content copy, and not redundancy. The reader accepts frames in any order, checks CRCs, deduplicates, reassembles, then verifies the signature.

Current demo cards are trimmed to one frame, so they show one QR. Anything larger will create more frames again.

## Capacity reality

| Layout | Frames | Signed payload ceiling |
|---|---:|---:|
| One A6 card | 1 | 850 B |
| One A6 issue | up to 255 cards | 216,750 B |
| One A4 contact sheet | 24 | 20,400 B |
| Current Studio export | 255 cards / 11 A4 sheets | 216,750 B |

A full 850-byte frame is 856 binary bytes, Base45-encodes to 1,284 characters, and needs roughly a QR Version 24/M symbol (113×113 modules). A6 now gives every frame its own card, so the two-QR demo is gone. A4 is the dense fallback: at 24-up the modules are about 2–3 px at 300 DPI, so validate real prints before relying on it.

Approximate content fit:

- **20 KB text zine** → about 6–12 KB compressed → 8–15 A6 cards, or one A4 contact sheet.
- **35–70 KB long zine** → about 13–50 frames: one A4 at the low end, multiple cards at the high end.
- **50 KB image** → about 59 frames before overhead; 100 KB → about 118.
- **10 s audio at 16 kb/s** → about 20 KB → one A4 with almost no headroom.
- **30 s audio at 32 kb/s** → about 120 KB → far beyond the current 24-frame export.

So a single A6 card is not an audio device. A credible audio object is a **multi-card issue** or a dense A4 contact sheet, with one logical archive split across several frames/cards.

## Where the innovation is

Do not make the QR bigger and call it innovation. Make the **issue** the product:

- **Card 1/N** issue with cover, colophon, content cards, and an optional media card. A6 cards are one QR each; A4 is the contact-sheet edition.
- **Frames collected** and **missing frame** UX instead of “scan failed.”
- **A4 contact sheet** as the dense print mode.
- **Optical stream** later, for screen-to-screen transfer.
- **Binary archive v2** with MIME types, byte lengths, per-asset hashes, and a signature over the whole archive, not just metadata.
- **Text-only Deflate**; pass already-compressed media (Opus, WebP/JPEG) through untouched.
- **Verified local playback** for audio/image assets.

A first binary release should verify the whole archive before playback. Progressive playback needs signed per-asset or per-chunk proofs; do not fake that.

## A TILES code, not a normal QR

The QR geometry is functional. Do not replace finder patterns with logos or let patterns enter the quiet zone.

Safe distinction:

- Keep near-black modules on a flat light plate.
- Keep the full **four-module quiet zone**.
- Add a TILES **folio frame**, serial label, frame number, registration ticks, and edge treatment outside the quiet zone.
- Optionally round the **data** modules slightly while preserving centers, separation, finder/alignment/timing patterns, and contrast.
- Test every variant with ZXing-WASM and real phones before shipping it.

A completely custom symbology is possible but requires its own decoder, perspective correction, error correction, and a print/scan test matrix. It is a later move, not a first move.

## Paper patterns

[Paper Shaders](https://shaders.paper.design/) is Apache-2.0 and offers paper texture, halftone, dithering, grain, dot grid, and related effects. Use it as a reference or a licensed library, not as a source of copied preview images.

For cards, use a deterministic **Canvas 2D** pattern layer shared by the browser and `@napi-rs/canvas` renderers. Do not use WebGL for print cards. Good candidates:

1. **Stock grain / fiber** — faint flecks and short fibers on the stock.
2. **Peripheral halftone fade** — dots that fade toward the centre, clipped away from the QR plate.
3. **Registration / engineering grid** — sparse rules and cross marks in the gutters and margins.

Keep the QR plate and quiet zone solid. Validate actual prints; screen previews are not evidence.

## Gamification and NFTs

Strong fits:

- **Signed editions / issuer stamps** — series name, edition number, print run, variant, colophon.
- **Verify / repair ritual** — show frame completeness, issuer pin, missing/corrupt frames, and a printable recovery checklist.
- **Offline field quests** — signed clue cards at a bookshop, festival, archive, or walk. Do not claim a static QR proves presence.
- **Local collection journal** — shelf, notes, scan dates, condition, repair history; export/import by file or QR.
- **Creator print runs** — paid physical editions with the signed source included, no subscription.

Avoid as core loops:

- Daily streaks, points, and global leaderboards.
- An NFT marketplace or promised creator royalties.
- Gating useful or safety-critical content on wallet ownership or an online check.
- Claiming an NFT proves custody of the physical card, copyright, or permanent storage.

A defensible NFT experiment is an optional **edition certificate** that references the document hash and says what it is: a transferable token, not the card, not the copyright, not guaranteed storage. The signed card remains fully readable offline.

## Recommended prototype order

1. Fix reliability and measurement: four-module quiet zone, QR version/module pitch telemetry, warning below 4 px/module.
2. Make multi-card printing useful: one QR per A6 card, card 1/N, ZIP PNG export, multi-page PDF, and A4 contact sheets.
3. Add TILES folio framing and registration marks outside the quiet zone; A/B test rounded data modules.
4. Add binary archive v2 with signed asset hashes; pilot one WebP image and one short Opus clip.
5. Add optical stream and progressive authenticated media only if the product needs them.
6. Tune chunk size last, against real print/scan tests.

## References

- DENSO WAVE QR quiet zone: https://www.qrcode.com/en/howto/code.html
- DENSO WAVE QR error correction: https://www.qrcode.com/en/about/error_correction.html
- Base45, RFC 9285: https://www.rfc-editor.org/rfc/rfc9285
- Opus, RFC 6716: https://www.rfc-editor.org/rfc/rfc6716
- Paper Shaders: https://shaders.paper.design/ and https://github.com/paper-design/shaders
- ERC-721: https://eips.ethereum.org/EIPS/eip-721
- ERC-2981: https://eips.ethereum.org/EIPS/eip-2981
- IPFS persistence: https://docs.ipfs.tech/concepts/persistence/
