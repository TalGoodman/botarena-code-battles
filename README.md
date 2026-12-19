# BotArena

Deterministic 2D tank battle game where players write bots in **BotScript**. Same seed + same bots
⇒ byte-identical matches (tick-hash replays).

## Status

Milestone 1 under construction — see [ARCHITECTURE.md](ARCHITECTURE.md) (locked contracts),
[TASKS.md](TASKS.md) (wave decomposition), [ROADMAP.md](ROADMAP.md) (future milestones),
[AGENTS.md](AGENTS.md) (agent workflow).

## Repo layout

```
packages/lang   BotScript lexer → parser → type checker → bytecode compiler
packages/vm     sandboxed bytecode VM (fixed instruction budget per tick)
packages/sim    deterministic arena simulation (fixed-point, seeded RNG)
apps/web        Vite + PixiJS + CodeMirror 6 client (Wave 2)
docs/agent-reports/  per-agent run reports
```

## Development

Requires Node >= 22 and pnpm 12.

```sh
pnpm install          # install workspace
pnpm -r typecheck     # type-check all packages
pnpm -r build         # build all packages (topological order)
pnpm -r test          # run all tests
```

Per package: `pnpm --filter @botarena/lang test`.

CI (`.github/workflows/ci.yml`) runs install → typecheck → build → test on every PR and push to
main.

## BotScript v0 (quick start)

```botscript
// Spiral charger: turn while scanning, fire when close
let power = 0.8
while (true) {
  let dist = scan(0)
  if (dist > 0 && dist < 200) {
    fire(power)
  } else {
    turn(7)
    move(4)
  }
}
```

Full language reference: Wave 2 deliverable `docs/language-reference.md`; the locked contract lives
in ARCHITECTURE.md §4–§6.