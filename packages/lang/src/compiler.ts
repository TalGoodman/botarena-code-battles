/**
 * BotScript v0 bytecode compiler — ARCHITECTURE.md §5.
 *
 * Codegen contract (locked in §5.1–5.3):
 *  - constants deduped by value, emitted in first-appearance order
 *  - globals: top-level `let`s, in order of first declaration
 *  - functions[0] = script top level; `fn` declarations get ids 1..N in source order
 *  - slot allocation in declaration order (params 0..paramCount-1, then `let`s)
 *  - jump targets are absolute instruction indices, patched after codegen (two-pass)
 *  - maxStack = compiler-computed upper bound of operand-stack depth
 *
 * Stack discipline: every pushed value is consumed exactly once by a well-formed
 * program (STORE, POP after expression statements, jumps pop conditions, CALL
 * pops args, RETURN pops the return value). At a RETURN the operand stack is
 * either empty (bare `return;` ⇒ void) or holds exactly one value.
 */

import {
  BYTECODE_MAGIC,
  BYTECODE_VERSION,
  type CompiledProgram,
  type Constant,
  type FunctionDecl,
  type GlobalDecl,
  type Instruction,
  type OpcodeName,
} from './bytecode.js';
import type { Expr, ProgramAst, Stmt } from './ast.js';

/**
 * Built-in slots — must match the locked BUILTIN_IDS order in
 * packages/vm/src/host.ts: ['scan', 'move', 'turn', 'fire', 'energy'].
 * lang must not import vm (dependency direction), so the order is mirrored here.
 */
const BUILTIN_IDS: readonly string[] = ['scan', 'move', 'turn', 'fire', 'energy'];

const BINARY_OPCODE: Record<string, OpcodeName> = {
  '+': 'ADD',
  '-': 'SUB',
  '*': 'MUL',
  '/': 'DIV',
  '%': 'MOD',
  '<': 'LT',
  '<=': 'LE',
  '>': 'GT',
  '>=': 'GE',
  '==': 'EQ',
  '!=': 'NEQ',
  '&&': 'AND',
  '||': 'OR',
};

/** Per-function codegen state. */
interface FuncGen {
  code: Instruction[];
  /** Variable name → slot index (declaration order). */
  slots: Map<string, number>;
  /** labelId → resolved absolute instruction index (-1 = unresolved). */
  labels: number[];
  /** Forward jumps awaiting label resolution. */
  pending: { instr: number; label: number }[];
  /** Running operand-stack depth. */
  depth: number;
  /** Max operand-stack depth reached (maxStack contribution). */
  maxDepth: number;
}

function emptyGen(): FuncGen {
  return { code: [], slots: new Map(), labels: [], pending: [], depth: 0, maxDepth: 0 };
}

/** Codegen a checked program AST into a CompiledProgram. */
export function generate(program: ProgramAst): CompiledProgram {
  return new Compiler().run(program);
}

class Compiler {
  private constants: Constant[] = [];
  private constIndex = new Map<string, number>();
  private globals: GlobalDecl[] = [];
  private globalIndex = new Map<string, number>();
  /** fn name → function id (1-based). */
  private fnId = new Map<string, number>();
  private functions: FunctionDecl[] = [];
  /** fn declarations found at top level (including inside top-level blocks). */
  private fnDecls: Stmt[] = [];
  private cur: FuncGen = emptyGen();
  private inFunction = false;
  private maxStack = 0;

  run(program: ProgramAst): CompiledProgram {
    // Pass 1: declarations (globals + fn table order).
    this.collectDecls(program.statements);

    // functions[0]: script top level.
    this.cur = emptyGen();
    this.inFunction = false;
    this.genStmts(program.statements);
    this.emit('HALT');
    this.finishFunction({ id: 0, name: null, paramCount: 0, localCount: 0 });

    // functions[1..N]: fn declarations in source order.
    for (const decl of this.fnDecls) {
      if (decl.kind !== 'fn') continue; // defensive
      this.cur = emptyGen();
      this.inFunction = true;
      let slot = 0;
      for (const p of decl.params) this.cur.slots.set(p, slot++);
      this.collectSlots(decl.body);
      this.genStmts(decl.body);
      this.emit('RETURN'); // implicit void return at end of body
      this.finishFunction({
        // id must equal the array position: the VM indexes functions[fnId].
        id: this.functions.length,
        name: decl.name,
        paramCount: decl.params.length,
        // collectSlots added every `let` in the body (incl. nested blocks) after
        // the params, so slots.size is the true local count.
        localCount: this.cur.slots.size,
      });
      this.inFunction = false;
    }

    return {
      magic: BYTECODE_MAGIC,
      version: BYTECODE_VERSION,
      constants: this.constants,
      globals: this.globals,
      functions: this.functions,
      entryFunctionId: 0,
      maxStack: this.maxStack,
    };
  }

