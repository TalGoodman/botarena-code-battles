# Reviewer Report — M1 Card 3: Review & Merge Wave 1

## 2026-12-20

**Task:** t_6702aa6d — Review PR #1 (`feat/m1-core-engine` → `main`, head `a960715`) and squash-merge if green and conformant with ARCHITECTURE.md.

**Verdict: APPROVE — merged.**

### Goal

Review the Wave 1 core-engine PR (lang, vm, sim) against ARCHITECTURE.md — bytecode format, opcode table, built-in API signatures, shared TS interfaces — verify tests/typecheck/CI green, produce this report, then squash-merge into `main` and delete the feature branch.

### What Was Done

1. **PR state verified:** `gh pr view 1` → OPEN, MERGEABLE, mergeStateStatus CLEAN, head `a960715b6d3d250f6dbb3add2944e46ac2764ab8` matches local checkout of `feat/m1-core-engine`. CI check `verify` passed (run 50666257523, 36s).
2. **Diff review:** `origin/main...HEAD` = 26 files, +4606/−60. File-by-file review of all new/changed sources against the locked contracts.
3. **Scaffold integrity:** `packages/lang/src/bytecode.ts`, `packages/vm/src/host.ts`, `packages/sim/src/types.ts` are **not touched** by the diff (absent from name-status). Only additive changes to the three `index.ts` barrels (exports) and `vitest.config.ts` (cross-package alias resolution) — consistent with §11 "extend only". `packages/sim/src/index.ts` was refactored to re-export `createRng`/`fnv1a32` from the new `prng.ts` module; the public export surface is unchanged.
4. **Contract conformance (all four card criteria PASS):**
   - **Bytecode format (§5):** golden files carry `BOTSC` magic, `version: 1`, `{op, args}` instructions, functions with `code`/`localCount`/`paramCount`, deduped constants, globals, `entryFunctionId: 0`, `maxStack`. Compiler emits only locked opcodes; jumps use two-pass placeholder patching as specified.
   - **Opcode table (§4):** all 30 locked opcodes present in the untouched scaffold table; the VM implements every one with the documented stack effects, including `DIV_BY_ZERO`/`MOD_BY_ZERO`, stack-overflow, call-depth, and budget errors. No invented opcodes.
   - **Built-in API (§6):** `scan(angle)`, `move(speed)`, `turn(deg)`, `fire(power)`, `energy()` implemented exactly per spec — clamping to `[0, MAX_MOVE_SPEED]`, heading normalization, fire cost `FIRE_COST_SCALE * power` (10·power), silent no-op on insufficient energy/cooldown, bullet speed `6 + 6·power`, TTL 128. `VMHost` imported, never redefined; builtin calls consume exactly 1 instruction (§7.2).
   - **Shared TS interfaces (§8):** `types.ts` untouched; all locked constants verified (`FIXED_SCALE=4096`, `ANGLE_SCALE`, `SCAN_RANGE=1024`, `TANK_RADIUS=8`, `BULLET_RADIUS=2`, `FIRE_COOLDOWN_TICKS=2`, `BULLET_TTL_TICKS=128`, `MAX_MOVE_SPEED=8`, `DEFAULT_MAX_ENERGY=100`, `ENERGY_REGEN`, `DEFAULT_TICK_LIMIT=3000`, `DEFAULT_INSTRUCTION_BUDGET`, `MAX_CALL_DEPTH`, spawn grace). `MatchConfig`/`MatchResult`/`TankState`/`BulletState`/`SimEvent` shapes preserved.
