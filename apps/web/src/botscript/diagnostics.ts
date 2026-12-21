/**
 * Diagnostics adapter — pure logic, no DOM/Pixi.
 *
 * Wraps @botarena/lang compile() into a shape the UI (CodeMirror lint gutter,
 * diagnostics list) can consume, plus a small debounce helper. Testable in
 * plain node (Vitest) without a browser.
 */
import { compile } from '@botarena/lang';
import type { CompiledProgram } from '@botarena/lang';

/** One compile diagnostic, UI-ready (1-based line/column, per ARCHITECTURE.md §4.4). */
export interface BotDiagnostic {
  code: string;
  name: string;
  message: string;
  /** 1-based line. */
  line: number;
  /** 1-based column. */
  column: number;
  /** 'error' for every v0 compile diagnostic (there are no warnings yet). */
  severity: 'error';
}

export interface BotAnalysis {
  ok: boolean;
  diagnostics: BotDiagnostic[];
  /** Non-null only when ok === true. */
  program: CompiledProgram | null;
}

/** Run the locked compiler and normalize diagnostics for the UI. */
export function analyzeSource(source: string): BotAnalysis {
  const result = compile(source);
  return {
    ok: result.ok,
    diagnostics: result.diagnostics.map((d) => ({
      code: d.code,
      name: d.name,
      message: d.message,
      line: d.line,
      column: d.column,
      severity: 'error' as const,
    })),
    program: result.ok ? result.program : null,
  };
}

/** "line:col CODE NAME — message" for the diagnostics list. */
export function formatDiagnostic(d: BotDiagnostic): string {
  return `${d.line}:${d.column} ${d.code} ${d.name} — ${d.message}`;
}

/**
 * Convert a diagnostic's 1-based line/column to a 0-based document range
 * covering the offending token (or at least one character). Used to position
 * CodeMirror lint markers. Returns null when the position is out of bounds.
 */
export function diagnosticRange(
  source: string,
  d: BotDiagnostic,
): { from: number; to: number } | null {
  const lines = source.split('\n');
  if (d.line < 1 || d.line > lines.length) return null;
  const line = lines[d.line - 1] ?? '';
  // Column is 1-based; clamp into the line.
  const col = Math.min(Math.max(d.column - 1, 0), line.length);
  let offset = 0;
  for (let i = 0; i < d.line - 1; i++) offset += (lines[i] ?? '').length + 1;
  const from = offset + col;
  if (from >= source.length) return null;
  // Cover the token at the position when possible (identifier/number run).
  let end = from + 1;
  while (end < source.length && /[A-Za-z0-9_]/.test(source[end] ?? '')) end++;
  return { from, to: end };
}

/** Trailing-edge debounce with cancel — used for compile-on-change. */
export interface Debounced<T> {
  (value: T): void;
  cancel(): void;
}

export function debounce<T>(fn: (value: T) => void, delayMs: number): Debounced<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const debounced = ((value: T) => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(value);
    }, delayMs);
  }) as Debounced<T>;
  debounced.cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return debounced;
}