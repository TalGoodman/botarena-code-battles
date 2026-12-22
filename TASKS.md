# TASKS.md — Wave decomposition

Contracts: ARCHITECTURE.md (locked). This file is the source of truth for what each wave must
deliver; card bodies on the kanban board carry the operative details.

**Status (2026-12-22): Milestone 1 COMPLETE** (Waves 1–2 merged to `main`, 92/92 tests green).
**Milestone 2 PENDING** — wave decomposition to be created on the Kanban board.

---

## Milestone 1 — COMPLETE

## Wave 1 — Core engine (card t_7a29e1cd, assignee: coder, 3 parallel subagents) — DONE

Merged via PR #1 (`feat/m1-core-engine`). lang: golden-file compiler tests (18/18 green).
vm: sandboxed bytecode VM with budget/resume semantics (24/24 green). sim: deterministic
arena with tick-hash replays (15/15 green). Wave 1 gate: 57/57 passing.

### W1-A — packages/lang (BotScript compiler)

Implement: lexer → parser → type checker → bytecode compiler per ARCHITECTURE.md §4–§5.
- Public API: `compile(source: string, options?: CompileOptions): CompileResult`
  (signature already stubbed in `src/index.ts` — replace the stub, keep the signature).
- Diagnostics with stable codes (§4.4), 1-based line/column, human-readable messages.
- Golden-file tests: ≥ 8 fixtures in `test/golden/` covering: arithmetic precedence, if/else,
  while loops, functions + recursion, globals, booleans/conditions, unary ops, builtin calls.
  Golden format per §5.3; `UPDATE_GOLDEN=1` regeneration path required.
- Diagnostic unit tests: ≥ 10 error cases asserting code + line + column.

**Acceptance:** `pnpm --filter @botarena/lang typecheck && build && test` green; all goldens
deterministic (byte-identical JSON across two runs).

### W1-B — packages/vm (sandboxed bytecode VM)

Implement per ARCHITECTURE.md §7: `createVM(program, host, options)` with the locked execution
model (resumable runs, budget semantics, error codes, limits 100k/256/4096).
- Implement every opcode in §5.2 with the exact stack effects.
- Hand-written bytecode fixtures (build `CompiledProgram` objects in test code, no lang dependency
  for VM tests): budget exhaustion + resume, DIV/MOD by zero, call-depth overflow, stack overflow,
  halt semantics, builtin host-call accounting (1 instruction per call).

**Acceptance:** `pnpm --filter @botarena/vm typecheck && build && test` green; a VM run of the same
fixture program twice yields identical instruction counts and host-call sequences.

### W1-C — packages/sim (deterministic arena)

Implement per ARCHITECTURE.md §8: `runMatch(config, programs)` with the locked tick pipeline,
fixed-point physics, xorshift32 RNG (already scaffolded), FNV-1a hashing (already scaffolded),
VMHost implementation mapping builtins to tank state.
- Determinism/replay tests: same config + programs run twice ⇒ identical `tickHashes`; golden hash
  regression fixture; simultaneous-kill draw case; budget-exhausted bot case.
- Sample bot fixtures in `test/fixtures/` (e.g. spinner, charger, sniper — BotScript source +
  expected behavior).

**Acceptance:** `pnpm --filter @botarena/sim typecheck && build && test` green; replay determinism
test passes; zero `Math.random`/clock reads (grep gate in test or lint script).

### Wave 1 integration gate (after all three)

- `pnpm -r typecheck && pnpm -r build && pnpm -r test` green from repo root.
- End-to-end smoke: compile a sample bot with lang → run it in vm inside sim → match completes with
  a winner or draw; report the tick hash in the agent report.
- Push branch, open PR, do NOT merge. Report: `docs/agent-reports/coder-wave1.md` + INDEX update.

---

## Wave 2 — Web client, sample bots, language reference (depends on Wave 1) — DONE

Merged via PR #2 (`feat/m1-web-and-bots`). apps/web: Vite + PixiJS + CodeMirror 6 client
(15/15 tests green); 4 sample bots in `samples/` with 10 match-integration tests (sim suite
31/31); auto-generated `docs/language-reference.md`. Final gate: 92/92 passing
(lang 22, vm 24, sim 31, web 15).

### W2-A — apps/web (Vite + PixiJS + CodeMirror 6)

- BotScript editor: CodeMirror 6 with custom BotScript language/highlighting (keywords, builtins,
  numbers, comments); live compile diagnostics surfaced with line/column from lang.
- Arena renderer: PixiJS 8 — tanks (circle + heading indicator), bullets, walls, arena bounds,
  energy bars; driven by tick snapshots from sim (headless sim in a worker or main thread).
- Match flow: pick bots (sample bots editable in-editor), set arena/seed, run match, replay tick
  hash display.
- Smoke test: app module boots without errors under Vitest (jsdom or node guard).

**Acceptance:** `pnpm --filter @botarena/web typecheck && build && test` green; `pnpm dev` serves
the app (document how to run it); editor shows real diagnostics for a broken bot.

### W2-B — Sample bots + language reference

- ≥ 4 sample bots in `samples/` exercising different strategies (static turret, spiral charger,
  scanner-sniper, evader), each with a one-line strategy note; all compile clean under lang.
- `docs/language-reference.md`: full BotScript v0 reference generated from the locked contract
  (§4–§6): grammar, semantics, builtins table, error-code table, examples.

**Acceptance:** every sample bot compiles via lang and runs a full match in sim without bot_error;
language reference matches ARCHITECTURE.md exactly (no drift).

### Wave 2 integration gate

- `pnpm -r typecheck && build && test` green; CI green on the PR.
- Report: `docs/agent-reports/coder-wave2.md` + INDEX update.

---

## Explicitly NOT in M1 (do not build)

Teams/radio, tournaments, Elo ladder, uploaded-bot sandboxing beyond local VM, arrays/structs/
modules, step debugger, replay sharing UI, LSP, Hebrew/German docs, hardening beyond the locked
v0 rules. See ROADMAP.md.

---

## Milestone 2 — Teams & communication (PENDING)

Wave decomposition not yet created — to be planned on the Kanban board (teams, `radio`/`listen`
built-ins per ROADMAP.md M2 scope).

### M2 Wave 2 — Documentation rewrite (card t_0bcd6cc7, assignee: coder) — IN REVIEW

- Rewrite/expand `README.md`: running instructions (derived from actual `package.json` scripts),
  local AI & multi-agent setup, acceptance criteria.
- Update `ROADMAP.md` (M1 complete, M2 next) and `TASKS.md` (this file) accordingly.
- Verification: `reviewer` card verifies factual accuracy of model IDs, setup details, and
  commands; `pnpm -r test` confirmed 92/92 locally before this branch was pushed.