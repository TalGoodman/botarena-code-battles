/**
 * Diagnostics wiring tests (Wave 2 requirement 5): the UI-facing adapter over
 * @botarena/lang compile() must surface line/column diagnostics, and the
 * debounce helper must coalesce rapid compile-on-change calls.
 */
import { describe, expect, it, vi } from 'vitest';
import { analyzeSource, debounce, diagnosticRange, formatDiagnostic } from '../src/botscript/diagnostics.js';
import { SAMPLE_BOTS } from '../src/samples.js';

const VALID_SOURCE = SAMPLE_BOTS[0]!.source; // canonical turret sample — must compile clean

describe('analyzeSource', () => {
  it('compiles a valid sample bot with no diagnostics', () => {
    const result = analyzeSource(VALID_SOURCE);
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.program).not.toBeNull();
  });

  it('surfaces parse errors with 1-based line/column and E-codes', () => {
    const result = analyzeSource('let x = ;\nmove();\n');
    expect(result.ok).toBe(false);
    expect(result.program).toBeNull();
    expect(result.diagnostics.length).toBeGreaterThan(0);
    for (const d of result.diagnostics) {
      expect(d.line).toBeGreaterThanOrEqual(1);
      expect(d.column).toBeGreaterThanOrEqual(1);
      expect(d.severity).toBe('error');
      expect(d.code).toMatch(/^E\d{4}$/);
      expect(d.name.length).toBeGreaterThan(0);
      expect(d.message.length).toBeGreaterThan(0);
    }
  });

  it('flags unknown builtins (checker diagnostics reach the UI)', () => {
    const result = analyzeSource('let n = frobnicate(3);\n');
    expect(result.ok).toBe(false);
    expect(result.diagnostics.some((d) => d.message.toLowerCase().includes('frobnicate'))).toBe(true);
  });
});

describe('formatDiagnostic', () => {
  it('renders line:column, code, name and message', () => {
    const [d] = analyzeSource('let x = ;\n').diagnostics;
    expect(d).toBeDefined();
    const text = formatDiagnostic(d!);
    expect(text).toContain(`${d!.line}:${d!.column}`);
    expect(text).toContain(d!.code);
    expect(text).toContain(d!.name);
    expect(text).toContain(d!.message);
  });
});

describe('diagnosticRange', () => {
  it('maps a 1-based position to a 0-based doc range covering the token', () => {
    const source = 'let x = ;\n';
    const [d] = analyzeSource(source).diagnostics;
    expect(d).toBeDefined();
    const range = diagnosticRange(source, d!);
    expect(range).not.toBeNull();
    expect(range!.from).toBeGreaterThanOrEqual(0);
    expect(range!.to).toBeGreaterThan(range!.from);
    expect(range!.to).toBeLessThanOrEqual(source.length);
  });

  it('returns null for out-of-bounds positions', () => {
    const source = 'let x = 1;\n';
    const fake = { code: 'E0000', name: 'X', message: 'x', line: 99, column: 1, severity: 'error' as const };
    expect(diagnosticRange(source, fake)).toBeNull();
  });
});

describe('debounce', () => {
  it('coalesces rapid calls into one trailing invocation with the last value', () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn();
      const debounced = debounce(fn, 50);
      debounced('a');
      debounced('b');
      debounced('c');
      expect(fn).not.toHaveBeenCalled();
      vi.advanceTimersByTime(50);
      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn).toHaveBeenCalledWith('c');
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancel() suppresses the pending call', () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn();
      const debounced = debounce(fn, 50);
      debounced('x');
      debounced.cancel();
      vi.advanceTimersByTime(200);
      expect(fn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});