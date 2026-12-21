/**
 * BotScript v0 type checker — ARCHITECTURE.md §4.3.
 *
 * Types: only `number` (f64) and `boolean`; no implicit coercion. `void` is
 * the result type of `move`/`turn`/`fire` and may not be used as a value
 * (E3006). `unknown` is the type of values whose static type v0 does not
 * track (locals/globals assigned without checked types, user-function
 * results); `unknown` flows through without errors (§4.3: assignment and
 * parameter types are NOT checked in v0).
 *
 * Rules checked (v0 scope, §4.3):
 *  1. Arithmetic `+ - * / %` operands: both number. Comparisons `< <= > >=`:
 *     both number. `== !=`: any. `&& || !`: both boolean.
 *  2. `if`/`while` conditions: boolean.
 *  3. Builtin arity (E3005) + argument types (E3004); void results used as
 *     values are E3006.
 *  4. Unknown identifiers (E3003); duplicate declarations and builtin
 *     shadowing (E3001); >255 locals per function (E3007).
 *
 * Scope model (§4.3):
 *  - Function-level slots: every `let` in a function body (including nested
 *    blocks) gets one slot for the whole function. Redeclaring the same name
 *    within one function is E3001. No block scoping, no shadowing.
 *  - Top-level `let`s live in the globals table; redeclaring a top-level name
 *    is E3001.
 *  - `let` is visible from its declaration point onward; references before
 *    the declaration are E3003. Function declarations are hoisted: every
 *    top-level `fn` name is visible everywhere.
 *  - User declarations may not shadow builtin names (E3001).
 *
 * Diagnostics carry 1-based line/column of the offending token.
 */

import type { CompileDiagnostic } from './bytecode.js';
import type {
  AssignStmt,
  Expr,
  FuncDeclStmt,
  IfStmt,
  LetStmt,
  ProgramAst,
  ReturnStmt,
  Stmt,
  WhileStmt,
} from './ast.js';

export type Type = 'number' | 'boolean' | 'void' | 'unknown';

export interface CheckResult {
  diagnostics: CompileDiagnostic[];
}

/**
 * Locked builtin signatures (§6).
 *
 * Exported additively in Wave 2 so the language-reference generator can read
 * the builtin table from this single source of truth (no hand-maintained
 * copy). The table itself is unchanged; existing signatures are frozen.
 */
export const BUILTINS: Record<string, { min: number; max: number; arg: Type; ret: Type }> = {
  scan: { min: 1, max: 1, arg: 'number', ret: 'number' },
  move: { min: 1, max: 1, arg: 'number', ret: 'void' },
  turn: { min: 1, max: 1, arg: 'number', ret: 'void' },
  fire: { min: 1, max: 1, arg: 'number', ret: 'void' },
  energy: { min: 0, max: 0, arg: 'number', ret: 'number' },
};

const BUILTIN_NAMES = Object.keys(BUILTINS);

const ARITH_OPS = new Set(['+', '-', '*', '/', '%']);
const CMP_OPS = new Set(['<', '<=', '>', '>=']);
const EQ_OPS = new Set(['==', '!=']);

class Checker {
  private diagnostics: CompileDiagnostic[] = [];

  /** Top-level visible names (builtins + hoisted fns + lets so far). */
  private globals = new Set<string>();
  /** Top-level function names — the only callable user identifiers in v0. */
  private fnNames = new Set<string>();
  /** Function declarations actually encountered (distinct from hoisted names). */
  private fnDeclared = new Set<string>();
  /** Locals visible in the function currently being checked. */
  private locals = new Set<string>();
  private localCount = 0;
  private inFunction = false;

  check(program: ProgramAst): CheckResult {
    for (const stmt of program.statements) {
      if (stmt.kind === 'fn' && !BUILTIN_NAMES.includes(stmt.name)) {
        this.globals.add(stmt.name); // hoisting
        this.fnNames.add(stmt.name);
      }
    }
    for (const name of BUILTIN_NAMES) this.globals.add(name);

    for (const stmt of program.statements) this.statement(stmt);

    return { diagnostics: this.diagnostics };
  }

  private error(
    code: CompileDiagnostic['code'],
    name: string,
    message: string,
    line: number,
    column: number,
  ): void {
    this.diagnostics.push({ code, name, message, line, column });
  }

  // ---- statements ---------------------------------------------------------

  private statement(stmt: Stmt): void {
    switch (stmt.kind) {
      case 'let':
        this.letStmt(stmt);
        return;
      case 'fn':
        this.fnDecl(stmt);
        return;
      case 'if':
        this.ifStmt(stmt);
        return;
      case 'while':
        this.whileStmt(stmt);
        return;
      case 'return':
        this.returnStmt(stmt);
        return;
      case 'block':
        this.statements(stmt.body);
        return;
      case 'assign':
        this.assignStmt(stmt);
        return;
      case 'expr':
        this.expr(stmt.expr);
        return;
    }
  }

