# BotArena — Architecture (Milestone 1, LOCKED)

Status: **LOCKED** — every interface, opcode, constant, and rule in this document is a binding
contract for Milestone 1. Wave 1 (lang/vm/sim) and Wave 2 (web/docs) build against it in parallel.
If you believe a contract here is wrong, file an issue / kanban comment — do not silently change it.

Owner: architect (card t_49d197ac). Date: 2026-12-19.

---

## 1. Product overview

BotArena is a deterministic 2D tank battle game. Players write bots in **BotScript** (v0). Each
match: N tanks spawn in an arena with walls; each tick every bot's VM runs for a fixed instruction
budget; bots perceive via `scan`, act via `move`/`turn`/`fire`/`energy`. A match ends when one tank
is left standing (`last_stand`), all tanks are destroyed (draw), or the tick limit is reached (draw).
Everything is reproducible from `(MatchConfig, bot sources)`: same seed ⇒ identical tick hashes.

## 2. Repository layout & dependency graph

```
botarena/
├── packages/
│   ├── lang/    @botarena/lang  — BotScript lexer, parser, type checker, bytecode compiler
│   ├── vm/      @botarena/vm    — sandboxed bytecode VM (instruction budget, VMHost calls)
│   └── sim/     @botarena/sim   — deterministic arena simulation (implements VMHost, runs matches)
├── apps/
│   └── web/     @botarena/web   — Vite + PixiJS renderer + CodeMirror 6 editor (Wave 2)
├── docs/agent-reports/          — per-agent run reports + INDEX.md
├── ARCHITECTURE.md  (this file) · ROADMAP.md · AGENTS.md · TASKS.md
└── .github/workflows/ci.yml
```

Dependency direction (strict, no cycles):

```
apps/web  ──►  lang
sim  ──►  vm  ──►  lang
```

- `lang` imports nothing from the other packages.
- `vm` imports only `@botarena/lang` (types + opcode contract).
- `sim` imports `@botarena/vm` and `@botarena/lang`.
- No package may import from `apps/*`. Cross-package runtime imports require the target to be
  built (`pnpm -r build` runs in topological order — keep it that way).

## 3. Toolchain (locked)

| Item | Value |
|---|---|
| Package manager | pnpm 12.x workspace (`pnpm-workspace.yaml`) |
| Node | `>=22` (engines). Container currently runs Node 26.15.1 |
| Language | Strict TypeScript 5.9, ESM only (`"type": "module"`, `module: NodeNext`) |
| Test runner | Vitest 5, one config per package |
| Compiler tests | Golden-file tests (`packages/lang/test/golden/`) |
| Determinism tests | Replay-hash tests in `packages/sim` |
| CI | `.github/workflows/ci.yml`: install → typecheck → build → test on every PR and push to main |

Standard commands (root): `pnpm install`, `pnpm -r typecheck`, `pnpm -r build`, `pnpm -r test`.
Per package: `pnpm --filter @botarena/<pkg> <script>`.

TypeScript base flags (tsconfig.base.json): `strict`, `noUncheckedIndexedAccess`,
`noImplicitOverride`, `noFallthroughCasesInSwitch`, `isolatedModules`, `verbatimModuleSyntax`,
`declaration`, `declarationMap`, `sourceMap`, `skipLibCheck`. Do not weaken these.

Workspace resolution rule: every package's `exports` maps `types` → `./src/index.ts` (so typecheck
works without a prior build) and `default` → `./dist/index.js` (runtime resolves built output).
Keep this shape when adding packages.

## 4. BotScript v0 — language contract (locked)

### 4.1 Lexical

- Identifiers: `[A-Za-z_][A-Za-z0-9_]*`, case-sensitive.
- Keywords (reserved): `let` `if` `else` `while` `fn` `return` `true` `false`.
- Numbers: decimal only, no exponent notation in v0: `123`, `42.5`, `0.25`. Leading `.` is invalid.
- Comments: `//` to end of line. (No block comments in v0.)
- Operators (precedence low→high): `||`, `&&`, `== != < <= > >=`, `+ -`, `* / %`, unary `- !`.
- Punctuation: `( ) { } ;` — statements MAY omit `;` (newline-separated), but `;` is always allowed.
- Whitespace and newlines are insignificant except as statement separators.