  // ---- declaration collection ------------------------------------------------

  private collectDecls(stmts: Stmt[]): void {
    for (const s of stmts) {
      switch (s.kind) {
        case 'let':
          if (!this.globalIndex.has(s.name)) {
            const id = this.globals.length;
            this.globalIndex.set(s.name, id);
            this.globals.push({ name: s.name, id });
          }
          break;
        case 'fn':
          // First occurrence wins; fnDecls order defines function ids 1..N.
          if (!this.fnId.has(s.name)) {
            this.fnId.set(s.name, this.fnDecls.length + 1);
            this.fnDecls.push(s);
          }
          break;
        case 'block':
          this.collectDecls(s.body);
          break;
        case 'if':
          // v0 scope is flat per function: lets nested in control-flow bodies
          // still get one global slot (checker rejects duplicates).
          this.collectDecls(s.then);
          if (s.else) this.collectDecls(s.else);
          break;
        case 'while':
          this.collectDecls(s.body);
          break;
        default:
          break;
      }
    }
  }

  /** Allocate function-local slots for `let`s in the body (declaration order). */
  private collectSlots(stmts: Stmt[]): void {
    for (const s of stmts) {
      switch (s.kind) {
        case 'let':
          if (!this.cur.slots.has(s.name)) this.cur.slots.set(s.name, this.cur.slots.size);
          break;
        case 'block':
          this.collectSlots(s.body);
          break;
        case 'if':
          this.collectSlots(s.then);
          if (s.else) this.collectSlots(s.else);
          break;
        case 'while':
          this.collectSlots(s.body);
          break;
        case 'fn':
          break; // nested fns are rejected by the checker; never allocate here
        default:
          break;
      }
    }
  }

  // ---- emit helpers ----------------------------------------------------------

  private emit(op: OpcodeName, args: number[] = []): number {
    this.cur.code.push({ op, args });
    return this.cur.code.length - 1;
  }

  private touch(): void {
    if (this.cur.depth > this.cur.maxDepth) this.cur.maxDepth = this.cur.depth;
  }

  private newLabel(): number {
    this.cur.labels.push(-1);
    return this.cur.labels.length - 1;
  }

  private setLabel(label: number, target: number): void {
    this.cur.labels[label] = target;
  }

  private finishFunction(meta: { id: number; name: string | null; paramCount: number; localCount: number }): void {
    // Two-pass: resolve forward jump targets.
    for (const p of this.cur.pending) {
      const target = this.cur.labels[p.label] ?? -1;
      if (target < 0) throw new Error(`compiler: unresolved label for ${meta.name ?? 'top level'}`);
      const instr = this.cur.code[p.instr];
      if (!instr) throw new Error(`compiler: jump instruction ${p.instr} missing`);
      instr.args[0] = target;
    }
    if (this.cur.maxDepth > this.maxStack) this.maxStack = this.cur.maxDepth;
    this.functions.push({
      id: meta.id,
      name: meta.name,
      paramCount: meta.paramCount,
      localCount: meta.localCount,
      code: this.cur.code,
    });
  }

  // ---- statements ------------------------------------------------------------

  private genStmts(stmts: Stmt[]): void {
    for (const s of stmts) this.genStmt(s);
  }

