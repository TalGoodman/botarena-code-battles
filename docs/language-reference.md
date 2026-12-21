# BotScript v0 — Language Reference

> **AUTO-GENERATED — DO NOT EDIT.**
>
> This document is generated from the locked contract in `ARCHITECTURE.md` (§4.1 lexical,
> §4.2 grammar, §4.4 diagnostic codes, §6 built-in API) and from the `BUILTINS` export of
> `@botarena/lang` (the single source of truth for builtin signatures). Hand edits are
> overwritten on regeneration and flagged by the freshness test
> (`packages/lang/test/reference.test.ts`).
>
> Regenerate with: `UPDATE_REFERENCE=1 pnpm --filter @botarena/lang test`

## 1. Overview

BotScript v0 is the bot language of BotArena. Source text is compiled by `@botarena/lang`
through the pipeline **lex → parse → type-check → generate** into the locked bytecode format
(ARCHITECTURE.md §5). Compilation diagnostics carry stable codes (E1xxx lexer, E2xxx parser,
E3xxx checker — full table in section 6) with 1-based `line` and `column` pointing at the
offending token, e.g. `E3004 TYPE_MISMATCH: expected number, got boolean (line 7, col 12)`.

## 2. Lexical structure

- Identifiers: `[A-Za-z_][A-Za-z0-9_]*`, case-sensitive.
- Keywords (reserved): `let` `if` `else` `while` `fn` `return` `true` `false`.
- Numbers: decimal only, no exponent notation in v0: `123`, `42.5`, `0.25`. Leading `.` is invalid.
- Comments: `//` to end of line. (No block comments in v0.)
- Operators (precedence low→high): `||`, `&&`, `== != < <= > >=`, `+ -`, `* / %`, unary `- !`.
- Punctuation: `( ) { } ;` — statements MAY omit `;` (newline-separated), but `;` is always allowed.
- Whitespace and newlines are insignificant except as statement separators.

## 3. Grammar (EBNF)

Extracted verbatim from ARCHITECTURE.md §4.2:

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

## 4. Semantics (v0)

- **Types**: BotScript v0 has exactly two value types — `number` (f64) and `boolean`. There are no strings, no objects, no arrays, and no implicit coercion anywhere.
- **Variables**: `let x = expr;` — the initializer is REQUIRED (a missing initializer is E3002). Top-level `let`s live in the globals table; every `let` inside a function allocates one function-level slot for the whole function (including nested blocks) — no block scoping, no shadowing in v0.
- **Declarations**: redeclaring a name already declared in the same scope is E3001, and a user `fn`/`let` that shadows a builtin name is E3001. Variables are visible from their declaration point onward; a reference before the declaration (or a name that was never declared) is E3003.
- **Functions**: `fn name(params) { ... }` — declarations are hoisted (usable before their textual position) and recursion is allowed (bounded by the VM call-depth limit). Parameters are untyped in v0. `return expr` exits the function with a value; an implicit return yields `void`; `return` at top level terminates the script.
- **Builtins** are pre-declared global functions (table below), not keywords. They may not be assigned or shadowed (E3001).
- **Type checking (v0 scope)**: arithmetic `+ - * / %` and comparisons `< <= > >=` require `number` operands; `== !=` accept any operands; `&& || !` require `boolean`; `if`/`while` conditions must be `boolean`. A wrong operand/argument/condition type is E3004, a wrong builtin argument count is E3005. Assignment and function-parameter types are NOT checked in v0 (documented v1 hardening item).
- **Void results**: `move`, `turn`, and `fire` return `void`; using their result as a value — in an expression, as an argument, or as a condition — is E3006.
- **Limits**: a function that needs more than 255 local slots is E3007. Diagnostic code E3008 is RESERVED and must never be emitted in v0.

## 5. Builtins

Signatures are generated at runtime from the `BUILTINS` export of `@botarena/lang`
(single source of truth — never hand-maintained). The `id` and `Semantics` columns are
extracted from ARCHITECTURE.md §6.

