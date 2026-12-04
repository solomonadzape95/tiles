# How TILES uses Kiro

TILES was built spec-first, with Kiro as the engineering layer rather than a chat autocomplete. The repository keeps the evidence in `.kiro/` at the root.

## Spec-driven development

The active spec is `.kiro/specs/tiles-engine/`:

- `requirements.md` — 22 EARS-style requirements. The codec, trust model, security, renderer depth, and `.fiche` container are all specified before implementation.
- `design.md` — payload v2, type signatures, encode/decode sequences, trust-state table, sheet math, stream protocol, CSP, print calibration, and Kiro workflow.
- `tasks.md` — 21 tasks with verification commands, requirement traceability, and a dependency DAG.

The spec caught a real contradiction before it became code: an early steering draft described a human-readable `FICHE/v1/...` chunk header, while the implementation and binary design used a 6-byte header. The steering was corrected and the binary format is now the only source of truth.

The codec was implemented against the spec, not the other way around. The PBT requirements (P1–P6) were written before the tests, and the v2 payload migration was gated as Task 14 before any UI work.

## Steering docs

Always-on steering:

- `product.md` — the microfiche thesis, audience, four utilities, voice, non-goals.
- `tiles-architecture.md` — zero-server guarantee, codec trust boundary, untrusted-content safety, industrial-catalogue palette, and print tints vs app colours.
- `tiles-standards.md` — exact 6-byte header, payload v2, trust states, P1–P6, sheet capacity, sanitization, print calibration, Kiro workflow.
- `tiles-scope.md` — P0/P1/P2 scope discipline for the 3-day build.

Manual steering:

- `kiroween-submission.md` — submission checklist, Kiro write-up prompts, and a 2:40 video shot list.

The steering is written as constraints, not documentation. For example, `tiles-standards.md` says a self-signed fiche must display `SIG OK · SELF-SIGNED`, never a bare `VERIFIED`; the Viewer implements that exact label.

## Agent hooks

`.kiro/hooks/verify-codec.json`:

1. `verify-codec-on-save` — `PostFileSave` on `src/lib/(fiche-codec|crypto-utils|keypair-store|pin-store|fiche-file).ts`; runs the codec unit + PBT suite and `tsc --noEmit`.
2. `verify-after-spec-task` — `PostTaskExecution`; runs `npm test && npx tsc --noEmit` after each spec task.

The legacy duplicate hook is disabled (`"enabled": false`) so a save does not run the suite twice. Note: Kiro file hooks fire on agent-made saves, not manual editor saves; manual changes require `npm test` before commit.

## Property-based testing

P1–P6 live in `src/lib/__tests__/fiche-codec.property.test.ts`:

| Property | Invariant |
|---|---|
| P1 | `decode(encode(m))` returns `m` with `status: 'verified'` |
| P2 | Any chunk permutation decodes identically |
| P3 | Any single-byte payload flip yields `tampered` |
| P4 | Duplicate chunks are idempotent |
| P5 | A proper subset yields `incomplete`, never `tampered` |
| P6 | Any issuer-key byte flip yields `tampered` |

A binary codec is a natural PBT domain: the input space is combinatorial, and example tests systematically miss byte positions, chunk permutations, and partial scans. P5 in particular encodes a product rule — an incomplete scan must never accuse a valid document of forgery — that is easy to break with a boolean result type.

The suite also includes a real `fflate` + Web Crypto integration test, demo-fiche verification, `.fiche` container tests, chunk/payload round-trips, and malicious Markdown/SVG sanitization tests.

## Custom agents

- `.kiro/agents/codec-verifier.md` — read-only codec trust-boundary review. It checks the frozen header, payload v2, trust states, and P1–P6, then reports `[BLOCKER]` / `[RISK]` / `[NIT]`.
- `.kiro/agents/submission-reviewer.md` — read-only Kiroween rubric and compliance audit.

## Honest limitations

- The Kiro spec was iterated after the first implementation; the v2 payload migration was a deliberate breaking change made before UI work, not a retrofit.
- Optical Stream is specified as a P2 stretch and is not implemented. The `.fiche` container covers file transport.
- A4 PNG import needed `tryDownscale: false`; an early headless test recovered 16/20 A4 tiles when downscaled. A6 is the reliable demo format.
- The demo keypair is public and development-only.

## Surfaces used

Kiro IDE for specs, steering, hooks, and agent execution. No MCP servers or Powers were used; the work focuses on the spec/steering/hook/PBT loop that the rubric explicitly evaluates.
