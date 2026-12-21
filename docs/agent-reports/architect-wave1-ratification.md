# Architect Report — M1 Wave 1: Ratification of Reviewer-Flagged Contract Deviations

## 2026-12-21

**Task:** t_8acdcbae — Ratify (or issue fix directives for) the four non-blocking deviations the Wave 1 reviewer documented in `docs/agent-reports/reviewer-wave1.md` (Open Issues) against ARCHITECTURE.md.

**Verdict: ALL FOUR DEVIATIONS RATIFIED.** Three are resolved by spec amendments to ARCHITECTURE.md (the spec now documents what Wave 1 actually built); one (fixture naming) is resolved by renaming the fixtures to conform to the locked §5.3. No engine behavior changed.

### Decisions at a glance

| # | Deviation | Decision | Action taken |
|---|---|---|---|
| 1 | Golden fixture naming (§5.3): `.bs` + `.expected.json` vs locked `.bot` + `.golden.json` | **Rename fixtures** — code conforms to the locked spec | `git mv` 6 fixture files; updated the two extension references in `golden.test.ts` |
| 2 | `botHash = fnv1a32(JSON.stringify(compiledProgram))` instead of hashing bot source (§8.2) | **Accept as-is** — spec amended to document the compiled-program derivation | ARCHITECTURE.md §8.2 `TankState.botHash` comment rewritten |
| 3 | End conditions evaluated only after destruction events, not as an unconditional per-tick step (§8.3 step 6) | **Ratify implementation** — spec amended to codify the gating; M3 constraint recorded | ARCHITECTURE.md §8.3 step 6 rewritten |
| 4 | `budget_exhausted` emitted once per tank (first occurrence) vs engine.ts docstring "every tick" (§7.3) | **Accept code behavior** — spec clarified; docstring fix deferred to a later wave (cosmetic) | ARCHITECTURE.md §7.3 item 3 clarified |

### 1. Golden fixture naming (§5.3) — RENAMED

**Flagged:** fixtures were `NN-name.bs` + `NN-name.expected.json`; the locked §5.3 says `NN-name.bot` + `NN-name.golden.json`. Content format, `UPDATE_GOLDEN=1` regeneration, and fail-with-diff behavior all conformed.

**Decision: rename the fixtures to the locked names.** Rationale:

- §5.3 is locked; the spec is the source of truth and the implementation should conform to it, not the reverse.
- The repo already uses `.bot` for BotScript source everywhere else (`samples/turret.bot`, `samples/charger.bot`, `samples/sniper.bot`, `samples/evader.bot`). Amending §5.3 to `.bs` would have created two extensions for the same language — exactly the drift the locked spec exists to prevent.
- The rename is mechanical and fully verifiable: 6 files (`git mv`, history preserved) + 2 extension references in `golden.test.ts` (the fixture filter and the expected-file path derivation). No other code, docs, or tooling references the old names (grep-verified; the only remaining mentions are in past agent reports, which are historical records and are not rewritten).

**Changed:**

- `packages/lang/test/golden/01-basic.bs` → `01-basic.bot` (and `02-control-flow`, `03-functions-builtins` likewise)
- `packages/lang/test/golden/01-basic.expected.json` → `01-basic.golden.json` (and the other two)
- `packages/lang/test/golden.test.ts`: `endsWith('.bs')` → `endsWith('.bot')`; `replace(/\.bs$/, '.expected.json')` → `replace(/\.bot$/, '.golden.json')`

§5.3 itself is unchanged — it already specified the names now used.

### 2. `botHash` derivation (§8.2) — ACCEPTED, SPEC AMENDED

**Flagged:** `botHash = fnv1a32(JSON.stringify(compiledProgram))` (engine.ts, `TankState` construction) instead of hashing bot source text. Forced by the locked `runMatch(config, programs)` signature, which receives compiled programs and no source. The hash is not part of the tick hash.

**Decision: accept as-is; amend the §8.2 comment to document the actual derivation.** Rationale:

- The locked `runMatch(config, programs)` boundary receives compiled programs; source text is not available there. Widening the signature to carry source would be a contract change rippling through every caller (tests, web app, future tournament runner) for a cosmetic identity field — not worth it.
- Hashing the compiled program is arguably the *more correct* replay identity: it identifies the exact program that executed. It is deterministic (the compiler emits objects with stable field order; `JSON.stringify` preserves insertion order; the compiler dedupes constants in first-appearance order).
- `botHash` is not part of the §8.4 tick-hash canonical encoding, so determinism and replay verification are unaffected either way.

**Changed:** ARCHITECTURE.md §8.2 `TankState.botHash` comment now reads: `fnv1a32(JSON.stringify(compiledProgram))` hex — replay identity; notes the locked-signature constraint and that the field is outside the tick hash.

**Future option (not required):** if a later milestone needs source-level identity (e.g., displaying the original source in replay UI), add it at the API layer (e.g., an optional `source` field on the match-request payload) rather than widening `runMatch`.

### 3. End-condition gating (§8.3 step 6) — RATIFIED, SPEC AMENDED

**Flagged:** the literal contract reads "survivors ≤ 1 ⇒ end" as a per-tick step; the implementation evaluates end conditions only after destruction events (documented in engine.ts). Identical behavior for matches with ≥ 2 tanks; a lone-tank match runs to `tick_limit` instead of ending at tick 0.

