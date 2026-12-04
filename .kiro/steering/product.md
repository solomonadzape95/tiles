---
inclusion: always
---

# TILES — Product Context

## One line

TILES turns a document into a printable, signed, self-verifying QR microfiche sheet that any phone can read in Airplane Mode.

## The inversion

Microfiche died because reading it required a $5,000 desk machine. Today every phone is a high-resolution optical reader. TILES resurrects the physical archive format and removes the machine, the server, and the link.

**QR codes are fragile pointers. TILES is the file.**

## Who it is for

- **Indie creators** who want a zine that survives the feed, the platform, and the subscription.
- **People who need records in a blackout** — medical summaries, transcripts, deeds, field manuals.
- **Archivists** who want a 100-year artefact that does not depend on a startup staying alive.
- **Judges** who need to understand and test the whole loop in under 60 seconds.

## Four utilities, one codec

| Type | Job | Renderer |
|---|---|---|
| `zine` | Indie zine / lore sheet | Paginated reader, lens, synth (P2) |
| `dossier` | Signed credential / medical record | Trust seal, fingerprint, doc hash |
| `manual` | Crisis / field reference | Chapter index + full-text search |
| `archive` | 100-year multi-file archive | File tree + per-file export |

The manifest type selects the renderer. The codec, chunk format, and verification path are identical for all four.

## What "done" means

A judge can:

1. Open the landing page and drag a demo sheet into the Virtual Reader.
2. See real telemetry and a rendered document in under 5 seconds.
3. Open `/reader`, scan a printed or on-screen sheet, and watch frames lock.
4. Scan the tampered dossier and see `INTEGRITY FAILURE` with no content.
5. Put the phone in Airplane Mode and repeat 1–4.

If that sequence holds, the product is real. If it does not, no amount of gallery, gamification, or extra utility matters.

## Voice

Dry, technical, industrial catalogue. Sentence case for names and prose; uppercase only for small mono labels, years, and telemetry. "Physical memory", "ink", "frames", "issuer", "signature". No hype adjectives, no emoji, no "revolutionary AI".

The visual reference is Teenage Engineering's field-system catalogue: warm gray paper, black ink, Helvetica-style grotesk, JetBrains Mono micro-labels, hairline rules, generous whitespace, product-grid calm, and black pill buttons. The Reader camera is the one deliberate dark surface — a device screen inside the catalogue.

## Non-goals (for the hackathon)

- Accounts, cloud sync, social feeds, analytics, subscriptions.
- A native app or app-store build.
- NFTs, wallets, tokens, on-chain provenance.
- A general-purpose CMS or note-taking app.
- Solving trust bootstrap for every issuer. Self-signed + optional pin is enough for the demo, as long as the UI is honest about it.

## Success signals

- Decode of a 12-tile sheet in <500 ms.
- 4+ demo sheets, one tampered, all reproducible from the generator.
- Zero network requests in the decode → verify → read path.
- A demo video under 3 minutes that shows the tamper failure on a real device.
