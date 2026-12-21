# Reviewer Report — M1 Wave 1: Review & Merge Ratification PR #3

## 2026-12-21

**Task:** t_5dbbcd85 — Review PR #3 (`docs/ratify-wave1-deviations` → `main`) ratifying the four Wave 1 contract deviations, and squash-merge if green and conformant with ARCHITECTURE.md.

**Verdict: APPROVE — merged.**

### Goal

Verify the architect's ratification (t_8acdcbae) of the four reviewer-flagged Wave 1 deviations, confirm the PR contains no behavior changes, run the quality gates, and merge.

### Base drift (handled pre-merge)

PR #3 was cut from `main` @ `3c42a7d` (Wave 2, #2). PR #4 (`fix/budget-exhausted-docstring`, t_da533f3e) was squash-merged to `main` as `4dd712c` afterwards, leaving PR #3 behind. Per the lead's guidance I fetched `origin/main`, rebased the branch onto `4dd712c`, and resolved the one expected conflict — `docs/agent-reports/INDEX.md`, where both PRs add one row (kept newest-on-top, both rows present). The rebased head is `b6a8600`; the diff against `main` is exactly the PR #3 content (10 files, +119/−6) — everything else merged cleanly, as predicted.

### Verification of the four ratified deviations

1. **Golden fixture renames (deviation 1).** All 6 fixture files are `R100` renames in `git diff --name-status` — byte-identical content, history preserved (`git mv` semantics). New names match the locked §5.3 convention (`<name>.bot` + `<name>.golden.json`). `golden.test.ts` updated correctly: fixture filter `.bs` → `.bot`, expected-path derivation `.expected.json` → `.golden.json` (4 lines). Grep of the tracked tree found no stale `.bs`/`.expected.json` references outside git-ignored `.worktrees/` leftovers and historical agent reports.
2. **botHash from compiled program (deviation 2).** The rewritten §8.2 comment (`fnv1a32(JSON.stringify(compiledProgram))`) matches the implementation (`packages/sim/src/engine.ts`: `fnv1a32str(JSON.stringify(programs[i]!))`). Verified against locked §8.4: `botHash` is **not** part of the canonical tick-hash encoding (tick state only), so determinism is unaffected — the comment's claim is accurate.
3. **Destruction-gated end check (deviation 3).** The rewritten §8.3 step 6 matches the engine: the end check fires only when a `tank_destroyed` event occurred that tick; the `endReason ?? 'tick_limit'` fallback (engine.ts result assembly) correctly covers the edge case of a destruction on the final tick with ≥2 survivors (match still ends `tick_limit`, draw). The M3 ≥2-tank scheduling constraint is documented as part of the amendment.
4. **`budget_exhausted` once per tank (deviation 4).** The clarified §7.3 item 3 matches the implementation: per-tank `budgetNotified` flag gates emission to the first exhausted tick. The stale engine.ts header docstring ("every tick") was the subject of PR #4, which is merged and now the parent of this branch — the docstring and spec are consistent post-rebase.

### Diff review

- **ARCHITECTURE.md** (+17/−6): only §7.3 item 3, §8.2 comment, §8.3 step 6 amended — exactly the three ratified spec clarifications; no other spec text touched.
- **golden.test.ts** (4 lines): mechanical reference updates only.
- **docs/agent-reports/architect-wave1-ratification.md** (new, 103 lines) + one INDEX.md row: architect's rationale, consistent with the verified implementation above.
- **No behavior changes:** diff contains no engine, VM, compiler, or web-app source files. Scaffolds (`packages/lang/src/bytecode.ts`, `packages/vm/src/host.ts`, `packages/sim/src/types.ts`) untouched (absent from name-status).

### Quality gates (run on the rebased head)

- `pnpm -r typecheck` — green (all packages).
- `pnpm -r test` — **92/92 passed** (lang 22, vm 24, sim 31, web 15), matching the architect's gate.
- GitHub Actions `verify` — green on the original head `9d99512` (run 50870526640) and re-confirmed green on the pushed rebased head before merge.

### Merge

Squash-merged PR #3 into `main` after CI confirmed green; feature branch deleted. Post-merge `main` verified.

### Files Changed

Reviewed diff (10 files, +119/−6): `ARCHITECTURE.md` (M), `packages/lang/test/golden.test.ts` (M), 6 golden fixture renames (R100), `docs/agent-reports/architect-wave1-ratification.md` (A), `docs/agent-reports/INDEX.md` (M). This run added `docs/agent-reports/reviewer-ratification.md` (A) + INDEX.md row (M), committed on the PR branch pre-merge per repo convention.