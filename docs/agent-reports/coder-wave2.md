# Coder Report — M1 Card 4: Wave 2 — Web App, Sample Bots & Language Reference

## 2026-12-21

**Task:** t_b599c77d — Build Wave 2 on top of merged Wave 1 (`main` @ `03b7b8c`): `apps/web` (Vite + PixiJS arena renderer + CodeMirror 6 BotScript editor), ≥4 sample BotScript opponents with match-integration tests, and an auto-generated `docs/language-reference.md`. Gate: `pnpm typecheck && pnpm build && pnpm test` green, CI green on PR, report + INDEX, push + PR (no merge).

**Branch:** `feat/m1-web-and-bots` → PR into `main`. Head after this run: `2b2fd05` (34 files, +3840/−20 vs `main`).

### Goal

Deliver the three Wave 2 workstreams, integrate them, get all quality gates green, and hand a reviewable PR to the reviewer card (t_ceb64fb5).

### What Was Done

This card spanned three dispatch runs; progress was banked as commits after each run so nothing was lost:

1. **Run 19 (banked, `c50105c` + `6490ec9`):** additive stepped-match API in sim (`runMatchStepped`/`MatchStepper` — thin driver over the single locked `matchGenerator` code path, so stepping never diverges from batch execution) + `BUILTINS` export from `@botarena/lang` as the single source of truth for the language reference; 4 canonical sample bots (`turret`, `charger`, `sniper`, `evader`), each with a one-line strategy note, previously verified to compile and run pairwise with zero `bot_error`.
2. **Run 20 (banked, `b023e21`):** the full `apps/web` application (20 files, +2807/−14) — re-verified green at the start of run 21 (build ✓, typecheck ✓, 15/15 tests ✓) before integration.
3. **Run 21 (this run):**
   - Cleaned the two stale run-20 subagent worktrees (lead directive: `wt/web` is the source of truth).
   - **Sample-bot integration tests** (`b4fa68e`): `packages/sim/test/sample-bots.test.ts` — 10 tests: each of the 4 samples compiles via `@botarena/lang` with `ok: true` and zero diagnostics; all 6 pairwise matches run to completion via `runMatch` (fixed seed, tickLimit 1500) with a defined result and **no `bot_error` events**; each match re-run produces identical tick hashes and result (determinism). Sim suite now 31/31.
   - **Auto-generated language reference** (`c3081a0`): `packages/lang/scripts/generate-language-reference.ts` renders `docs/language-reference.md` from its sources at runtime — builtins table from the `BUILTINS` export, grammar EBNF extracted verbatim from ARCHITECTURE.md §4.2, error-code table from §4.4 — plus curated semantics rules (§4.3) and example snippets. `packages/lang/test/reference.test.ts` fails on any drift ("doc is stale") and regenerates under `UPDATE_REFERENCE=1` (mirrors the existing golden-test pattern). Root script added: `pnpm gen:langref`. Lang suite now 22/22.
   - **Integration:** `wt/web` and the bots branch fast-forward merged; langref branch merged (`2b2fd05`). Zero conflicts — file sets were disjoint by design.
   - **Full Wave 2 gate executed** (see Tests & Results), dev server smoke-tested, this report + INDEX written, branch pushed, PR opened.

**Web app feature coverage (W2-A acceptance):**
- PixiJS 8 arena renderer: tanks as circle + heading indicator + energy bar, bullets, walls, arena bounds — driven by sim tick snapshots via `runMatchStepped` (`src/render/pixi-arena.ts`, `src/sim/render-state.ts`).
- CodeMirror 6 BotScript language with live diagnostics showing 1-based line/column from `compile()` (`src/botscript/`).
- Match flow: bot picking, arena, seed, tick limit, replay identity via tick hashes (`src/ui/match-flow.ts`, `src/sim/match-controller.ts`).
- Play / pause / speed controls (`src/ui/controls.ts`) and per-bot debug console (`src/ui/debug-console.ts`).
- 4 built-in sample bots selectable from the editor (`src/samples.ts`).
- Vitest: diagnostics (line/col/code assertions) + match-controller tests — 15/15.

