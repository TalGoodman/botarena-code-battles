# Reviewer Report — M1 Card 5: Review & Merge Wave 2

## 2026-12-21

**Task:** t_ceb64fb5 — Review PR #2 (`feat/m1-web-and-bots` → `main`, head `53d7805`) and squash-merge if green and conformant with ARCHITECTURE.md + the M1 spec (TASKS.md).

**Verdict: APPROVE — merged.**

### Goal

Review the Wave 2 PR (web app, sample bots, language reference) against ARCHITECTURE.md and the Milestone 1 spec, verify tests/build/CI green, produce this report, then squash-merge into `main` and delete the feature branch.

### What Was Done

1. **PR state verified:** `gh pr view 2` → OPEN, MERGEABLE, mergeStateStatus CLEAN, head `53d7805241d7e89d30b1934285b108c314a68ee8` matches local checkout of `feat/m1-web-and-bots` (8 commits). GitHub Actions `verify` check **pass** (run 50818887703, 42s) — merged only after CI confirmed green, per the card.
2. **Diff review:** `main...HEAD` = 36 files, +3913/−20. File-by-file review against ARCHITECTURE.md §2–§6, §8, §11 and TASKS.md W2-A/W2-B.
3. **Scaffold integrity (§11):** `packages/lang/src/bytecode.ts`, `packages/vm/src/host.ts`, `packages/sim/src/types.ts` are **not touched** by the diff (absent from name-status). All package changes are additive:
   - `packages/lang/src/checker.ts` — `BUILTINS` table exported (contents byte-identical to the locked §6 signatures); re-exported from `index.ts`. New generator script + drift test only.
   - `packages/sim/src/engine.ts` — `runMatch` refactored into a private `matchGenerator` with a post-tick `yield`; `runMatch` now delegates (`runMatchStepped(...).result()`) with its locked signature frozen. The tick pipeline itself is unchanged (diff shows only the added yield + wrapper). The end-check gates the loop condition (`tick <= tickLimit && endReason === null`), so the final tick's snapshot is yielded before exit — `step()`/`finished`/`result()` semantics verified against the code. New `runMatchStepped`/`MatchStepper` exports are additive.
4. **Sample bots (W2-B):** 4 canonical opponents in `samples/` — turret (static sweeper), charger (spiral rush), sniper (3-arc scanner), evader (flee + circle) — each with a one-line strategy note, exercising distinct strategies per spec. `packages/sim/test/sample-bots.test.ts` proves all four compile clean, all 6 pairwise matches finish with no `bot_error`, and replays are deterministic.
5. **Language reference (W2-B):** `docs/language-reference.md` is auto-generated from the `BUILTINS` export + ARCHITECTURE.md §4.2/§4.4/§6, with a freshness test (`UPDATE_REFERENCE=1` regeneration; drift fails the suite). Content spot-checked against the locked contract: EBNF grammar verbatim, all 5 builtins (ids 0–4, arities, arg/return types), all 13 diagnostic codes E1001–E3008, and every §6 constant (SCAN_RANGE 1024, MAX_MOVE_SPEED 8, FIRE_COOLDOWN_TICKS 2, BULLET_TTL_TICKS 128, TANK_RADIUS 8, DEFAULT_MAX_ENERGY 100, bullet speed `6+6·power`, damage `10+20·power`, regen +1) — all match.
6. **Web app (W2-A):** Vite + PixiJS 8 renderer (tanks with heading + energy bar, bullets, walls, bounds), CodeMirror 6 editor with real line/col diagnostics from the locked checker, match flow (bot picking / arena / seed / tick hashes), play/pause/speed controls, per-bot debug console. `apps/web` imports `@botarena/lang` (per §2 graph) and `@botarena/sim` (the §2 diagram omits this edge, but TASKS.md W2-A explicitly requires tick snapshots from sim; direction is acyclic and spec-consistent). `match-controller.ts` is pure logic (no DOM/Pixi) driving `runMatchStepped` — unit-testable, event log capped.
7. **Determinism policy (§9):** grep of `packages/{lang,vm,sim}/src` found zero `Math.random`/`Date.now`/`performance.now`/`new Date` calls (only doc comments referencing the policy). The Wave 2 sim addition is a generator wrapper — no new RNG or clock reads.
8. **Quality gates:** no debug statements, no secrets, no conflict markers in changed sources; build emits only a chunk-size warning (informational, see Open Issues).
9. **Tests & CI (local re-run on head 53d7805):** `pnpm install --frozen-lockfile` ✓, `pnpm typecheck` ✓ (4 packages), `pnpm build` ✓, `pnpm test` → **92/92 passed** (lang 22, vm 24, sim 31, web 15) — matches the coder's gate exactly. Dev server smoke: `pnpm --filter @botarena/web dev` → HTTP 200, `<title>BotArena</title>`.
10. **Merge:** squash-merged PR #2 into `main`, feature branch deleted. `main` verified post-merge.

