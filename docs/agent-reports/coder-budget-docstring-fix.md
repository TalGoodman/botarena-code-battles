# Agent Report — coder

## 2026-12-21 — M1 follow-up: fix `budget_exhausted` docstring (t_da533f3e)

### Goal
Comment-only correction in `packages/sim` so the `engine.ts` header docstring matches the
ratified `budget_exhausted` semantics (Wave 1 reviewer + architect ratification, deviation #4,
`docs/agent-reports/architect-wave1-ratification.md`). No behavior, code logic, or test changes.

### What Was Done
The `matchGenerator` header docstring claimed `budget_exhausted` is "emitted on every tick a bot
terminates with that status … a looping bot exhausts its budget every tick." The actual code
(`engine.ts` run loop) guards emission with a per-tank `budgetNotified` flag and emits the event
**once per tank, on the tick the budget is first exhausted**. The docstring was rewritten to state
the ratified once-per-tank first-occurrence semantics and to reference the per-tank
`budgetNotified` flag. The adjacent inline comment above the `budgetNotified` declaration already
described the correct behavior and was left unchanged.

No other package doc, README, or source docstring repeated the stale "every tick" claim
(`ARCHITECTURE.md` §7.3 item 3 was already clarified on the ratification branch; the agent-report
files are historical records and were not edited).

### Files Changed
Branch `fix/budget-exhausted-docstring` (base `origin/main` = `3c42a7d`):
- `packages/sim/src/engine.ts` — header docstring only (comment-only, no logic change).
- `docs/agent-reports/coder-budget-docstring-fix.md` — this report (new).
- `docs/agent-reports/INDEX.md` — one new row (newest on top).

### Verification
- `pnpm -r typecheck` — green (all packages).
- `pnpm -r test` — green, **92/92** (lang 22, vm 24, sim 31, web 15).
- Diff is docstring-only; zero behavior/test changes.

### Handoff
PR opened off `main` for review. Cosmetic follow-up to architect card `t_8acdcbae`.