---
inclusion: manual
---

# Kiroween 2026 — Submission Runbook

Use this file when preparing the Devpost submission, the demo video, or the Kiro usage write-up. It is manual-inclusion on purpose so it does not load during normal coding sessions.

Official sources checked 1 December 2026:

- Rules: <https://kiroween.devpost.com/rules>
- FAQ: <https://kiroween.devpost.com/details/faqs>
- Kiro docs — Specs: <https://kiro.dev/docs/specs/>
- Kiro docs — Steering: <https://kiro.dev/docs/steering/>
- Kiro docs — Hooks: <https://kiro.dev/docs/hooks/>
- Kiro docs — Correctness/PBT: <https://kiro.dev/docs/specs/correctness/>
- Kiro docs — Custom agents: <https://kiro.dev/docs/custom-agents/creating/>

## Hard requirements

| Requirement | Status gate |
|---|---|
| Public **GitHub** repo (not GitLab/Bitbucket) | Must be public before submission |
| OSI licence file visible in the repo About section | Add `LICENSE` (MIT or Apache-2.0) and select it in GitHub |
| `.kiro/` at repo root, not gitignored | Keep `specs/`, `steering/`, `hooks/`, `agents/` committed |
| Working app URL | Deploy static export; keep it live until 29 Jan 2027 |
| Text description | Explain the problem, audience, and core loop |
| Demo video < 3 minutes, public on YouTube | Show the app on the intended device |
| Kiro usage write-up | Cover specs, steering, hooks, PBT, custom agents |
| Category | **Resurrection** |
| No unlicensed trademarks/music | Use original or licensed assets only |

## Judging criteria (20% each)

1. **Potential Impact** — real problem, real audience, demo proves it, useful/accessible.
2. **Technological Implementation** — depth and variety of Kiro use, deliberate AI development strategy, experimentation.
3. **Design** — complete, coherent product, not a proof of concept; intuitive and polished.
4. **Innovation/Idea** — novel concept, unusual technologies/resources combined.
5. **Presentation** — end-to-end video, clear problem/audience/why, memorable.

## Kiro usage write-up — evidence to cite

Use concrete artefacts, not adjectives:

- **Spec-driven development:** `.kiro/specs/tiles-engine/` — requirements → design → tasks. Point to the 6-byte header requirement, payload v2, task DAG, and the tamper property. Explain that the spec was written before the UI and constrained the codec.
- **Steering:** `.kiro/steering/product.md`, `tiles-architecture.md`, `tiles-standards.md`, `tiles-scope.md` — product thesis, hard constraints, untrusted-content rules, print calibration, scope discipline. Mention one bug the steering prevented (e.g. the old human-readable header vs binary header conflict).
- **Agent hooks:** `.kiro/hooks/verify-codec.json` — tests + typecheck on codec/crypto saves and after each spec task. Note that hooks are agent-save triggered, not manual-save triggered, and that the PBT suite is the gate.
- **PBT:** P1 round-trip, P2 order independence, P3 tamper sensitivity, P4 duplicate idempotence, P5 incomplete safety, P6 issuer-key tamper. Explain that a binary codec is the textbook PBT domain because the input space is combinatorial.
- **Custom agents:** `.kiro/agents/codec-verifier.md` (codec trust-boundary review) and `.kiro/agents/submission-reviewer.md` (rubric scoring). Be honest about which were used in the build.
- **Surfaces used:** Kiro IDE; mention CLI/Web only if actually used.
- **What failed / what changed:** a short, honest example (e.g. print calibration showed 1-inch v20 tiles were too dense at 300 DPI; chunk size/tile size changed).

## Video shot list (target 2:40)

| Time | Shot | Message |
|---|---|---|
| 0:00 | Title card + 1974 microfiche image / 2026 phone | "Microfiche died because it needed a $5,000 reader. Now everyone has one." |
| 0:15 | Phone in Airplane Mode, Wi-Fi off | Zero network, real device |
| 0:25 | Point camera at printed/laptop TILES sheet | Grid locks A1→C4, `TILES: 012 / 012` |
| 0:40 | Dossier boots | `SIG OK · SELF-SIGNED`, issuer fingerprint, doc hash |
| 0:55 | Scan tampered copy | Crimson `SIGNATURE MISMATCH`, no content |
| 1:10 | Studio | Paste text, live capacity meter, A6→A4, PNG/PDF |
| 1:30 | Zine / Manual / Archive | Lens, search, file tree — 10 seconds each max |
| 1:55 | Landing page dropzone | Drag a PNG, telemetry `11.4 KB INK → 52.8 KB RAW / 0 NETWORK REQUESTS` |
| 2:10 | Kiro artefacts | Spec, steering, hook, PBT output |
| 2:25 | Close | "Physical memory. No server. No link rot." |

Keep the video under 3:00. Judges are not required to watch past 3:00. Record the actual device, not a simulator.

## Submission checklist

- [ ] `LICENSE` added and visible in GitHub About.
- [ ] `.kiro/` committed; `git check-ignore .kiro` returns nothing.
- [ ] README has run instructions, demo URL, and architecture summary.
- [ ] App deployed and tested in a private/incognito window.
- [ ] Airplane Mode test recorded.
- [ ] Five demo sheets (including the tampered dossier) generated and committed.
- [ ] Tampered dossier demo verified.
- [ ] Video uploaded to YouTube as public, under 3:00.
- [ ] Devpost text description written.
- [ ] Kiro usage write-up written.
- [ ] Category selected: Resurrection.
- [ ] Submission saved before 4 Dec 2026, 2:00 PM PT.
