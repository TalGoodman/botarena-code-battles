/**
 * BotScript bytecode interpreter — ARCHITECTURE.md §7 (locked contract).
 *
 * Sandbox properties:
 *  - fixed instruction budget per run() call; an infinite bot loop can never
 *    freeze a match (budget_exhausted is a normal per-tick termination).
 *  - resumable: state persists across run() calls (functionId, pc, stack,
 *    locals, call stack, globals).
 *  - deterministic: no Math.random, no wall-clock reads, no I/O, no eval.
 *
 * Value model: language values are `number` (f64) or `boolean` only — the
 * type checker guarantees no other shapes reach the VM. Runtime type
 * mismatches are defensive INTERNAL errors (unreachable for checked programs).
 */

import type { CompiledProgram, FunctionDecl } from '@botarena/lang';
import {
  BUILTIN_IDS,
  DEFAULT_INSTRUCTION_BUDGET,
  MAX_CALL_DEPTH,
  MAX_STACK_SLOTS,
  type VMError,
  type VMErrorCode,
  type VMHost,
  type VMInstance,
  type VMOptions,
  type VMRunResult,
  type VMRunStatus,
  type VMSnapshot,
} from './host.js';

/** Arity table for the locked builtin ids (scan, move, turn, fire, energy). */
export const BUILTIN_ARITY: readonly number[] = [1, 1, 1, 1, 0];

/** Runtime value on the operand stack / in locals / globals. */
type Val = number | boolean;

/** One activation frame. `base` = operand-stack depth at call time, so a
 *  RETURN can distinguish "stack holds exactly one return value" from a bare
 *  `return;` (compiler stack discipline, §5.1). */
interface Frame {
  funcId: number;
  pc: number;
  locals: Val[];
  base: number;
}

class VMErrorSignal {
  constructor(readonly code: VMErrorCode, readonly message: string, readonly pc: number) {}
}

type RunMode = 'running' | 'halted' | 'error';

/**
 * Create a VM instance for one compiled program. One instance per tank per
 * match; persist it across ticks and call run(budget) each tick.
 */