### 4.2 Grammar (EBNF)

```
program    := statement*
statement  := varDecl | funcDecl | ifStmt | whileStmt | returnStmt | block | exprStmt
varDecl    := "let" IDENT "=" expr
funcDecl   := "fn" IDENT "(" param ("," param)* ")" block
param      := IDENT
ifStmt     := "if" "(" expr ")" block ("else" ifStmt | "else" block)?
whileStmt  := "while" "(" expr ")" block
block      := "{" statement* "}"
returnStmt := "return" expr
exprStmt   := expr
expr       := orExpr
orExpr     := andExpr ("||" andExpr)*
andExpr    := cmpExpr ("&&" cmpExpr)*
cmpExpr    := addExpr (("=="|"!="|"<"|"<="|">"|">=") addExpr)?
addExpr    := mulExpr (("+"|"-") mulExpr)*
mulExpr    := unaryExpr (("*"|"/"|"%") unaryExpr)*
unaryExpr  := ("-"|"!") unaryExpr | callExpr
callExpr   := primary ("(" (expr ("," expr)*)? ")")?
primary    := NUMBER | "true" | "false" | IDENT | "(" expr ")"
```

### 4.3 Semantics (v0)

- **Types**: only `number` (f64) and `boolean`. No strings, no objects, no arrays in v0.
  No implicit coercion anywhere.
- **Variables**: `let x = expr;` — initializer REQUIRED (missing initializer is error E3002).
  Scope model: **function-level slots** — every `let` in a function body (including inside nested
  blocks) allocates one slot for the whole function. Redeclaring the same name in the same function
  is error E3001. No block scoping, no shadowing in v0. Top-level `let`s compile to the **globals
  table**. Variables are visible from their declaration point onward (no hoisting of `let` values,
  but the slot exists for the whole function).
- **Functions**: `fn name(params) { ... }`. Function declarations are **hoisted** (usable before
  their textual position). Recursion is allowed (bounded by VM call-depth limit). Parameters are
  `any`-typed in v0 (no parameter type annotations). `return expr` exits the function with a value;
  implicit return yields `void`. `return` outside any function is allowed at top level (terminates
  the script).
- **Builtins** are pre-declared global functions (see §6). They are NOT keywords; the compiler
  resolves `scan`, `move`, `turn`, `fire`, `energy` as builtins. A user `fn`/`let` that shadows a
  builtin name is error E3001.
- **Type checking (v0 scope)** — the checker verifies:
  1. Operand types of arithmetic (`+ - * / %` → both `number`), comparisons `< <= > >=` (both
     `number`), `== !=` (any), `&& || !` (both `boolean`).
  2. `if`/`while` conditions must be `boolean`.
  3. Builtin arity + argument types; `move`/`turn`/`fire` return `void` — using their result as a
     value is error E3006.
  4. Unknown identifiers (E3003), duplicate declarations (E3001).
  Assignment and function-parameter types are NOT checked in v0 (documented v1 hardening item).
- **Compiler errors** must carry 1-based `line` and `column` pointing at the offending token, with
  stable codes (table in §4.4) and human-readable messages, e.g.
  `E3004 TYPE_MISMATCH: expected number, got boolean (line 7, col 12)`.

### 4.4 Diagnostic codes (locked)

| Code | Name | Meaning |
|---|---|---|
| E1001 | UNEXPECTED_CHARACTER | lexer: char not in grammar |
| E1002 | UNTERMINATED_COMMENT | lexer: `//` unterminated (EOF) |
| E2001 | UNEXPECTED_TOKEN | parser: token not allowed here |
| E2002 | EXPECTED | parser: expected specific token(s) |
| E2003 | UNEXPECTED_EOF | parser: input ended mid-construct |
| E3001 | DUPLICATE_DECLARATION | var/fn/builtin name collision in scope |
| E3002 | MISSING_INITIALIZER | `let x;` without `= expr` |
| E3003 | UNKNOWN_IDENTIFIER | name never declared / not a builtin |
| E3004 | TYPE_MISMATCH | operator/condition/builtin arg type wrong |
| E3005 | BUILTIN_ARITY | wrong argument count for builtin |
| E3006 | VOID_USED_AS_VALUE | result of void builtin used as value |
| E3007 | TOO_MANY_LOCALS | function needs > 255 slots |
| E3008 | RESERVED | reserved code, must not be emitted in v0 |

