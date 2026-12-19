/**
 * VM contract — LOCKED. See ARCHITECTURE.md §7.
 * The VM is the sandbox: no eval, no I/O, fixed instruction budget per tick,
 * resumable execution. Host calls implement the BotScript builtins (§6).
 */

import type { CompiledProgram } from '@botarena/lang';

/** Built-in host interface — the sim implements this (§6, §8). */
export interface VMHost {
  /** Ray distance to nearest obstacle along heading+angle, or -1 beyond SCAN_RANGE. */
  scan(angle: number): number;
  /** Move forward along heading by speed world units, clamped to [0, MAX_MOVE_SPEED]. */
  move(speed: number): void;
  /** heading += deg, wrapped to [0, 360). */
  turn(deg: number): void;
  /** Fire bullet; cost 10*power energy; no-op if energy < cost or cooldown active. */
  fire(power: number): void;
  /** Current tank energy in world units. */
  energy(): number;
}

export type VMRunStatus = 'halted' | 'budget_exhausted' | 'error';

export type VMErrorCode =
  | 'DIV_BY_ZERO'
  | 'MOD_BY_ZERO'
  | 'STACK_OVERFLOW'
  | 'CALL_DEPTH_EXCEEDED'
  | 'UNKNOWN_BUILTIN'
  | 'ARG_COUNT_MISMATCH'
  | 'INTERNAL';

export interface VMError {
  code: VMErrorCode;
  message: string;
  /** Instruction pointer where the error occurred. */
  pc: number;
}

export interface VMRunResult {
  status: VMRunStatus;
  instructionsExecuted: number;
  error: VMError | null;
}

/** Observability snapshot (step debugger, replay tooling). */
export interface VMSnapshot {
  functionId: number;
  pc: number;
  callStackDepth: number;
  stackDepth: number;
  instructionsExecuted: number;
}

export interface VMOptions {
  /** Default MAX_CALL_DEPTH (256). */
  maxCallDepth?: number;
  /** Default MAX_STACK_SLOTS (4096). */
  maxStackSlots?: number;
}

/**
 * One VM instance per tank per match, persisted across ticks.
 * - run(budget): resume from saved state; `budget_exhausted` is a normal per-tick
 *   termination, NOT an error. Each builtin host call counts as 1 instruction.
 * - reset(): pristine state, same program (replay/determinism support).
 */
export interface VMInstance {
  run(budget?: number): VMRunResult;
  reset(): void;
  snapshot(): VMSnapshot;
}

export const DEFAULT_INSTRUCTION_BUDGET = 100_000;
export const MAX_CALL_DEPTH = 256;
export const MAX_STACK_SLOTS = 4096;

/** Builtin ids — locked order (ARCHITECTURE.md §6). CALL_BUILTIN args[0] indexes this. */
export const BUILTIN_IDS = ['scan', 'move', 'turn', 'fire', 'energy'] as const;
export type BuiltinId = (typeof BUILTIN_IDS)[number];

/**
 * STUB — Wave 1 (card t_7a29e1cd, task W1-B) replaces this with the real
 * sandboxed interpreter. Signature is LOCKED.
 */
export function createVM(
  _program: CompiledProgram,
  _host: VMHost,
  _options?: VMOptions,
): VMInstance {
  throw new Error(
    'NOT_IMPLEMENTED: @botarena/vm createVM — Wave 1 replaces this stub (see TASKS.md W1-B)',
  );
}