# TILES voice-over script (target 2:40)

Pace about 140 words per minute. Dry, even delivery. Repo: https://github.com/solomonadzape95/tiles

## 0:00–0:15 · Problem
[Close-up of a microfiche reel, then a phone camera over a QR code]

Microfiche stored a library on a card. Reading it took a five-thousand-dollar desk machine. Today every phone is a high-resolution optical reader, and the machine is no longer needed.

## 0:15–0:30 · Premise
[Landing page, headline]

A QR code is a fragile pointer to a file somewhere else. TILES makes the QR codes the file. A document becomes a printed sheet of signed tiles, with no server and no link.

## 0:30–1:00 · Author and print
[Studio: type a title, add pages, capacity meter moves, sheet preview, PDF export, printer]

In the Studio you write a document, choose a type, and watch the capacity meter fill. TILES compresses the text, signs it with an Ed25519 key that stays on this device, and splits it into tiles. The sheet carries grid coordinates, crop marks, and the issuer fingerprint. Then you print it.

## 1:00–1:35 · Read
[Phone in Reader, rear camera over printed sheet, frames lock, TILES counter climbs, dossier renders]

Open the Reader and point the camera at the sheet. Each tile locks as it is read, in any order. The counter shows how many are collected. When the last tile arrives, the signature is checked. The seal reads "SIG OK, self-signed", and the document renders.

## 1:35–1:55 · Tamper
[Scan the altered dossier, integrity failure screen]

Now a dossier with one altered byte. The signature no longer matches. The Reader shows the failure and no content. A damaged document is never partly displayed.

## 1:55–2:15 · Airplane Mode
[Phone control centre, Airplane Mode on, repeat scan, telemetry shows 0 network requests]

Airplane Mode is on. Same sheet, same result. Decoding, verifying, and reading make zero network requests.

## 2:15–2:30 · Four utilities
[Quick cuts: zine, dossier, manual search, archive file tree]

One codec drives four renderers: a zine, a signed dossier, a searchable field manual, and a multi-file archive.

## 2:30–2:40 · Close
[Printed sheet on a desk, wordmark]

A self-signed sheet proves the bytes have not changed since signing. It does not prove who signed it. TILES says so on screen. QR codes point to a file. TILES is the file.

---

Notes:
- Do not state timing claims (for example "decode in under 500 ms") until measured.
- Record the Airplane Mode and tamper scenes on a real device.
- 20 seconds of margin under the 3-minute limit.