**Decision: ratify the implementation; amend §8.3 step 6 to codify the gating.** Rationale:

- Survivor count can only decrease via `tank_destroyed` events. For any match starting with ≥ 2 tanks, gating the end check on "a destruction occurred this tick" is **behaviorally identical** to an unconditional per-tick survivors check — the check can only ever flip to true on a tick where a destruction happened.
- The only divergence is the degenerate lone-tank match: under the literal reading it would end at tick 0/1 with `last_stand`; under the ratified behavior it runs to `tick_limit` as a draw. A "winner" of a match with a single tank is meaningless, and running the degenerate case to the limit is well-defined, observable, and already documented in engine.ts. Changing the engine to end lone-tank matches immediately would be a behavior change requiring test churn for zero practical benefit.
- **M3 constraint (recorded in the spec amendment):** tournament play must always pair ≥ 2 tanks per match. Round-robin/bracket scheduling guarantees this by construction, so the degenerate case never arises in tournaments. M3 tournament rules may rely on the ratified "end after destruction events" semantics.
- Verified against the implementation: `sim.events` is reset at the top of every tick (`engine.ts` tick loop), so the end check's `ctx.events.some(e => e.type === 'tank_destroyed')` is strictly per-tick, and the `t == tickLimit` branch is unconditional.

**Changed:** ARCHITECTURE.md §8.3 step 6 rewritten to state the destruction-gated end check, the ≥ 2-tank equivalence argument, the lone-tank degenerate case, and the M3 scheduling constraint.

### 4. `budget_exhausted` frequency (§7.3) — ACCEPTED, SPEC CLARIFIED; DOCSTRING DEFERRED

**Flagged:** the engine emits `budget_exhausted` once per tank (first occurrence, tracked by a `budgetNotified` flag) while the engine.ts header docstring says "every tick a bot terminates with that status".

**Decision: accept the code behavior (once per tank, first occurrence); clarify §7.3.** Rationale:

- Per-tick re-emission would spam the event log for every looping bot on every tick — the event is explicitly "for observability only" (§7.3), and a single first-occurrence marker is the observability-friendly behavior.
- The spec did not previously mandate a frequency, which is what allowed the drift. §7.3 item 3 now states explicitly: once per tank, on the tick it first occurs; a looping bot is not re-emitted every tick.

**Deferred (cosmetic, per the card):** the engine.ts header docstring ("emitted on every tick a bot terminates with that status") still contradicts both the code and the amended §7.3. It is a comment-only change in `packages/sim` (Wave 1-owned source) and is **filed as follow-up coder card t_da533f3e** to correct alongside any other sim touch. No behavior is affected in the meantime.

### Other reviewer notes

- **`coder-wave1.md` file-list inaccuracy** (listed `src/bytecode.ts`, `src/host.ts`, `test/smoke.test.ts` as changed; they are untouched scaffolds / not in the diff): acknowledged. Past agent reports are historical records and are not rewritten; future coder reports must list only files actually in the diff. The Wave 1 reviewer's own verification (scaffolds absent from the diff) stands.
- **Parent-handoff CI head discrepancy** (`12ab5db` in the handoff metadata vs `a960715…` in the reviewer report): the reviewer report is authoritative — it quotes `gh pr view 1` output showing head `a960715b6d3d250f6dbb3add2944e46ac2764ab8` with CI `verify` green (run 50666257523). The handoff metadata appears to have recorded a stale/incorrect SHA. No action required.

### Files changed (this card)

| File | Change |
|---|---|
| `packages/lang/test/golden/*.bs` → `*.bot` (3 files) | `git mv` rename to locked §5.3 names |
| `packages/lang/test/golden/*.expected.json` → `*.golden.json` (3 files) | `git mv` rename to locked §5.3 names |
| `packages/lang/test/golden.test.ts` | 2 extension references updated to `.bot` / `.golden.json` |
| `ARCHITECTURE.md` | §7.3 item 3 clarified (budget_exhausted frequency); §8.2 `botHash` comment rewritten; §8.3 step 6 rewritten (end-check gating + M3 constraint) |
| `docs/agent-reports/architect-wave1-ratification.md` | this report |
| `docs/agent-reports/INDEX.md` | new row |

No engine, VM, compiler, or web-app behavior changed. Scaffolds (`bytecode.ts`, `host.ts`, `types.ts`) untouched.

### Verification

- `pnpm --filter @botarena/lang test` → green after the rename (golden fixtures found under new names, byte-identical output).
- `pnpm -r typecheck` → green (4 packages).
- `pnpm -r test` → **92/92 passed** (lang 22, vm 24, sim 31, web 15) — all packages green on the post-rename tree.
- Grep-verified no remaining `.bs` / `.expected.json` references in `packages/`, `apps/`, `docs/`, or root docs (past agent reports excluded as historical).

### Follow-ups

1. **Follow-up coder card t_da533f3e** (filed with this ratification): correct the engine.ts header docstring (`budget_exhausted` "every tick" → once per tank, first occurrence). Comment-only, cosmetic.
2. **M3 tournament rules:** rely on the ratified end-check semantics (destruction-gated); scheduling must pair ≥ 2 tanks per match (now recorded in §8.3 step 6).
3. No follow-up coder card needed for deviation #1 — the rename was executed directly in this card as the task authorized.