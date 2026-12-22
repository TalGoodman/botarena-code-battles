# BotArena

Deterministic 2D tank battle game where players write bots in **BotScript**. Same seed + same bots
⇒ byte-identical matches (tick-hash replays).

## Status

**Milestone 1 is complete** — core engine (compiler, VM, deterministic sim), playable web client,
sample bots, and the BotScript v0 language reference are merged and green (92/92 tests).
Milestone 2 (teams & communication) is planned — see [ROADMAP.md](ROADMAP.md).

Contracts: [ARCHITECTURE.md](ARCHITECTURE.md) (locked). Wave decomposition: [TASKS.md](TASKS.md).
Future milestones: [ROADMAP.md](ROADMAP.md). Per-agent run reports: `docs/agent-reports/`.

## Repo layout

```
packages/lang   BotScript lexer → parser → type checker → bytecode compiler
packages/vm     sandboxed bytecode VM (fixed instruction budget per tick)
packages/sim    deterministic arena simulation (fixed-point, seeded RNG)
apps/web        Vite + PixiJS + CodeMirror 6 client
samples/        sample bots (*.bot): turret, charger, sniper, evader
docs/           language-reference.md + agent-reports/
```

## Running the app

### Prerequisites

- **Node.js >= 22** (root `package.json` `engines.node`)
- **pnpm 12.30.1** (root `package.json` `packageManager` — `corepack enable` picks it up
  automatically; any pnpm 12.x also works)

### Install

```sh
pnpm install
```

### Start the dev server

```sh
pnpm -r dev
```

The app is served at **http://localhost:5173** (only `@botarena/web` defines a `dev` script —
`vite` — and `apps/web/vite.config.ts` pins `server.port: 5173`). Equivalent:
`pnpm --filter @botarena/web dev`. (The root package has no `dev` script, so `pnpm -w dev`
does not work.)

### Test

```sh
pnpm -r test
```

92 tests total: `lang` 22, `vm` 24, `sim` 31, `web` 15 (Vitest in every package).
Per package: `pnpm --filter @botarena/lang test` (or `@botarena/vm`, `@botarena/sim`,
`@botarena/web`).

### Type-check & build

```sh
pnpm -r typecheck     # tsc --noEmit in all four packages
pnpm -r build         # tsc build for packages, vite build for the web app
```

CI (`.github/workflows/ci.yml`) runs `pnpm install --frozen-lockfile` → `pnpm -r typecheck` →
`pnpm -r build` → `pnpm -r test` on every pull request and push to `main` (Node 22).

### Sample bots

Four sample bots live in [`samples/`](samples/): `turret.bot` (static turret), `charger.bot`
(spiral charge), `sniper.bot` (wide scan, long-range shots), `evader.bot` (flees close-range
scans). Each file starts with a one-line strategy note.

They are bundled into the web app as the single source of truth (Vite `?raw` imports in
`apps/web/src/samples.ts` — no hand copies). In the UI, pick a sample for each bot slot from the
sample selector next to the **Edit Bot A / Edit Bot B** tabs; the source loads into the
CodeMirror 6 editor, where you can edit it live (edits apply to the in-memory slot only, never to
the file on disk). Live compile diagnostics from `@botarena/lang` are shown with line/column.
Then set arena size + seed, press **Run match**, and use the playback controls
(play / pause / step / reset, speed 1x–10x) — the tick hash is displayed for replay verification.

## How this repo was built (local AI & multi-agent setup)

This repository was developed entirely with local models and a multi-agent orchestration stack —
no cloud LLM APIs were used.

### Models

- **Primary model:** `ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF` — Q3_K quantization, `--cpu-moe`
  (MoE experts on CPU), 65,536-token context, `q8_0` KV cache, and `draft-mtp` speculative
  decoding. Used for the heavy implementation work (compiler, VM, sim, web app).
- **Milestone 2+ model:** `unsloth/Qwen3.5-9B-GGUF` — Q4_K_M, 100% GPU-resident, used for fast
  triage and coordination. Models are hot-swapped through `llama.cpp` (`llama-server` router
  mode, `--models-max 1`).

### Agentic stack

- **Orchestration:** Nous Research **Hermes Agent** — a multi-agent Kanban workflow with
  `lead`, `architect`, `coder`, and `reviewer` roles, running in Docker. Each wave is a Kanban
  card; work lands on feature branches, is reviewed by the `reviewer` agent, and is merged only
  after review (never self-merged).
- **Local retrieval:** the `@file:"tobilu/qmd"` MCP server (CPU-only) provides hybrid BM25 +
  vector search over the repository and offline `.d.ts` API declarations (Node, PixiJS v8,
  CodeMirror 6, TypeScript), so agents can ground API usage without network access.
- **Hardware:** consumer laptop with an 8 GB VRAM GPU and 32 GB system RAM.

### Process artifacts

- Locked contracts before code: `ARCHITECTURE.md`.
- Per-agent run reports: `docs/agent-reports/` (indexed in `INDEX.md`).
- Golden-file tests for the compiler and determinism/replay tests for the sim keep the locked
  contracts honest.

## Acceptance criteria

For this documentation to be trustworthy, it must satisfy:

- `README.md` reflects the current repo state — no unimplemented features are documented.
- All setup/run/build/test commands above are verified against the actual repo (`package.json`
  scripts, `vite.config.ts`, and a real `pnpm -r test` run: 92/92 green).
- Factual accuracy of model IDs, setup details, and commands is verified by the `reviewer` agent
  before approval.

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

Full language reference: [docs/language-reference.md](docs/language-reference.md) (auto-generated
from the locked contract); the locked contract itself lives in ARCHITECTURE.md §4–§6.
