import type { CompileOptions, CompileResult } from './bytecode.js';

export * from './bytecode.js';

/**
 * STUB — Wave 1 (card t_7a29e1cd, task W1-A) replaces this with the real
 * lexer → parser → type checker → bytecode compiler. Signature is LOCKED
 * (TASKS.md W1-A): compile(source, options?) → CompileResult.
 */
export function compile(_source: string, _options?: CompileOptions): CompileResult {
  throw new Error(
    'NOT_IMPLEMENTED: @botarena/lang compile — Wave 1 replaces this stub (see TASKS.md W1-A)',
  );
}