### Files Changed

Reviewed diff (36 files, +3913/−20):

- **apps/web (new):** `src/app.ts`, `src/main.ts` (M), `src/style.css`, `src/vite-env.d.ts`, `src/botscript/{diagnostics,language}.ts`, `src/render/pixi-arena.ts`, `src/samples.ts`, `src/sim/{match-controller,render-state}.ts`, `src/ui/{controls,debug-console,editor-panel,match-flow}.ts`; `test/{diagnostics,match-controller}.test.ts`; `vitest.config.ts`; `package.json` (M), `tsconfig.json` (M).
- **samples (new):** `turret.bot`, `charger.bot`, `sniper.bot`, `evader.bot`.
- **packages/lang (additive):** `src/checker.ts` (M, `BUILTINS` export), `src/index.ts` (M, re-export), `scripts/generate-language-reference.ts` (A), `test/reference.test.ts` (A, drift detection).
- **packages/sim (additive):** `src/engine.ts` (M, `matchGenerator` + `runMatchStepped`), `src/index.ts` (M, re-exports), `test/sample-bots.test.ts` (A), `test/stepped.test.ts` (A).
- **docs:** `language-reference.md` (A, auto-generated), `agent-reports/coder-wave2.md` (A), `agent-reports/INDEX.md` (M).
- **This run:** `docs/agent-reports/reviewer-wave2.md` (A), `docs/agent-reports/INDEX.md` (M) — committed on the feature branch pre-merge (same convention as Wave 1).
- **Untouched scaffolds (verified):** `packages/lang/src/bytecode.ts`, `packages/vm/src/host.ts`, `packages/sim/src/types.ts`.

### Tests & Results

| Suite | Result |
|---|---|
| `pnpm -r typecheck` | ✅ green |
| `pnpm -r build` | ✅ green (chunk-size warning only) |
| lang tests | ✅ 22/22 (incl. language-reference drift detection) |
| vm tests | ✅ 24/24 (unchanged from Wave 1) |
| sim tests | ✅ 31/31 (incl. stepped runner + sample-bot matches, deterministic replays) |
| web tests | ✅ 15/15 (diagnostics wiring, match controller) |
| Dev server smoke | ✅ HTTP 200, `<title>BotArena</title>` |
| GitHub Actions `verify` | ✅ pass on head `53d7805` (run 50818887703) |
| Total | **92/92 passed** |

### Open Issues

None blocking. Four non-blocking observations for the architect:

1. **§5.4 binary encoding scope conflict:** ARCHITECTURE.md §5.4 says "implement in Wave 2", but ROADMAP.md places shareable replay files (binary format per §5.4) under **Milestone 5 — Tooling & DX**, and TASKS.md — the declared source of truth for wave scope — does not list it under Wave 2. This PR correctly follows TASKS.md/ROADMAP.md; the §5.4 "Wave 2" note should be reconciled (likely a stale pointer to M5).
2. **§2 dependency diagram incomplete:** the locked graph shows `apps/web ──► lang` only, but the web app also imports `@botarena/sim` (required by TASKS.md W2-A's "tick snapshots from sim"). No cycle; direction follows the package hierarchy. The diagram should gain a `web ──► sim` edge.
3. **Cosmetic — language reference `energy` row:** the generated table shows argument type `number` for `energy()` despite arity 0 (inherited from the `BUILTINS` table's default `arg` field). Harmless; could be suppressed for zero-arity builtins in a future generator tweak.
4. **Bundle size:** Vite build warns the main chunk is 628 kB (PixiJS included). Informational — code-splitting/lazy-loading is a listed cross-cutting hardening item for later milestones, not an M1 acceptance criterion.