export function createVM(
  program: CompiledProgram,
  host: VMHost,
  options: VMOptions = {},
): VMInstance {
  const maxCallDepth = options.maxCallDepth ?? MAX_CALL_DEPTH;
  const maxStackSlots = options.maxStackSlots ?? MAX_STACK_SLOTS;

  const functions: FunctionDecl[] = program.functions;
  const constants = program.constants;
  const globals: Val[] = program.globals.map(() => 0);

  let mode: RunMode = 'running';
  let error: VMError | null = null;
  let stack: Val[] = [];
  let frames: Frame[] = [];
  let totalExecuted = 0;

  function push(v: Val, pc: number): void {
    if (stack.length >= maxStackSlots) {
      throw new VMErrorSignal('STACK_OVERFLOW', 'operand stack overflow', pc);
    }
    stack.push(v);
  }

  function pop(pc: number): Val {
    if (stack.length === 0) {
      throw new VMErrorSignal('INTERNAL', 'operand stack underflow', pc);
    }
    return stack.pop()!;
  }

  function popNumber(pc: number): number {
    const v = pop(pc);
    if (typeof v !== 'number') {
      throw new VMErrorSignal('INTERNAL', 'expected number operand', pc);
    }
    return v;
  }

  function popBoolean(pc: number): boolean {
    const v = pop(pc);
    if (typeof v !== 'boolean') {
      throw new VMErrorSignal('INTERNAL', 'expected boolean operand', pc);
    }
    return v;
  }

  /** Truthiness for jump conditions (checker guarantees booleans; defensive). */
  function truthy(v: Val): boolean {
    return typeof v === 'boolean' ? v : v !== 0;
  }

  /** RETURN semantics: pop the return value if the frame produced one,
   *  otherwise void (push 0 — void results are never observable in checked
   *  programs). Top-level RETURN halts the bot (§7 rule 4). */
  function doReturn(): void {
    const frame = frames[frames.length - 1]!;
    const fn = functions[frame.funcId]!;
    frames.pop();
    if (fn.id === 0) {
      // Top-level return: bot is done; discard any leftover values.
      mode = 'halted';
      stack = [];
      return;
    }
    if (stack.length > frame.base) {
      stack.push(pop(frame.pc));
    } else {
      stack.push(0); // void return
    }
  }

  function callBuiltin(id: number, argc: number, pc: number): void {
    if (id < 0 || id >= BUILTIN_IDS.length) {
      throw new VMErrorSignal('UNKNOWN_BUILTIN', `unknown builtin id ${id}`, pc);
    }
    const expected = BUILTIN_ARITY[id]!;
    if (argc !== expected) {
      throw new VMErrorSignal(
        'ARG_COUNT_MISMATCH',
        `builtin ${BUILTIN_IDS[id]} expects ${expected} argument(s), got ${argc}`,
        pc,
      );
    }
    const args: number[] = [];
    for (let i = argc - 1; i >= 0; i--) args[i] = popNumber(pc);
    const name = BUILTIN_IDS[id]!;
    switch (name) {
      case 'scan':
        push(host.scan(args[0]!), pc);
        return;
      case 'energy':
        push(host.energy(), pc);
        return;
      case 'move':
        host.move(args[0]!);
        push(0, pc); // void builtin: placeholder keeps stack discipline (§5.1)
        return;
      case 'turn':
        host.turn(args[0]!);
        push(0, pc);
        return;
      case 'fire':
        host.fire(args[0]!);
        push(0, pc);
        return;
    }
  }

  function execInstruction(frame: Frame, pc: number): void {
    const fn = functions[frame.funcId]!;
    if (pc >= fn.code.length) {
      // Implicit fall-through: top level halts, functions return void.
      if (fn.id === 0) {
        mode = 'halted';
        stack = [];
      } else {
        doReturn();
      }
      return;
    }
    const instr = fn.code[pc]!;
    frame.pc = pc + 1;
    switch (instr.op) {
      case 'PUSH_CONST': {
        const c = constants[instr.args[0]!];
        if (!c) throw new VMErrorSignal('INTERNAL', 'bad constant index', pc);
        push(c.value, pc);
        return;
      }
      case 'PUSH_TRUE':
        push(true, pc);
        return;
      case 'PUSH_FALSE':
        push(false, pc);
        return;
      case 'LOAD_LOCAL': {
        const slot = instr.args[0]!;
        if (slot >= frame.locals.length) {
          throw new VMErrorSignal('INTERNAL', 'bad local slot', pc);
        }
        push(frame.locals[slot]!, pc);
        return;
      }
      case 'STORE_LOCAL': {
        const slot = instr.args[0]!;
        if (slot >= frame.locals.length) {
          throw new VMErrorSignal('INTERNAL', 'bad local slot', pc);
        }
        frame.locals[slot] = pop(pc);
        return;
      }
      case 'LOAD_GLOBAL': {
        const id = instr.args[0]!;
        if (id >= globals.length) {
          throw new VMErrorSignal('INTERNAL', 'bad global id', pc);
        }
        push(globals[id]!, pc);
        return;
      }
      case 'STORE_GLOBAL': {
        const id = instr.args[0]!;
        if (id >= globals.length) {
          throw new VMErrorSignal('INTERNAL', 'bad global id', pc);
        }
        globals[id] = pop(pc);
        return;
      }
      case 'ADD': {
        const b = popNumber(pc);
        const a = popNumber(pc);
        push(a + b, pc);
        return;
      }
      case 'SUB': {
        const b = popNumber(pc);
        const a = popNumber(pc);
        push(a - b, pc);
        return;
      }
      case 'MUL': {
        const b = popNumber(pc);
        const a = popNumber(pc);
        push(a * b, pc);
        return;
      }
      case 'DIV': {
        const b = popNumber(pc);
        const a = popNumber(pc);
        if (b === 0) throw new VMErrorSignal('DIV_BY_ZERO', 'division by zero', pc);
        push(a / b, pc);
        return;
      }
      case 'MOD': {
        const b = popNumber(pc);
        const a = popNumber(pc);
        if (b === 0) throw new VMErrorSignal('MOD_BY_ZERO', 'modulo by zero', pc);
        push(a % b, pc);
        return;
      }
      case 'NEG':
        push(-popNumber(pc), pc);
        return;
      case 'EQ': {
        const b = pop(pc);
        const a = pop(pc);
        push(a === b, pc);
        return;
      }
      case 'NEQ': {
        const b = pop(pc);
        const a = pop(pc);
        push(a !== b, pc);
        return;
      }
      case 'LT': {
        const b = popNumber(pc);
        const a = popNumber(pc);
        push(a < b, pc);
        return;
      }
      case 'LE': {
        const b = popNumber(pc);
        const a = popNumber(pc);
        push(a <= b, pc);
        return;
      }
      case 'GT': {
        const b = popNumber(pc);
        const a = popNumber(pc);
        push(a > b, pc);
        return;
      }
      case 'GE': {
        const b = popNumber(pc);
        const a = popNumber(pc);
        push(a >= b, pc);
        return;
      }
      case 'AND': {
        const b = pop(pc);
        const a = pop(pc);
        push(truthy(a) && truthy(b), pc);
        return;
      }
      case 'OR': {
        const b = pop(pc);
        const a = pop(pc);
        push(truthy(a) || truthy(b), pc);
        return;
      }
      case 'NOT':
        push(!popBoolean(pc), pc);
        return;
      case 'JUMP':
        frame.pc = instr.args[0]!;
        return;
      case 'JUMP_IF_FALSE':
        if (!truthy(pop(pc))) frame.pc = instr.args[0]!;
        return;
      case 'JUMP_IF_TRUE':
        if (truthy(pop(pc))) frame.pc = instr.args[0]!;
        return;
      case 'CALL': {
        const fnId = instr.args[0]!;
        const argc = instr.args[1]!;
        if (fnId < 0 || fnId >= functions.length) {
          throw new VMErrorSignal('INTERNAL', 'bad function id', pc);
        }
        const callee = functions[fnId]!;
        if (argc !== callee.paramCount) {
          throw new VMErrorSignal(
            'ARG_COUNT_MISMATCH',
            `function ${callee.name ?? fnId} expects ${callee.paramCount} argument(s), got ${argc}`,
            pc,
          );
        }
        if (frames.length >= maxCallDepth) {
          throw new VMErrorSignal('CALL_DEPTH_EXCEEDED', `call depth exceeds ${maxCallDepth}`, pc);
        }
        const args: Val[] = [];
        for (let i = argc - 1; i >= 0; i--) args[i] = pop(pc);
        const locals: Val[] = new Array(callee.localCount).fill(0);
        for (let i = 0; i < argc; i++) locals[i] = args[i]!;
        frames.push({ funcId: fnId, pc: 0, locals, base: stack.length });
        return;
      }
      case 'CALL_BUILTIN':
        callBuiltin(instr.args[0]!, instr.args[1]!, pc);
        return;
      case 'POP':
        pop(pc);
        return;
      case 'RETURN':
        doReturn();
        return;
      case 'HALT':
        mode = 'halted';
        stack = [];
        return;
    }
  }

  function runOnce(budget: number): VMRunResult {
    let executed = 0;
    try {
      while (executed < budget) {
        const frame = frames[frames.length - 1];
        if (!frame) {
          // No frame (e.g. after a top-level halt wiped state).
          mode = mode === 'error' ? 'error' : 'halted';
          break;
        }
        execInstruction(frame, frame.pc);
        executed++;
        totalExecuted++;
        if (mode !== 'running') break;
      }
    } catch (e) {
      if (e instanceof VMErrorSignal) {
        mode = 'error';
        error = { code: e.code, message: e.message, pc: e.pc };
      } else {
        mode = 'error';
        error = {
          code: 'INTERNAL',
          message: e instanceof Error ? e.message : String(e),
          pc: frames[frames.length - 1]?.pc ?? 0,
        };
      }
    }
    if (mode === 'error' && error) {
      return { status: 'error', instructionsExecuted: executed, error };
    }
    if (mode === 'halted') {
      return { status: 'halted', instructionsExecuted: executed, error: null };
    }
    return { status: 'budget_exhausted', instructionsExecuted: executed, error: null };
  }

  const instance: VMInstance = {
    run(budget?: number): VMRunResult {
      if (mode === 'halted') {
        return { status: 'halted', instructionsExecuted: 0, error: null };
      }
      if (mode === 'error') {
        return { status: 'error', instructionsExecuted: 0, error };
      }
      return runOnce(budget ?? DEFAULT_INSTRUCTION_BUDGET);
    },
    reset(): void {
      mode = 'running';
      error = null;
      stack = [];
      frames = [{ funcId: program.entryFunctionId, pc: 0, locals: [], base: 0 }];
      for (let i = 0; i < globals.length; i++) globals[i] = 0;
      totalExecuted = 0;
    },
    snapshot(): VMSnapshot {
      const frame = frames[frames.length - 1];
      return {
        functionId: frame ? frame.funcId : program.entryFunctionId,
        pc: frame ? frame.pc : 0,
        callStackDepth: frames.length,
        stackDepth: stack.length,
        instructionsExecuted: totalExecuted,
      };
    },
  };

  // Initial state: top-level frame active.
  instance.reset();
  return instance;
}
