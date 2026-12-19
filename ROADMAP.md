# BotArena — Roadmap

Milestone 1 is the only milestone under active construction. Everything below M1 is **document
only — do not build** until a milestone card says so.

## Milestone 1 — Core engine + playable web client (ACTIVE)

- BotScript v0: variables, if/else, while, functions, numbers, booleans; compiler errors with
  line/column; golden-file tests. Built-ins: `scan(angle)`, `move(speed)`, `turn(deg)`,
  `fire(power)`, `energy()`.
- Sandboxed bytecode VM: fixed instruction budget per tick, resumable execution, hard limits
  (call depth 256, stack 4096).
- Deterministic 2D arena sim: fixed-point physics, seeded RNG, tick-hash replays.
- Web client: Vite + PixiJS renderer + CodeMirror 6 editor with BotScript highlighting;
  local play against AI sample bots.
- CI: install → typecheck → build → test on every PR and push to main.
- Contracts: see ARCHITECTURE.md (locked).

## Milestone 2 — Teams & communication (planned)

- Teams: bots register as teams (2–4 bots per team), shared team energy pool option.
- Team radio messages: `radio(msgIndex)` built-in + per-team message slots readable via
  `listen()`; messages are integers in v1 (no strings until language v1).
- Team-aware `scan` tagging is NOT included (keep perception simple).

## Milestone 3 — Tournaments & online ladder (planned)

- Tournaments: round-robin and single-elimination brackets, headless Node server
  (`apps/server` or `packages/tournament`), deterministic match scheduling from a seed.
- Online ladder: Elo rating (K=32 default), bot upload pipeline, server-side sandboxed execution
  (the VM is the sandbox — no eval, no I/O, budgeted), leaderboard persistence.
- Match spectating API for the web client (tick stream over WebSocket).

## Milestone 4 — Language v1 (planned)

- Arrays (fixed + dynamic), structs (named fields), modules (`import`/`export` across files).
- Strings (for team radio text, bot names) — design decision pending, likely after structs.
- Compiler error recovery + better diagnostics; `const` declarations.
- Opcode space 0x60+ reserved for these features (see ARCHITECTURE.md §5.2).

## Milestone 5 — Tooling & DX (planned)

- Step debugger: breakpoints, VM state view (pc, stack, locals, globals), tick-by-tick stepping,
  memory watch. Built on `VMSnapshot` + paused VM mode.
- Shareable replay files: binary format per ARCHITECTURE.md §5.4 + tick hashes; web client can
  load and scrub replays.
- LSP server for BotScript (diagnostics, completion, hover signatures) sharing the lang package.

## Milestone 6 — Internationalization & docs (planned)

- Multi-language UI and docs: English, Hebrew (full RTL support), German.
- Language reference documentation generated from lang package doc comments.
- RTL layout audit for editor + arena HUD.

## Cross-cutting hardening (planned, listed now per M1 card)

- Deep recursion: call-depth limit exists (256); add stack-usage diagnostics + clearer errors.
- Division by zero: VM error exists; decide sim-level behavior for `energy()` edge cases.
- Budget exhaustion mid-instruction: define atomicity (v0: instruction completes or doesn't run;
  budget checked BEFORE each instruction — locked in VM contract).
- Simultaneous kills: draw semantics locked in ARCHITECTURE.md §8.3; add tournament tiebreakers.
- VM fuzzing + property-based determinism tests (same seed ⇒ same hashes, randomized configs).