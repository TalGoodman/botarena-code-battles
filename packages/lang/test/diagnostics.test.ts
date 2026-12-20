import { describe, expect, it } from 'vitest';
import type { CompileDiagnostic } from '../src/index.js';
import { compile } from '../src/index.js';

/**
 * Diagnostic unit tests: every error path must carry a locked code plus
 * 1-based line/column (TASKS.md W1-A, ARCHITECTURE.md §4.4).
 */
function expectDiagnostic(
  source: string,
  code: CompileDiagnostic['code'],
  line: number,
  column: number,
): void {
  const result = compile(source);
  expect(result.ok).toBe(false);
  expect(result.program).toBeNull();
  expect(result.diagnostics.length).toBeGreaterThan(0);
  const diag = result.diagnostics.find((d) => d.code === code);
  expect(diag).toBeDefined();
  expect(diag!.line).toBe(line);
  expect(diag!.column).toBe(column);
  expect(diag!.name).toMatch(/^[A-Z0-9_]+$/);
  expect(diag!.message.length).toBeGreaterThan(0);
}

describe('diagnostics carry code + line + column', () => {
  it('E1001: unexpected character', () => {
    expectDiagnostic('let x = 1;\n@', 'E1001', 2, 1);
  });

  it('E1002: line comment unterminated at EOF', () => {
    expectDiagnostic('let x = 1;\n// no newline here', 'E1002', 2, 1);
  });

  it('E2002: expected variable name after let', () => {
    expectDiagnostic('let = 5;', 'E2002', 1, 5);
  });

  it('E2003: unexpected EOF in expression', () => {
    expectDiagnostic('let x = (1 +', 'E2003', 1, 13);
  });

  it('E3001: duplicate declaration', () => {
    expectDiagnostic('let x = 1;\nlet x = 2;', 'E3001', 2, 1);
  });

  it('E3001: builtin shadowing', () => {
    expectDiagnostic('let scan = 1;', 'E3001', 1, 1);
  });

  it('E3003: unknown identifier', () => {
    expectDiagnostic('let y = z + 1;', 'E3003', 1, 9);
  });

  it('E3004: type mismatch in binary op', () => {
    expectDiagnostic('let bad = 1 + true;', 'E3004', 1, 13);
  });

  it('E3005: builtin arity mismatch', () => {
    expectDiagnostic('scan(1, 2);', 'E3005', 1, 5);
  });

  it('E3006: void builtin used as value', () => {
    expectDiagnostic('let v = move(1);', 'E3006', 1, 13);
  });

  it('diagnostics are sorted by (line, column)', () => {
    const result = compile('let x = 1;\nlet x = @;\nlet y = z;');
    expect(result.ok).toBe(false);
    const sorted = [...result.diagnostics].sort(
      (a, b) => a.line - b.line || a.column - b.column,
    );
    expect(result.diagnostics).toEqual(sorted);
  });

  it('E3008 is reserved and never emitted in v0', () => {
    // A pile of malformed programs must never produce the reserved code.
    const sources = [
      'let x = 1',
      'if (x) {',
      'fn f() { return; }',
      'let x = ;',
      'while (true) { let x = 1; let x = 2; }',
    ];
    for (const source of sources) {
      const result = compile(source);
      for (const d of result.diagnostics) {
        expect(d.code).not.toBe('E3008');
      }
    }
  });
});