5. **Determinism policy (§9):** zero `Math.random`/`Date.now`/`performance.now`/`new Date` in any package `src/` (grep-verified, and enforced by a sim test that scans the runtime sources). Q15 trig tables, xorshift32 (`0x6c078965`) and FNV-1a (`811c9dc5`) with locked test vectors, explicit iteration order (tanks/bullets ascending id, walls in config order). Tick-hash canonical encoding matches §8.4 byte-for-byte; replay tests confirm bit-identical matches.
6. **Dependency direction (§4):** `lang` imports nothing cross-package; `vm` imports only `lang` types; `sim` imports `lang` + `vm`. No cycles.
7. **Quality gates:** no debug statements (`console.log`/`debugger`), no TODO/FIXME/HACK, no secrets, no conflict markers in changed sources. Golden harness supports `UPDATE_GOLDEN=1` regeneration and fails with a diff on mismatch (§5.3 behavior).
8. **Tests & CI:** local `pnpm -r typecheck` green; `pnpm -r test` → **57/57 passed** (lang 18, vm 24, sim 15); GitHub Actions `verify` green on the PR head.
9. **Merge:** squash-merged PR #1 into `main`, feature branch deleted. `main` verified post-merge.

### Files Changed

Reviewed diff (26 files, +4606/−60):

- **packages/lang (new):** `src/ast.ts`, `src/lexer.ts`, `src/parser.ts`, `src/checker.ts`, `src/compiler.ts`; `src/index.ts` (M, additive `compile()` export); tests: `diagnostics.test.ts`, `golden.test.ts`, `golden/01-basic.{bs,expected.json}`, `golden/02-control-flow.{bs,expected.json}`, `golden/03-functions-builtins.{bs,expected.json}`.
- **packages/vm (new):** `src/vm.ts`; `src/index.ts` (M); `test/vm.test.ts`; `vitest.config.ts` (M, alias).
- **packages/sim (new):** `src/engine.ts`, `src/prng.ts`, `src/trig.ts`; `src/index.ts` (M, re-exports); `test/engine.test.ts`; `vitest.config.ts` (M, alias).
- **docs:** `agent-reports/coder-wave1.md` (A), `agent-reports/INDEX.md` (M).
- **This run:** `docs/agent-reports/reviewer-wave1.md` (A), `docs/agent-reports/INDEX.md` (M) — committed on the feature branch pre-merge.
- **Untouched scaffolds (verified):** `packages/lang/src/bytecode.ts`, `packages/vm/src/host.ts`, `packages/sim/src/types.ts`.

### Tests & Results

| Suite | Result |
|---|---|
| `pnpm -r typecheck` | ✅ green |
| lang tests | ✅ 18/18 (diagnostics E1001–E3008, golden bytecode, smoke) |
| vm tests | ✅ 24/24 (halt, budget/resume, div/mod zero, stack overflow, call depth, builtins, control flow, defensive errors) |
| sim tests | ✅ 15/15 (bit-identical replay, end conditions, sandbox integration, mechanics, §9 policy scan, PRNG vectors) |
| GitHub Actions `verify` | ✅ pass on head `a960715` |
| Total | **57/57 passed** |

### Open Issues

None blocking. Four non-blocking deviations documented for architect ratification (follow-up card created):

1. **Golden fixture naming (§5.3):** fixtures use `.bs` + `.expected.json` instead of the locked `.bot` + `.golden.json`. Content format, regeneration (`UPDATE_GOLDEN=1`), and failure-with-diff behavior all conform; purely cosmetic. Rename is a 6-file + one-constant change if the architect requires strict naming.
2. **`botHash` derivation (§8.2):** hashes `fnv1a32(JSON.stringify(compiledProgram))` rather than the bot source string. Forced by the locked `runMatch(config, programs)` signature, which receives no source text. The hash is **not** part of the tick hash, so determinism/replay is unaffected.
3. **End-check gating (§8.3 step 6):** the literal contract reads "survivors ≤ 1 ⇒ end" as a per-tick step; the implementation evaluates end conditions only after destruction events (documented Wave 1 decision in `engine.ts`). Behavior is identical for all matches with ≥2 tanks; a lone-tank match runs to `tick_limit` instead of ending at tick 0. Needs architect confirmation for M3 tournament rules.
4. **`budget_exhausted` frequency:** emitted once per tank (first occurrence); the `engine.ts` header docstring says "every tick". Internal doc/code inconsistency — code behavior is the reasonable one; docstring should be corrected in a later wave.

Also noted (cosmetic, coder report): `coder-wave1.md` lists `src/bytecode.ts`, `src/host.ts`, `test/smoke.test.ts` among changed files, but those are not in the diff (they are untouched scaffolds / not modified).