import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile } from '../src/index.js';

/**
 * Golden-file compiler tests (TASKS.md W1-A): every fixture must compile to
 * byte-identical bytecode on every run. Regenerate with:
 *   UPDATE_GOLDEN=1 pnpm --filter @botarena/lang test
 */
const dir = join(dirname(fileURLToPath(import.meta.url)), 'golden');
const update = process.env.UPDATE_GOLDEN === '1';

const sources = readdirSync(dir)
  .filter((f) => f.endsWith('.bs'))
  .sort();

describe('compiler golden files', () => {
  it('fixture set is non-empty', () => {
    expect(sources.length).toBeGreaterThanOrEqual(3);
  });

  for (const file of sources) {
    it(`${file} compiles to the locked bytecode`, () => {
      const source = readFileSync(join(dir, file), 'utf8');
      const result = compile(source);
      expect(result.diagnostics).toEqual([]);
      expect(result.ok).toBe(true);
      const program = result.program;
      expect(program).not.toBeNull();
      const serialized = JSON.stringify(program, null, 2) + '\n';
      // Determinism: compiling the same source twice in-process is identical.
      expect(JSON.stringify(compile(source).program, null, 2) + '\n').toBe(serialized);
      const expectedPath = join(dir, file.replace(/\.bs$/, '.expected.json'));
      if (update) {
        writeFileSync(expectedPath, serialized);
      } else {
        expect(readFileSync(expectedPath, 'utf8')).toBe(serialized);
      }
    });
  }
});