**How to run (W2-A requires documenting this):**
```bash
pnpm install
pnpm --filter @botarena/web dev   # serves at http://localhost:5173
```
Verified in this run: dev server returned HTTP 200 with `<title>BotArena</title>` and the app entry wired.

### Files Changed

34 files, +3840/−20 vs `main` (`03b7b8c`):

- **apps/web (new, W2-A):** `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/{main,app}.ts`, `src/style.css`, `src/vite-env.d.ts`, `src/botscript/{language,diagnostics}.ts`, `src/render/pixi-arena.ts`, `src/sim/{match-controller,render-state}.ts`, `src/ui/{controls,debug-console,editor-panel,match-flow}.ts`, `src/samples.ts`, `test/{diagnostics,match-controller}.test.ts`.
- **samples (new, W2-B):** `turret.bot`, `charger.bot`, `sniper.bot`, `evader.bot` — each with a one-line strategy note.
- **packages/sim:** `src/engine.ts` (+`runMatchStepped`/`MatchStepper`, additive), `src/index.ts` (exports), `test/sample-bots.test.ts` (new, 10 tests), `test/stepped.test.ts` (new, stepped-API tests from run 19).
- **packages/lang:** `src/checker.ts`/`src/index.ts` (+`BUILTINS` export, additive), `scripts/generate-language-reference.ts` (new), `test/reference.test.ts` (new).
- **docs:** `language-reference.md` (new, auto-generated), `agent-reports/coder-wave2.md` (this file), `agent-reports/INDEX.md` (M).
- **root:** `package.json` (+`gen:langref` script), `.gitignore`, `pnpm-lock.yaml` (web deps: Vite, PixiJS 8, CodeMirror 6).
- **Untouched (verified):** `packages/lang/src/bytecode.ts`, `packages/vm/src/host.ts`, `packages/sim/src/types.ts` scaffolds; no locked signatures changed — all package changes are additive exports/new files per ARCHITECTURE.md §11.

### Tests & Results

Wave 2 gate, all green on head `2b2fd05` after `pnpm install --frozen-lockfile`:

| Gate | Command | Result |
|---|---|---|
| Typecheck | `pnpm typecheck` (`pnpm -r typecheck`) | ✓ exit 0 |
| Build | `pnpm build` (`pnpm -r build`) | ✓ exit 0 |
| Tests | `pnpm test` (`pnpm -r test`) | ✓ **92/92** — lang 22, vm 24, sim 31, web 15 |
| Dev server | `pnpm --filter @botarena/web dev` + curl | ✓ HTTP 200, `<title>BotArena</title>` |
| Sample bots | compile + 6 pairwise matches | ✓ 0 diagnostics, no `bot_error`, deterministic replays |
| Language reference | freshness test | ✓ in sync with `BUILTINS` + ARCHITECTURE.md §4.2/§4.4 |
| CI | GitHub Actions `verify` on PR | see PR checks (workflow: frozen-lockfile install + typecheck + build + test) |

### Open Issues

- **CI status on the new PR** must be confirmed green by the reviewer card (t_ceb64fb5); the workflow mirrors the locally-green gate commands.
- **v0 type-checking limits are by design** (ARCHITECTURE.md §4.3): assignment and parameter types are not checked until v1 hardening; `E3008` is reserved and never emitted (codegen bugs throw instead). Both are documented in the language reference, not bugs.
- **No browser E2E** for the web app — M1 scope is unit tests + dev-server smoke (TASKS.md §12 excludes debugger/replay UI hardening); PixiJS rendering is covered indirectly via render-state/match-controller unit tests.
- Two prior runs crashed on context limits after banking their work (runs 19, 20); all banked commits were re-verified green before integration, so no work was lost or trusted blindly.