| Builtin | id | Arity | Argument type | Returns | Semantics |
|---|---|---|---|---|---|
| `scan` | 0 | 1 | `number` | `number` | Ray from tank center along `heading + angle` (relative to facing). Distance to nearest obstacle (wall AABB, arena bound, enemy tank circle; self excluded) in world units, or **-1** if nothing within `SCAN_RANGE = 1024`. Free. |
| `move` | 1 | 1 | `number` | `void` | Move forward along heading by `speed` world units this tick, clamped to `[0, MAX_MOVE_SPEED = 8]`; stop at wall/bound contact. Free. |
| `turn` | 2 | 1 | `number` | `void` | `heading += deg`, wrapped to `[0, 360)`. Free. |
| `fire` | 3 | 1 | `number` | `void` | Fire bullet along heading. `power` clamped to `[0,1]`. Cost `10 * power` energy; no-op (no error) if energy < cost or cooldown active. On success: bullet spawns, energy deducted, cooldown = `FIRE_COOLDOWN_TICKS = 2`. |
| `energy` | 4 | 0 | `number` | `number` | Current tank energy (world units, f64 at the boundary). |

Contract notes (ARCHITECTURE.md §6, verbatim):

Coordinate convention: world x → right, y → down (screen coordinates). Angles in **degrees** at the
language boundary; 0° = +X axis; positive = clockwise (toward +Y). Internally the sim stores angles
in millidegrees (§8).

Bullet model (locked): speed `6 + 6*power` units/tick along firing heading; damage `10 + 20*power`;
radius 2; TTL `BULLET_TTL_TICKS = 128` ticks. Tank: circle radius `TANK_RADIUS = 8`; starts with
`DEFAULT_MAX_ENERGY = 100` energy; regen `+1` energy/tick capped at max.

## 6. Diagnostic codes

Extracted verbatim from ARCHITECTURE.md §4.4. Every diagnostic carries a stable code plus
1-based line/column of the offending token.

| Code | Name | Meaning |
|---|---|---|
| `E1001` | `UNEXPECTED_CHARACTER` | lexer: char not in grammar |
| `E1002` | `UNTERMINATED_COMMENT` | lexer: `//` unterminated (EOF) |
| `E2001` | `UNEXPECTED_TOKEN` | parser: token not allowed here |
| `E2002` | `EXPECTED` | parser: expected specific token(s) |
| `E2003` | `UNEXPECTED_EOF` | parser: input ended mid-construct |
| `E3001` | `DUPLICATE_DECLARATION` | var/fn/builtin name collision in scope |
| `E3002` | `MISSING_INITIALIZER` | `let x;` without `= expr` |
| `E3003` | `UNKNOWN_IDENTIFIER` | name never declared / not a builtin |
| `E3004` | `TYPE_MISMATCH` | operator/condition/builtin arg type wrong |
| `E3005` | `BUILTIN_ARITY` | wrong argument count for builtin |
| `E3006` | `VOID_USED_AS_VALUE` | result of void builtin used as value |
| `E3007` | `TOO_MANY_LOCALS` | function needs > 255 slots |
| `E3008` | `RESERVED` | reserved code, must not be emitted in v0 |

## 7. Examples

### Scan, fire, and move

Reads a relative scan, fires when something is close ahead, then advances and rotates. Demonstrates builtin calls, `if` with a boolean condition, and arithmetic.

```botscript
// Scan ahead; fire if something is close, then advance.
let dist = scan(0);
if (dist > 0 && dist < 200) {
  fire(1);
}
move(4);
turn(15);
```

### Helper function with a loop

A user-defined function called before its textual definition (declarations are hoisted), a `while` loop, assignment to a declared variable, and a comparison-driven condition.

```botscript
// Hoisting: clampSpeed is usable before its fn declaration.
let speed = clampSpeed(energy());

fn clampSpeed(v) {
  if (v > 8) {
    return 8;
  }
  return v;
}

while (speed > 0) {
  move(speed);
  speed = speed - 1;
}
```

### Builtins and expressions

All five builtins plus unary operators and mixed arithmetic/comparison expressions.

```botscript
let e = energy();
let ray = scan(45);
let near = ray < 100;
let half = -e / 2;
let flag = !near && half < 0;

move(2);
turn(90);
fire(0.5);
```