  private statements(stmts: Stmt[]): void {
    for (const s of stmts) this.statement(s);
  }

  private letStmt(stmt: LetStmt): void {
    if (this.inFunction) {
      if (BUILTIN_NAMES.includes(stmt.name)) {
        this.error('E3001', 'DUPLICATE_DECLARATION', `'${stmt.name}' shadows builtin function`, stmt.line, stmt.column);
      } else if (this.locals.has(stmt.name)) {
        this.error('E3001', 'DUPLICATE_DECLARATION', `'${stmt.name}' already declared in this function`, stmt.line, stmt.column);
      } else {
        this.localCount++;
        if (this.localCount > 255) {
          this.error('E3007', 'TOO_MANY_LOCALS', 'function needs more than 255 local slots', stmt.line, stmt.column);
        }
        this.locals.add(stmt.name);
      }
    } else {
      if (this.globals.has(stmt.name)) {
        this.error('E3001', 'DUPLICATE_DECLARATION', `'${stmt.name}' already declared at top level`, stmt.line, stmt.column);
      } else {
        this.globals.add(stmt.name);
      }
    }
    // Initializer runs before the name becomes visible (declaration point is
    // after the initializer); a void initializer is E3006.
    const t = this.expr(stmt.init);
    if (t === 'void') {
      this.error('E3006', 'VOID_USED_AS_VALUE', 'cannot use result of a void builtin as a value', stmt.init.line, stmt.init.column);
    }
  }

  private assignStmt(stmt: AssignStmt): void {
    if (BUILTIN_NAMES.includes(stmt.name)) {
      this.error('E3001', 'DUPLICATE_DECLARATION', `'${stmt.name}' is a builtin function and cannot be assigned`, stmt.line, stmt.column);
      this.expr(stmt.value);
      return;
    }
    // Assignment targets resolve like reads: function locals first, then top-level
    // globals (v0 does not check assigned types — unknown flows through).
    const declared = this.inFunction
      ? this.locals.has(stmt.name) || this.globals.has(stmt.name)
      : this.globals.has(stmt.name);
    if (!declared) {
      this.error('E3003', 'UNKNOWN_IDENTIFIER', `'${stmt.name}' is not declared`, stmt.line, stmt.column);
    }
    const t = this.expr(stmt.value);
    if (t === 'void') {
      this.error('E3006', 'VOID_USED_AS_VALUE', 'cannot assign result of a void builtin', stmt.value.line, stmt.value.column);
    }
  }

  private fnDecl(stmt: FuncDeclStmt): void {
    if (BUILTIN_NAMES.includes(stmt.name)) {
      this.error('E3001', 'DUPLICATE_DECLARATION', `'${stmt.name}' shadows builtin function`, stmt.line, stmt.column);
      return;
    }
    if (this.inFunction) {
      // funcDecl is a top-level statement in the v0 grammar; nested fn
      // declarations are not supported.
      this.error(
        'E3003',
        'UNKNOWN_IDENTIFIER',
        `nested function '${stmt.name}' is not supported in v0`,
        stmt.line,
        stmt.column,
      );
      return;
    }
    if (this.fnDeclared.has(stmt.name)) {
      this.error('E3001', 'DUPLICATE_DECLARATION', `'${stmt.name}' already declared at top level`, stmt.line, stmt.column);
      // Continue checking the body anyway (params are still locals).
    } else {
      this.fnDeclared.add(stmt.name);
      this.globals.add(stmt.name); // already hoisted; keep the invariant explicit
    }
    this.fnNames.add(stmt.name);

    const savedLocals = this.locals;
    const savedCount = this.localCount;
    const savedInFunction = this.inFunction;
    this.locals = new Set(stmt.params);
    this.localCount = stmt.params.length;
    this.inFunction = true;
    this.statements(stmt.body);
    this.locals = savedLocals;
    this.localCount = savedCount;
    this.inFunction = savedInFunction;
  }

  private ifStmt(stmt: IfStmt): void {
    this.requireBoolean(stmt.cond);
    this.statements(stmt.then);
    if (stmt.else) this.statements(stmt.else);
  }

  private whileStmt(stmt: WhileStmt): void {
    this.requireBoolean(stmt.cond);
    this.statements(stmt.body);
  }

  private returnStmt(stmt: ReturnStmt): void {
    if (stmt.value) this.expr(stmt.value);
    // Bare return is allowed (implicit void return; top-level return halts).
  }

  // ---- expressions --------------------------------------------------------

  /** Evaluate `node` for its static type, reporting operand errors. */
  private expr(node: Expr): Type {
    switch (node.kind) {
      case 'number':
        return 'number';
      case 'boolean':
        return 'boolean';
      case 'ident':
        return this.ident(node);
      case 'unary':
        return this.unary(node);
      case 'binary':
        return this.binary(node);
      case 'call':
        return this.call(node);
    }
  }

