/**
 * BotScript bytecode contract — LOCKED. See ARCHITECTURE.md §5.
 * Opcode hex values, magic, and version are binding across lang/vm/sim/web.
 * Additive changes only; do not modify existing values without architect sign-off.
 */

export const BYTECODE_MAGIC = 'BOTSC' as const;
export const BYTECODE_VERSION = 1 as const;

/** Locked opcode table (ARCHITECTURE.md §5.2). 0x60+ reserved for v1. */
export const Opcode = {
  PUSH_CONST: 0x01,
  PUSH_TRUE: 0x02,
  PUSH_FALSE: 0x03,
  LOAD_LOCAL: 0x04,
  STORE_LOCAL: 0x05,
  LOAD_GLOBAL: 0x06,
  STORE_GLOBAL: 0x07,
  ADD: 0x10,
  SUB: 0x11,
  MUL: 0x12,
  DIV: 0x13,
  MOD: 0x14,
  NEG: 0x15,
  EQ: 0x20,
  NEQ: 0x21,
  LT: 0x22,
  LE: 0x23,
  GT: 0x24,
  GE: 0x25,
  AND: 0x30,
  OR: 0x31,
  NOT: 0x32,
  JUMP: 0x40,
  JUMP_IF_FALSE: 0x41,
  JUMP_IF_TRUE: 0x42,
  CALL: 0x50,
  CALL_BUILTIN: 0x51,
  POP: 0x52,
  RETURN: 0x53,
  HALT: 0x54,
} as const;

export type OpcodeName = keyof typeof Opcode;

/** Jump operands (JUMP/JUMP_IF_FALSE/JUMP_IF_TRUE args[0]) are absolute instruction
 * indices within the target function's `code` array. */
export interface Instruction {
  op: OpcodeName;
  args: number[];
}

export type Constant =
  | { kind: 'number'; value: number }
  | { kind: 'boolean'; value: boolean };

export interface GlobalDecl {
  name: string;
  id: number;
}

export interface FunctionDecl {
  /** 0 = script top level ("main"); fn declarations get 1..N in source order. */
  id: number;
  /** null only for the top-level function. */
  name: string | null;
  paramCount: number;
  localCount: number;
  code: Instruction[];
}

export interface CompiledProgram {
  magic: string;
  version: number;
  /** Deduped by value; order = first appearance. */
  constants: Constant[];
  /** Order = first declaration. */
  globals: GlobalDecl[];
  /** Top level first, then fn declarations in source order. */
  functions: FunctionDecl[];
  /** Always 0 in v0. */
  entryFunctionId: number;
  /** Compiler-computed upper bound of operand-stack depth. */
  maxStack: number;
}

/** Reserved for v1 (source name, strictness flags, ...). Empty in v0. */
export interface CompileOptions {}

/** Stable diagnostic codes — ARCHITECTURE.md §4.4. E3008 is reserved, never emitted in v0. */
export interface CompileDiagnostic {
  code: 'E1001' | 'E1002' | 'E2001' | 'E2002' | 'E2003' |
        'E3001' | 'E3002' | 'E3003' | 'E3004' | 'E3005' |
        'E3006' | 'E3007' | 'E3008';
  name: string;
  message: string;
  /** 1-based line of the offending token. */
  line: number;
  /** 1-based column of the offending token. */
  column: number;
}

export interface CompileResult {
  ok: boolean;
  /** Non-null only when ok === true. */
  program: CompiledProgram | null;
  /** Empty when ok === true; sorted by (line, column). */
  diagnostics: CompileDiagnostic[];
}