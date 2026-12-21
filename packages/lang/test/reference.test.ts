import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ARCHITECTURE_PATH,
  DOC_PATH,
  REGENERATION_COMMAND,
  buildBuiltinRows,
  extractErrorCodes,
  renderLanguageReference,
} from '../scripts/generate-language-reference.js';
import { BUILTINS, compile } from '../src/index.js';

/**
 * Freshness test for docs/language-reference.md (TASKS.md W2-B): the document
 * must never drift from its sources (ARCHITECTURE.md §4/§6 + the BUILTINS
 * export). Mirrors the UPDATE_GOLDEN=1 pattern of the golden tests — when
 * UPDATE_REFERENCE=1 is set the file is rewritten and the test passes.
 */
const update = process.env.UPDATE_REFERENCE === '1';

describe('docs/language-reference.md freshness', () => {
  it('is up to date with its generated sources', () => {
    const rendered = renderLanguageReference();
    if (update) {
      writeFileSync(DOC_PATH, rendered);
      expect(readFileSync(DOC_PATH, 'utf8')).toBe(rendered);
      return;
    }
    let onDisk: string;
    try {
      onDisk = readFileSync(DOC_PATH, 'utf8');
    } catch {
      throw new Error(
        `doc is stale: ${DOC_PATH} is missing — run ${REGENERATION_COMMAND}`,
      );
    }
    if (onDisk !== rendered) {
      throw new Error(
        `doc is stale: docs/language-reference.md does not match its sources — ` +
          `run ${REGENERATION_COMMAND}`,
      );
    }
    expect(onDisk).toBe(rendered);
  });

  it('builtin table is generated from the BUILTINS export (single source of truth)', () => {
    const rows = buildBuiltinRows();
    expect(rows.map((r) => r.name)).toEqual(Object.keys(BUILTINS));
    for (const row of rows) {
      const sig = BUILTINS[row.name]!;
      expect(row.arity).toBe(sig.min === sig.max ? String(sig.min) : `${sig.min}..${sig.max}`);
      expect(row.arg).toBe(sig.arg);
      expect(row.ret).toBe(sig.ret);
      expect(row.semantics.length).toBeGreaterThan(0);
    }
  });

  it('error-code table covers every locked diagnostic code', () => {
    const codes = extractErrorCodes(readFileSync(ARCHITECTURE_PATH, 'utf8')).map((r) => r.code);
    // Locked set per ARCHITECTURE.md §4.4.
    expect(codes).toEqual([
      'E1001',
      'E1002',
      'E2001',
      'E2002',
      'E2003',
      'E3001',
      'E3002',
      'E3003',
      'E3004',
      'E3005',
      'E3006',
      'E3007',
      'E3008',
    ]);
  });

  it('every example in the doc compiles clean', () => {
    const doc = readFileSync(DOC_PATH, 'utf8');
    const blocks = [...doc.matchAll(/```botscript\n([\s\S]*?)```/g)].map((m) => m[1]!);
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    for (const source of blocks) {
      const result = compile(source);
      expect(result.diagnostics).toEqual([]);
      expect(result.ok).toBe(true);
    }
  });
});