  private genStmt(stmt: Stmt): void {
    switch (stmt.kind) {
      case 'let': {
        this.genExpr(stmt.init);
        if (this.inFunction) {
          const slot = this.cur.slots.get(stmt.name);
          if (slot === undefined) throw new Error(`compiler: no slot for local '${stmt.name}'`);
          this.emit('STORE_LOCAL', [slot]);
          this.cur.depth--;
        } else {
          const id = this.globalIndex.get(stmt.name);
          if (id === undefined) throw new Error(`compiler: no global for '${stmt.name}'`);
          this.emit('STORE_GLOBAL', [id]);
          this.cur.depth--;
        }
        this.touch();
        return;
      }
      case 'fn':
        return; // hoisted; body compiled as its own FunctionDecl
      case 'if': {
        this.genExpr(stmt.cond);
        const jf = this.emit('JUMP_IF_FALSE', [-1]);
        this.cur.depth--;
        this.touch();
        this.genStmts(stmt.then);
        if (stmt.else) {
          const jend = this.emit('JUMP', [-1]);
          const elseLabel = this.newLabel();
          this.cur.pending.push({ instr: jf, label: elseLabel });
          this.setLabel(elseLabel, this.cur.code.length);
          this.genStmts(stmt.else);
          const endLabel = this.newLabel();
          this.cur.pending.push({ instr: jend, label: endLabel });
          this.setLabel(endLabel, this.cur.code.length);
        } else {
          const endLabel = this.newLabel();
          this.cur.pending.push({ instr: jf, label: endLabel });
          this.setLabel(endLabel, this.cur.code.length);
        }
        return;
      }
      case 'while': {
        const start = this.newLabel();
        this.setLabel(start, this.cur.code.length);
        this.genExpr(stmt.cond);
        const jf = this.emit('JUMP_IF_FALSE', [-1]);
        this.cur.depth--;
        this.touch();
        this.genStmts(stmt.body);
        const startTarget = this.cur.labels[start] ?? -1;
        if (startTarget < 0) throw new Error('compiler: unresolved while-loop label');
        this.emit('JUMP', [startTarget]); // backward jump, target known
        const end = this.newLabel();
        this.cur.pending.push({ instr: jf, label: end });
        this.setLabel(end, this.cur.code.length);
        return;
      }
      case 'return': {
        if (stmt.value) this.genExpr(stmt.value);
        this.emit('RETURN');
        if (stmt.value) {
          this.cur.depth--;
          this.touch();
        }
        return;
      }
      case 'block':
        this.genStmts(stmt.body);
        return;
      case 'assign': {
        this.genExpr(stmt.value);
        // Resolve like a read: function-local slot first, then top-level global.
        if (this.inFunction) {
          const slot = this.cur.slots.get(stmt.name);
          if (slot !== undefined) {
            this.emit('STORE_LOCAL', [slot]);
            this.cur.depth--;
            this.touch();
            return;
          }
        }
        const id = this.globalIndex.get(stmt.name);
        if (id === undefined) {
          throw new Error(`compiler: unresolvable assignment target '${stmt.name}'`);
        }
        this.emit('STORE_GLOBAL', [id]);
        this.cur.depth--;
        this.touch();
        return;
      }
      case 'expr':
        this.genExpr(stmt.expr);
        this.emit('POP');
        this.cur.depth--;
        this.touch();
        return;
    }
  }

  // ---- expressions -----------------------------------------------------------

  private genExpr(node: Expr): void {
    switch (node.kind) {
      case 'number': {
        // String(-0) === '0', so -0 and 0 dedupe to the first value seen.
        const key = `n:${node.value}`;
        let idx = this.constIndex.get(key);
        if (idx === undefined) {
          idx = this.constants.length;
          this.constants.push({ kind: 'number', value: node.value });
          this.constIndex.set(key, idx);
        }
        this.emit('PUSH_CONST', [idx]);
        this.cur.depth++;
        this.touch();
        return;
      }
      case 'boolean': {
        const key = `b:${node.value}`;
        let idx = this.constIndex.get(key);
        if (idx === undefined) {
          idx = this.constants.length;
          this.constants.push({ kind: 'boolean', value: node.value });
          this.constIndex.set(key, idx);
        }
        this.emit(node.value ? 'PUSH_TRUE' : 'PUSH_FALSE', []);
        this.cur.depth++;
        this.touch();
        return;
      }
      case 'ident': {
        if (!this.inFunction) {
          const id = this.globalIndex.get(node.name);
          if (id !== undefined) {
            this.emit('LOAD_GLOBAL', [id]);
            this.cur.depth++;
            this.touch();
            return;
          }
        } else {
          const slot = this.cur.slots.get(node.name);
          if (slot !== undefined) {
            this.emit('LOAD_LOCAL', [slot]);
            this.cur.depth++;
            this.touch();
            return;
          }
          const id = this.globalIndex.get(node.name);
          if (id !== undefined) {
            this.emit('LOAD_GLOBAL', [id]);
            this.cur.depth++;
            this.touch();
            return;
          }
        }
        throw new Error(`compiler: unresolvable identifier '${node.name}'`);
      }
      case 'unary': {
        this.genExpr(node.operand);
        this.emit(node.op === '-' ? 'NEG' : 'NOT');
        return;
      }
      case 'binary': {
        this.genExpr(node.left);
        this.genExpr(node.right);
        const op = BINARY_OPCODE[node.op];
        if (!op) throw new Error(`compiler: unknown binary op '${node.op}'`);
        this.emit(op);
        this.cur.depth--; // pop b, a → push result
        this.touch();
        return;
      }
      case 'call': {
        if (node.callee.kind !== 'ident') {
          throw new Error('compiler: only named callees are supported');
        }
        const name = node.callee.name;
        for (const a of node.args) this.genExpr(a);
        const argc = node.args.length;
        const builtin = BUILTIN_IDS.indexOf(name);
        if (builtin !== -1) {
          this.emit('CALL_BUILTIN', [builtin, argc]);
          this.cur.depth = this.cur.depth - argc + 1;
          this.touch();
          return;
        }
        const fn = this.fnId.get(name);
        if (fn === undefined) throw new Error(`compiler: unknown function '${name}'`);
        this.emit('CALL', [fn, argc]);
        this.cur.depth = this.cur.depth - argc + 1;
        this.touch();
        return;
      }
    }
  }
}