## 5. Bytecode format (LOCKED)

### 5.1 In-memory container — `CompiledProgram`

Defined in `packages/lang/src/bytecode.ts` (already scaffolded — import, don't redefine):

```ts
export const BYTECODE_MAGIC = 'BOTSC';
export const BYTECODE_VERSION = 1;

export interface Instruction { op: OpcodeName; args: number[]; }
export type Constant =
  | { kind: 'number'; value: number }
  | { kind: 'boolean'; value: boolean };
export interface GlobalDecl { name: string; id: number; }
export interface FunctionDecl {
  id: number;            // 0 = script top level ("main"); fn declarations get 1..N in source order
  name: string | null;   // null only for top level
  paramCount: number;
  localCount: number;
  code: Instruction[];
}
export interface CompiledProgram {
  magic: string;          // 'BOTSC'
  version: number;        // 1
  constants: Constant[];  // deduped, order = first appearance
  globals: GlobalDecl[];  // order = first declaration
  functions: FunctionDecl[]; // top level first, then fn decls in source order
  entryFunctionId: number;   // always 0 in v0
  maxStack: number;          // compiler-computed upper bound of operand-stack depth
}

export interface CompileOptions {} // reserved for v1; empty in v0

export interface CompileDiagnostic {
  code: 'E1001' | 'E1002' | 'E2001' | 'E2002' | 'E2003' |
        'E3001' | 'E3002' | 'E3003' | 'E3004' | 'E3005' |
        'E3006' | 'E3007' | 'E3008';
  name: string;
  message: string;
  line: number;   // 1-based
  column: number; // 1-based
}

export interface CompileResult {
  ok: boolean;
  program: CompiledProgram | null; // non-null only when ok
  diagnostics: CompileDiagnostic[]; // empty when ok; sorted by (line, column)
}
```

`OpcodeName` is a key of the `Opcode` const-table in `bytecode.ts`. Jump operands are **absolute
instruction indices within the target function's `code` array**.

### 5.2 Opcode table (locked — hex values are binding)

| Opcode | Hex | Operands (type) | Stack effect |
|---|---|---|---|
| PUSH_CONST | 0x01 | u16 constIndex | push constants[i] |
| PUSH_TRUE | 0x02 | — | push true |
| PUSH_FALSE | 0x03 | — | push false |
| LOAD_LOCAL | 0x04 | u8 slot | push locals[slot] |
| STORE_LOCAL | 0x05 | u8 slot | pop → locals[slot] |
| LOAD_GLOBAL | 0x06 | u16 globalId | push globals[id] |
| STORE_GLOBAL | 0x07 | u16 globalId | pop → globals[id] |
| ADD | 0x10 | — | pop b,a → push a+b |
| SUB | 0x11 | — | pop b,a → push a−b |
| MUL | 0x12 | — | pop b,a → push a*b |
| DIV | 0x13 | — | pop b,a → push a/b (b=0 ⇒ DIV_BY_ZERO) |
| MOD | 0x14 | — | pop b,a → push a%b (b=0 ⇒ DIV_BY_ZERO) |
| NEG | 0x15 | — | pop a → push −a |
| EQ | 0x20 | — | pop b,a → push a==b |
| NEQ | 0x21 | — | pop b,a → push a!=b |
| LT | 0x22 | — | pop b,a → push a<b |
| LE | 0x23 | — | pop b,a → push a<=b |
| GT | 0x24 | — | pop b,a → push a>b |
| GE | 0x25 | — | pop b,a → push a>=b |
| AND | 0x30 | — | pop b,a → push a&&b |
| OR | 0x31 | — | pop b,a → push a or b |
| NOT | 0x32 | — | pop a → push !a |
| JUMP | 0x40 | u16 target | — |
| JUMP_IF_FALSE | 0x41 | u16 target | pop cond; jump if false |
| JUMP_IF_TRUE | 0x42 | u16 target | pop cond; jump if true |
| CALL | 0x50 | u16 funcId, u8 argc | pop argc args → call function |
| CALL_BUILTIN | 0x51 | u8 builtinId, u8 argc | pop argc args → host call |
| POP | 0x52 | — | discard top |
| RETURN | 0x53 | — | pop return value → return to caller (top level ⇒ halt) |
| HALT | 0x54 | — | end execution normally |

Opcode values 0x60+ are reserved for v1 (arrays/structs/modules). Do not reuse gaps.

### 5.3 Golden-file format (locked)

- Location: `packages/lang/test/golden/<name>.bot` (source) + `<name>.golden.json` (expected).
- Golden file content: `JSON.stringify(program, null, 2)` + trailing `"\n"` of the whole
  `CompiledProgram` (instructions as `{ "op": "ADD", "args": [] }`).
- Determinism rules for the compiler (required for golden stability):
  constants deduped by value, emitted in first-appearance order; globals in declaration order;
  functions: top level first, then `fn` declarations in source order; slot allocation in
  declaration order; jump targets patched after codegen (two-pass), final indices stable.
- Regenerate all goldens with `UPDATE_GOLDEN=1 pnpm --filter @botarena/lang test`.
  A golden mismatch MUST fail the test with a diff of the two programs.

### 5.4 Binary encoding (locked — for replay files / uploads; implement in Wave 2)

All integers little-endian, no padding/alignment:

```
magic         4 bytes ASCII 'BOTSC'
version       u8
constantCount u16
  per constant: kind u8 (0=number, 1=boolean); number: f64 (8 bytes) | boolean: u8 (0|1)
globalCount   u16
  per global: nameLen u16, name UTF-8, id u16
functionCount u16
  per function: id u16; nameLen i16 (-1 = null, else UTF-8 length + name);
                paramCount u8; localCount u8; instructionCount u16;
                per instruction: opcode u8 + operands per table (u8/u16 LE as listed)
maxStack      u32
```

## 6. Built-in API (locked — BotScript v0)

Coordinate convention: world x → right, y → down (screen coordinates). Angles in **degrees** at the
language boundary; 0° = +X axis; positive = clockwise (toward +Y). Internally the sim stores angles
in millidegrees (§8).

| Builtin | id | Signature | Semantics |
|---|---|---|---|
| `scan(angle)` | 0 | `(number) → number` | Ray from tank center along `heading + angle` (relative to facing). Distance to nearest obstacle (wall AABB, arena bound, enemy tank circle; self excluded) in world units, or **-1** if nothing within `SCAN_RANGE = 1024`. Free. |
| `move(speed)` | 1 | `(number) → void` | Move forward along heading by `speed` world units this tick, clamped to `[0, MAX_MOVE_SPEED = 8]`; stop at wall/bound contact. Free. |
| `turn(deg)` | 2 | `(number) → void` | `heading += deg`, wrapped to `[0, 360)`. Free. |
| `fire(power)` | 3 | `(number) → void` | Fire bullet along heading. `power` clamped to `[0,1]`. Cost `10 * power` energy; no-op (no error) if energy < cost or cooldown active. On success: bullet spawns, energy deducted, cooldown = `FIRE_COOLDOWN_TICKS = 2`. |
| `energy()` | 4 | `() → number` | Current tank energy (world units, f64 at the boundary). |

Bullet model (locked): speed `6 + 6*power` units/tick along firing heading; damage `10 + 20*power`;
radius 2; TTL `BULLET_TTL_TICKS = 128` ticks. Tank: circle radius `TANK_RADIUS = 8`; starts with
`DEFAULT_MAX_ENERGY = 100` energy; regen `+1` energy/tick capped at max.

## 7. VM contract (locked)

`packages/vm/src/host.ts` (scaffolded — import, don't redefine):

```ts
export interface VMHost {
  scan(angle: number): number;
  move(speed: number): void;
  turn(deg: number): void;
  fire(power: number): void;
  energy(): number;
}
export type VMRunStatus = 'halted' | 'budget_exhausted' | 'error';
export type VMErrorCode =
  | 'DIV_BY_ZERO' | 'MOD_BY_ZERO' | 'STACK_OVERFLOW'
  | 'CALL_DEPTH_EXCEEDED' | 'UNKNOWN_BUILTIN' | 'ARG_COUNT_MISMATCH' | 'INTERNAL';
export interface VMError { code: VMErrorCode; message: string; pc: number; }
export interface VMRunResult { status: VMRunStatus; instructionsExecuted: number; error: VMError | null; }
export interface VMSnapshot {
  functionId: number; pc: number; callStackDepth: number;
  stackDepth: number; instructionsExecuted: number;
}
export interface VMOptions { maxCallDepth?: number; maxStackSlots?: number; }
export interface VMInstance {
  run(budget?: number): VMRunResult;  // resume from saved state; one budget per call
  reset(): void;                      // fresh state, same program (replay support)
  snapshot(): VMSnapshot;
}
export declare function createVM(program: CompiledProgram, host: VMHost, options?: VMOptions): VMInstance;
```

Locked VM constants: `DEFAULT_INSTRUCTION_BUDGET = 100_000`, `MAX_CALL_DEPTH = 256`,
`MAX_STACK_SLOTS = 4096`.

Execution model (the critical semantics):

1. **One VM instance per tank per match**, persisted across ticks.
2. Each tick the sim calls `run(budget)`. Execution resumes from the saved `(functionId, pc, stack,
   locals, call stack)` state — bots are written as long-running `while(true)` loops.
3. `budget_exhausted` is a **normal per-tick termination, not an error**: the bot resumes next tick.
   The sim emits a `budget_exhausted` event for observability only — **once per tank, on the tick it
   first occurs** (a looping bot is not re-emitted every tick; the event marks the first exhaustion).
4. `halted` (top-level RETURN/HALT/EOF of code) ⇒ bot is done; subsequent `run()` calls return
   `{status:'halted', instructionsExecuted:0}` immediately.
5. `error` ⇒ bot is **disabled for the rest of the match** (sim emits `bot_error` event). Errors:
   division/modulo by zero, stack overflow, call depth exceeded, unknown builtin, arg mismatch.
6. Each builtin host call counts as exactly **1 instruction** toward the budget (host work is not
   budgeted; only VM instruction count is).
7. `reset()` restores pristine state (used by replay/determinism tests).

## 8. Simulation contract (locked)

`packages/sim/src/types.ts` (scaffolded — import, don't redefine).

### 8.1 Deterministic numeric core

- **Fixed-point**: positions/velocities/energy are integers, `SCALE = FIXED_SCALE = 4096`
  (`real = fixed / 4096`). All physics arithmetic is integer; conversions to f64 happen ONLY at the
  VMHost boundary (`energy()` returns `fixed / 4096`; builtin args are `Math.round(f64 * 4096)`).
- **Angles**: integer millidegrees, `ANGLE_SCALE = 1000`, full circle `360_000`, normalized to
  `[0, 360000)`.
- **Trig**: sin/cos lookup tables at 1-millidegree resolution over `[0, 360000)`, generated ONCE at
  module init with `Math.sin/cos` rounded to `int16` (Q15). Rounding absorbs sub-ULP platform
  differences; the tables are pure integers afterwards. Table generation at init is the ONLY allowed
  use of float trig.
- **RNG**: xorshift32 (locked algorithm, scaffolded in `packages/sim/src/index.ts`):
  ```
  state = (seed >>> 0) || 0x6c078965
  nextU32: state ^= (state << 13); state ^= (state >>> 17); state ^= (state << 5);  (all u32)
  next(): [0,1) = nextU32() / 2^32
  ```
  `Math.random` is FORBIDDEN anywhere in lang/vm/sim runtime paths. `Date.now`/`performance.now`
  are forbidden in physics and hashing.
- **Hashing**: FNV-1a 32-bit (scaffolded `fnv1a32`, vectors: `"" → 811c9dc5`, `"a" → e40c292c`,
  `"foobar" → bf9cf968`).

### 8.2 Types

```ts
export interface WallRect { x: number; y: number; w: number; h: number; } // fixed-point
export interface ArenaConfig { width: number; height: number; walls: WallRect[]; } // world units (int)
export interface TankSpawn { x: number; y: number; headingDeg: number; }
export interface MatchConfig {
  seed: number;
  arena: ArenaConfig;
  tickLimit: number;           // default DEFAULT_TICK_LIMIT = 3000
  instructionBudget: number;   // default 100_000
  maxEnergy: number;           // default DEFAULT_MAX_ENERGY = 100
  tanks: TankSpawn[];
}
export interface TankState {
  id: number;                  // 0..N-1, index into compiled programs
  x: number; y: number;        // fixed-point
  headingMilli: number;        // [0, 360000)
  energy: number;              // fixed-point
  alive: boolean;
  fireCooldown: number;        // ticks remaining
  botHash: string;             // fnv1a32(JSON.stringify(compiledProgram)) hex — replay identity.
                               // runMatch's locked signature receives compiled programs, not source
                               // text, so the hash identifies the compiled program that ran. It is
                               // not part of the tick hash (§8.4); determinism/replay unaffected.
}
export interface BulletState {
  id: number; x: number; y: number; vx: number; vy: number; // fixed-point
  power: number; ownerId: number; ttl: number;
}
export type SimEvent =
  | { type: 'bullet_fired'; ownerId: number; tick: number }
  | { type: 'bullet_hit'; bulletId: number; tankId: number; damage: number; tick: number }
  | { type: 'tank_destroyed'; tankId: number; tick: number }
  | { type: 'bot_error'; tankId: number; code: string; tick: number }
  | { type: 'budget_exhausted'; tankId: number; tick: number };
export interface TickSnapshot {
  tick: number; tanks: TankState[]; bullets: BulletState[]; events: SimEvent[]; hash: string;
}
export type MatchEndReason = 'last_stand' | 'tick_limit' | 'all_destroyed';
export interface MatchResult {
  winnerId: number | null;     // null = draw
  endReason: MatchEndReason;
  ticks: number;
  tickHashes: string[];        // fnv1a32 hex per tick — replay verification
  events: SimEvent[];
}
export declare function runMatch(
  config: MatchConfig,
  programs: import('@botarena/lang').CompiledProgram[],
): MatchResult;
```

### 8.3 Tick pipeline (locked order — determinism depends on it)

For tick `t = 1..tickLimit`:

1. **Bot phase**: for each tank with `alive && !disabled`, in **ascending tank id**:
   `vm.run(instructionBudget)`. Host calls mutate sim state immediately (a later tank's `scan` sees
   earlier tanks' post-move positions — deterministic by id order). Dead/erroring tanks are skipped.
2. **Bullet phase**: for each bullet (ascending id): decrement ttl (remove at 0), advance position
   by `(vx, vy)`, resolve collisions at the NEW position: wall AABB (circle-vs-AABB), arena bound,
   tank circle (circle-vs-circle, skip owner only within the first 2 ticks after firing — spawn
   grace, locked). Record `bullet_hit` events.
3. **Damage phase**: apply hits: `tank.energy -= damage`; `energy <= 0` ⇒ `tank_destroyed`,
   `alive = false`. **Simultaneous kills**: both tanks die in the same tick; if that leaves 0
   survivors the match is `all_destroyed` (draw). Damage application order does not affect outcome.
4. **Regen phase**: `energy = min(maxEnergy, energy + ENERGY_REGEN_PER_TICK)` for alive tanks.
   Decrement `fireCooldown`.
5. **Hash phase**: compute tick hash (§8.4), append `TickSnapshot` to the replay.
6. **End check** (evaluated after this tick's destruction events): if any tank was destroyed
   this tick, survivors ≤ 1 ⇒ end (`last_stand` if exactly 1, `all_destroyed` if 0). Survivor
   count only decreases via destruction, so for matches starting with ≥ 2 tanks this is
   equivalent to an unconditional per-tick check. `t == tickLimit` ⇒ end `tick_limit`
   (draw, `winnerId: null`). Degenerate case: a match starting with ≤ 1 tank has no destruction
   events to gate on and runs to `tick_limit`; M3 tournament scheduling must always pair
   ≥ 2 tanks per match, so this case never arises in tournament play.

### 8.4 Tick hash (locked canonical encoding)

```
canonical = JSON.stringify({
  tick,
  tanks:   tanks.map(t => [t.id, t.x, t.y, t.headingMilli, t.energy, t.alive ? 1 : 0, t.fireCooldown]),
  bullets: bullets.map(b => [b.id, b.x, b.y, b.vx, b.vy, b.power, b.ownerId, b.ttl]),
})
hash = fnv1a32(utf8Bytes(canonical))   // 8-char lowercase hex
```

Events are NOT hashed into the tick hash (they are derived). Two runs of the same
`(MatchConfig, programs)` MUST produce byte-identical `tickHashes` arrays.

### 8.5 Collision model (v0)

- Tank: circle, radius `TANK_RADIUS = 8` world units. Bullet: circle, radius 2. Walls: AABB list.
- Movement collision: proposed position clamped against arena bounds and wall AABBs (circle-vs-AABB
  resolution; v0 may use axis-separated clamping — document whatever Wave 1 picks, it must be
  deterministic). Bullets move discretely per tick (tunneling at max speed is possible and
  ACCEPTED for v0 — documented limitation, not a bug).
- `scan` raycast: analytic ray-vs-AABB, ray-vs-circle, ray-vs-arena-bounds; nearest positive
  distance ≤ `SCAN_RANGE`, else -1. Deterministic tie-break: smallest distance; exact ties
  (equidistant obstacles) → smallest wall index / lowest tank id. Lock this rule in Wave 1 impl.

## 9. Determinism rules (absolute — CI-enforced by review + replay tests)

1. Zero `Math.random` in lang/vm/sim. All randomness via seeded `createRng`.
2. Zero wall-clock reads (`Date.now`, `performance.now`, `new Date`) in sim/vm logic.
3. Explicit iteration order everywhere: tank ids ascending, bullets ascending, walls in config order.
4. Physics in fixed-point integers; f64 only at VMHost boundary and in lang number literals.
5. No platform-dependent behavior in compiled output: golden files must match on any IEEE-754 machine.
6. Replay test (Wave 1 acceptance): run the same match twice → identical `tickHashes`; plus one
   stored golden hash triple for regression.

## 10. Testing strategy

| Package | Tests | Key acceptance tests |
|---|---|---|
| lang | golden files + diagnostic unit tests | every golden compiles deterministically; errors carry line/col + code |
| vm | hand-written bytecode fixtures | budget exhaustion resumes; div-by-zero ⇒ DIV_BY_ZERO; call depth ⇒ error; halt semantics |
| sim | replay/determinism tests | two runs ⇒ identical tickHashes; golden hash regression; simultaneous-kill draw |
| web (Wave 2) | smoke tests | app boots, editor renders, no runtime errors |

Commands: `pnpm -r test` (all), `pnpm --filter @botarena/lang test` (one).

## 11. Wave boundaries & parallel-build rules

- **Wave 1** owns: `packages/lang/**`, `packages/vm/**`, `packages/sim/**` (implementation + tests).
  Three parallel subagents may work in these trees simultaneously — they are disjoint directories.
  Do NOT edit files outside your assigned package. Do NOT move/rename anything in
  `bytecode.ts`, `host.ts`, `types.ts` — extend only (additive changes; new exports allowed,
  existing signatures frozen).
- **Wave 2** owns: `apps/web/**`, `docs/**`, sample bots, language reference. Depends on Wave 1
  packages being published to their `dist` via `pnpm -r build`.
- Shared contract changes require an architect kanban comment first.
- Sample bots for determinism tests live in `packages/sim/test/fixtures/` (Wave 1).

## 12. Out of scope for M1

Everything in ROADMAP.md Milestones 2–4 (teams, tournaments, ladder, arrays/structs/modules,
debugger, replays UI, LSP, i18n, hardening). M1 = single-match, 1vN local, BotScript v0.