import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile } from '@botarena/lang';
import type { CompiledProgram } from '@botarena/lang';
import { runMatch } from '../src/index.js';
import type { MatchConfig, MatchEndReason, MatchResult } from '../src/index.js';

// vitest runs from packages/sim — the sample bots live at the repo root.
const samplesDir = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..', 'samples');

const SAMPLE_BOTS = ['turret', 'charger', 'sniper', 'evader'] as const;
type SampleBot = (typeof SAMPLE_BOTS)[number];

function loadSample(name: SampleBot): string {
  return readFileSync(join(samplesDir, `${name}.bot`), 'utf8');
}

function compileSample(name: SampleBot): CompiledProgram {
  const result = compile(loadSample(name));
  expect(result.ok, `${name}.bot failed to compile`).toBe(true);
  expect(result.diagnostics, `${name}.bot produced diagnostics`).toEqual([]);
  expect(result.program).not.toBeNull();
  return result.program!;
}

function makeConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    seed: 12345,
    arena: { width: 200, height: 200, walls: [] },
    // Modest limit so the whole pairwise sweep stays fast; a budget of 5k
    // per tick keeps the loop-heavy samples (turret/sniper/evader are
    // `while (true)`) resumable across ticks without burning wall-clock.
    tickLimit: 1500,
    instructionBudget: 5_000,
    maxEnergy: 100,
    tanks: [
      { x: 20, y: 100, headingDeg: 0 },
      { x: 180, y: 100, headingDeg: 180 },
    ],
    ...overrides,
  };
}

/** All 6 unordered pairs of the 4 sample bots, in stable order. */
function pairwise(): [SampleBot, SampleBot][] {
  const pairs: [SampleBot, SampleBot][] = [];
  for (let i = 0; i < SAMPLE_BOTS.length; i++) {
    for (let j = i + 1; j < SAMPLE_BOTS.length; j++) {
      pairs.push([SAMPLE_BOTS[i]!, SAMPLE_BOTS[j]!]);
    }
  }
  return pairs;
}

function assertValidResult(r: MatchResult): void {
  const reasons: MatchEndReason[] = ['last_stand', 'tick_limit', 'all_destroyed'];
  expect(reasons).toContain(r.endReason);
  // Winner semantics (§8): last_stand names a survivor; every other end is a draw.
  if (r.endReason === 'last_stand') {
    expect(r.winnerId).toBeTypeOf('number');
    expect(r.winnerId!).toBeGreaterThanOrEqual(0);
    expect(r.winnerId!).toBeLessThan(2);
  } else {
    expect(r.winnerId).toBeNull();
  }
  expect(r.ticks).toBeGreaterThanOrEqual(0);
  expect(r.tickHashes).toHaveLength(r.ticks);
  expect(r.tickHashes.every((h) => /^[0-9a-f]{8}$/.test(h))).toBe(true);
}

describe('sample bots — compile clean (@botarena/lang)', () => {
  for (const name of SAMPLE_BOTS) {
    it(`${name}.bot compiles with ok:true and zero diagnostics`, () => {
      const program = compileSample(name);
      expect(program).not.toBeNull();
    });
  }
});

describe('sample bots — pairwise matches (@botarena/sim)', () => {
  for (const [a, b] of pairwise()) {
    it(`${a} vs ${b}: finishes with a result, no bot_error, deterministic replay`, () => {
      const programs = [compileSample(a), compileSample(b)] as [CompiledProgram, CompiledProgram];
      const config = makeConfig();

      const first = runMatch(config, programs);
      assertValidResult(first);
      expect(first.events.filter((e) => e.type === 'bot_error')).toEqual([]);

      // Second identical run — same inputs must replay bit-for-bit (§8.4).
      const second = runMatch(config, programs);
      expect(second.tickHashes).toEqual(first.tickHashes);
      expect(second).toEqual(first);
    });
  }
});