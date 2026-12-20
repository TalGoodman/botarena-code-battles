# Agent Report — coder

## 2026-12-20 — M1 Card 2: Wave 1 Core Engine — lang, vm, sim (t_7a29e1cd)

### Goal
Implement Milestone 1 Wave 1 core engine for BotArena on branch `feat/m1-core-engine` per the locked `ARCHITECTURE.md` contract from Card 1: the BotScript v0 language toolchain (`packages/lang`), the sandboxed bytecode VM (`packages/vm`), and the deterministic 2D arena simulation (`packages/sim`). Determinism is a hard requirement (§8/§9): zero `Math.random`, zero clock reads in runtime paths, fixed-point arithmetic, explicit iteration order, and a replay test proving identical inputs produce bit-for-bit identical matches.

### What Was Done
Work was fanned out to three parallel worktree subagents (one per package), then integrated, tested to green, and committed on a single feature branch.

1. **`packages/lang` — BotScript v0 lexer, parser, type checker, bytecode compiler.**
   - `lexer.ts`: tokenizer for numbers, booleans, identifiers, operators, and comments.
   - `parser.ts`: recursive-descent parser producing a typed AST (`ast.ts`) for variables, `if/else`, `while`, functions, and expressions.
   - `checker.ts`: static type checker emitting diagnostics with **line and column** numbers (`E1001`/`E1002` parse, `E2001`–`E2003` type errors).
   - `compiler.ts`: lowers the checked AST to the locked bytecode format (`bytecode.ts` — `BOTSC` magic, version 1, constants/globals/functions layout, fixed-hex opcode table).
   - `index.ts`: `compile(source)` entry point returning `{ ok, program, diagnostics }`.
   - **Golden-file tests**: three source/expected pairs (`01-basic`, `02-control-flow`, `03-functions-builtins`) plus diagnostics tests and a smoke test.

2. **`packages/vm` — sandboxed bytecode VM with a fixed per-tick instruction budget.**
   - `vm.ts`: interpreter over the bytecode program; a hard instruction budget guarantees an infinite loop can never freeze a match (budget exhaustion halts the bot and emits `budget_exhausted`).
   - Built-in bindings for `scan(angle)`, `move(speed)`, `turn(deg)`, `fire(power)`, `energy()` routed through the `VMHost` interface (`host.ts`).
   - Unit tests covering arithmetic, control flow, functions, budget exhaustion, and host integration.

3. **`packages/sim` — deterministic 2D arena physics.**
   - `prng.ts`: locked §8 primitives — FNV-1a 32-bit hashing (`fnv1a32`, `fnv1a32str`) and a seeded xorshift32 RNG (`createRng`).
   - `trig.ts`: Q15 int16 sin/cos lookup tables (360 000 millidegree entries) so runtime trig is pure integer arithmetic.
   - `engine.ts`: `runMatch()` — per-tick VM execution, fire/move/turn/scan builtins, wall collision, bullet physics, energy gating + fire cooldown, and the three end conditions (`last_stand`, `tick_limit`, `all_destroyed`). Emits per-tick `fnv1a32` replay hashes over a canonical tank/bullet state (events excluded).
   - `types.ts`: locked constants (`FIXED_SCALE = 4096`, `TANK_RADIUS = 8`, `BULLET_RADIUS = 2`, `SCAN_RANGE = 1024`, `FIRE_COOLDOWN_TICKS = 2`, etc.) and state/event types.
   - **Replay test**: identical bots + identical seed produce bit-for-bit identical `tickHashes` across runs.
   - **Determinism-policy test (§9)**: strips comments from every `src/*.ts` and asserts no `Math.random`, `Date.now`, `performance.now`, or `new Date(` in runtime paths.

4. **Integration & fixes during bring-up.** Three sim defects surfaced during integration and were fixed:
   - End-of-match check fired `last_stand` on tick 1 for lone-tank matches; now `last_stand`/`all_destroyed` are only evaluated on ticks where a `tank_destroyed` event occurred, otherwise the match runs to `tick_limit`.
   - The replay fixture destroyed a tank before the tick limit; fixture `maxEnergy` raised so the replay exercises the full pipeline.
   - The energy-gating test expectation was wrong (regen applies on cooldown-blocked ticks); corrected the expectation to the spec-consistent `[1, 3, 6]` shot trace.
   - Removed a scratch debug test (`dbg.test.ts`).

### Files Changed
Branch `feat/m1-core-engine` (base `cb8dbdd`), 24 files, +4550 / −60:
- `packages/lang`: `src/ast.ts`, `src/bytecode.ts`, `src/checker.ts`, `src/compiler.ts`, `src/index.ts`, `src/lexer.ts`, `src/parser.ts`; `test/diagnostics.test.ts`, `test/golden.test.ts`, `test/golden/01-basic.bs`, `01-basic.expected.json`, `02-control-flow.bs`, `02-control-flow.expected.json`, `03-functions-builtins.bs`, `03-functions-builtins.expected.json`
- `packages/vm`: `src/host.ts`, `src/index.ts`, `src/vm.ts`; `test/smoke.test.ts`, `test/vm.test.ts`; `vitest.config.ts`
- `packages/sim`: `src/engine.ts`, `src/index.ts`, `src/prng.ts`, `src/trig.ts`; `test/engine.test.ts`; `vitest.config.ts`
- Commits: `c201ae0` lang core → `48f1ab0` lang tests+fixes → `0fdffac` lang refinements → `f6f2531` vm → `5f769e0` sim.

### Tests & Results
Run 2026-12-20 in the container (Node ≥ 22, pnpm 12.30.1):
- `pnpm -r test` — **green**: lang **18/18**, vm **24/24**, sim **15/15** = **57 passing**.
- `pnpm -r typecheck` — **green** across lang, vm, sim, and web.
- Vitest resolves cross-package imports against live `src` via `resolve.alias` (not stale `dist`).

### Open Issues
- **Bullet tunneling at max speed** is accepted for v0 (documented per §8.5): a fast bullet can skip a thin wall in one tick. To be addressed with sub-stepping in a later wave.
- **Collision model** is axis-separated clamped movement (X resolved before Y) with point-circle bullets — a deliberate v0 simplification, not a full swept-CBD solver.
- **Web app** is still the Card-1 scaffold; Wave 2 (sample bots, language reference, web UI) is out of scope for this card.
- Sim end-condition semantics for a lone-tank match now run to `tick_limit` with `winnerId: null` rather than an immediate `last_stand`; confirm this matches the intended tournament rules when M3 lands.