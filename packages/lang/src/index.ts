import type { CompileDiagnostic, CompileOptions, CompileResult } from './bytecode.js';
import { check } from './checker.js';
import { generate } from './compiler.js';
import { parse } from './parser.js';

export * from './bytecode.js';
export { lex } from './lexer.js';
export type { LexResult, Token, TokenKind } from './lexer.js';
export type { BinOp, Expr, ProgramAst, Stmt } from './ast.js';
export { parse } from './parser.js';
export type { ParseResult } from './parser.js';
export { check } from './checker.js';
export { BUILTINS } from './checker.js';
export type { CheckResult, Type } from './checker.js';
export { generate } from './compiler.js';

/**
 * Compile BotScript v0 source to bytecode: lexer → parser → type checker →
 * code generator. Signature is LOCKED (TASKS.md W1-A):
 * compile(source, options?) → CompileResult.
 *
 * On failure, `diagnostics` is sorted by (line, column) and `program` is null.
 */
export function compile(source: string, _options?: CompileOptions): CompileResult {
  const parsed = parse(source);
  if (!parsed.ast || parsed.diagnostics.length > 0) {
    return { ok: false, program: null, diagnostics: sortDiags(parsed.diagnostics) };
  }

  const checked = check(parsed.ast);
  if (checked.diagnostics.length > 0) {
    return { ok: false, program: null, diagnostics: sortDiags(checked.diagnostics) };
  }

  try {
    const program = generate(parsed.ast);
    return { ok: true, program, diagnostics: [] };
  } catch (err) {
    // Unreachable when the checker's invariants hold. E3008 is RESERVED and
    // must not be emitted in v0 (ARCHITECTURE.md §4.4), so a codegen bug is
    // surfaced loudly as an exception rather than as a reserved diagnostic.
    throw new Error(
      `code generation failed after successful type check: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

function sortDiags(diagnostics: CompileDiagnostic[]): CompileDiagnostic[] {
  return [...diagnostics].sort((a, b) => a.line - b.line || a.column - b.column);
}