  private ident(node: Extract<Expr, { kind: 'ident' }>): Type {
    if (this.locals.has(node.name)) return 'unknown';
    if (this.globals.has(node.name)) {
      if (BUILTIN_NAMES.includes(node.name)) {
        this.error('E3004', 'TYPE_MISMATCH', `'${node.name}' is a builtin function and must be called`, node.line, node.column);
        return 'void';
      }
      return 'unknown';
    }
    this.error('E3003', 'UNKNOWN_IDENTIFIER', `'${node.name}' is not declared`, node.line, node.column);
    return 'unknown';
  }

  private unary(node: Extract<Expr, { kind: 'unary' }>): Type {
    const t = this.expr(node.operand);
    if (t === 'void') {
      this.error('E3006', 'VOID_USED_AS_VALUE', 'unary operator applied to result of a void builtin', node.line, node.column);
      return node.op === '!' ? 'boolean' : 'number';
    }
    if (t !== 'unknown') {
      if (node.op === '-' && t !== 'number') {
        this.error('E3004', 'TYPE_MISMATCH', `unary '-' expects number, got ${t}`, node.line, node.column);
      }
      if (node.op === '!' && t !== 'boolean') {
        this.error('E3004', 'TYPE_MISMATCH', `unary '!' expects boolean, got ${t}`, node.line, node.column);
      }
    }
    return node.op === '!' ? 'boolean' : 'number';
  }

  private binary(node: Extract<Expr, { kind: 'binary' }>): Type {
    const lt = this.expr(node.left);
    const rt = this.expr(node.right);
    const { op } = node;

    if (ARITH_OPS.has(op)) {
      this.operand(lt, 'number', node);
      this.operand(rt, 'number', node);
      return 'number';
    }
    if (CMP_OPS.has(op)) {
      this.operand(lt, 'number', node);
      this.operand(rt, 'number', node);
      return 'boolean';
    }
    if (EQ_OPS.has(op)) {
      return 'boolean'; // any == any in v0
    }
    // && ||
    this.operand(lt, 'boolean', node);
    this.operand(rt, 'boolean', node);
    return 'boolean';
  }

  private call(node: Extract<Expr, { kind: 'call' }>): Type {
    const callee = node.callee;
    if (callee.kind === 'ident' && BUILTIN_NAMES.includes(callee.name)) {
      const sig = BUILTINS[callee.name]!;
      const argc = node.args.length;
      if (argc < sig.min || argc > sig.max) {
        const want = sig.min === sig.max ? `${sig.min}` : `${sig.min}..${sig.max}`;
        this.error('E3005', 'BUILTIN_ARITY', `${callee.name} expects ${want} argument(s), got ${argc}`, node.line, node.column);
        return sig.ret;
      }
      for (const a of node.args) {
        const t = this.expr(a);
        if (t === 'void') {
          this.error('E3006', 'VOID_USED_AS_VALUE', 'void builtin result passed as argument', a.line, a.column);
        } else if (t !== 'unknown' && t !== sig.arg) {
          this.error('E3004', 'TYPE_MISMATCH', `${callee.name} expects ${sig.arg} argument, got ${t}`, a.line, a.column);
        }
      }
      return sig.ret;
    }

    for (const a of node.args) this.expr(a);
    if (callee.kind !== 'ident') {
      this.expr(callee);
      this.error('E3003', 'UNKNOWN_IDENTIFIER', 'only named functions can be called', node.line, node.column);
      return 'unknown';
    }
    if (!this.fnNames.has(callee.name)) {
      this.error(
        'E3003',
        'UNKNOWN_IDENTIFIER',
        `'${callee.name}' is not a declared function`,
        callee.line,
        callee.column,
      );
      return 'unknown';
    }
    // User-function return types are not tracked interprocedurally in v0.
    return 'unknown';
  }

  // ---- helpers ------------------------------------------------------------

  private operand(t: Type, expected: 'number' | 'boolean', node: Expr): void {
    if (t === 'void') {
      this.error('E3006', 'VOID_USED_AS_VALUE', 'result of a void builtin used as a value', node.line, node.column);
    } else if (t !== 'unknown' && t !== expected) {
      this.error('E3004', 'TYPE_MISMATCH', `expected ${expected}, got ${t}`, node.line, node.column);
    }
  }

  private requireBoolean(node: Expr): void {
    const t = this.expr(node);
    if (t === 'void') {
      this.error('E3006', 'VOID_USED_AS_VALUE', 'condition uses result of a void builtin', node.line, node.column);
    } else if (t !== 'unknown' && t !== 'boolean') {
      this.error('E3004', 'TYPE_MISMATCH', `condition must be boolean, got ${t}`, node.line, node.column);
    }
  }
}

export function check(program: ProgramAst): CheckResult {
  return new Checker().check(program);
}