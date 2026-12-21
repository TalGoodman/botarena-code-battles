import { describe, expect, it } from 'vitest';
import { compile } from '@botarena/lang';
import type { CompiledProgram } from '@botarena/lang';
import { runMatch, runMatchStepped } from '../src/index.js';
import type { MatchConfig, TickSnapshot } from '../src/index.js';

function compileAll(sources: string[]): CompiledProgram[] {
  return sources.map((src) => {
    const result = compile(src);
    if (!result.ok) {
      throw new Error(`compile failed: ${JSON.stringify(result.diagnostics)}`);
    }
    return result.program!;
  });
}

function makeConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    seed: 12345,
    arena: { width: 200, height: 200, walls: [] },
    tickLimit: 100,
    instructionBudget: 100_000,
    maxEnergy: 100,
    tanks: [
      { x: 20, y: 100, headingDeg: 0 },
      { x: 180, y: 100, headingDeg: 180 },
    ],
    ...overrides,
  };
}

/** Fires power-1 shots every outer iteration (same bot as engine.test.ts). */
const SHOOTER = `
let n = 0;
while (n < 1000000) {
  fire(1);
  n = n + 1;
}
`;

/** Turns in place forever: stationary target, exhausts budget every tick. */
const LOOPER = `
while (true) {
  turn(1);
}
`;

/** Patrols: scans, moves, turns — a realistic long-running bot. */
const PATROLLER = `
let t = 0;
while (t < 1000000) {
  let d = scan(0);
  if (d > 0) {
    move(4);
  }
  turn(9);
  t = t + 1;
}
`;

describe('sim stepper — runMatchStepped (Wave 2)', () => {
  it('stepped run is bit-for-bit identical to runMatch', () => {
    const programs = compileAll([SHOOTER, PATROLLER]);
    const config = makeConfig({ tickLimit: 20, instructionBudget: 5_000, maxEnergy: 200 });
    const batch = runMatch(config, programs);

    const stepper = runMatchStepped(config, programs);
    const snapshots: TickSnapshot[] = [];
    for (;;) {
      const s = stepper.step();
      if (s === null) break; // generator exhausted — match finished
      snapshots.push(s);
    }
    const stepped = stepper.result();

    expect(stepped).toEqual(batch);
    expect(snapshots).toHaveLength(batch.ticks);
    snapshots.forEach((s, i) => {
      expect(s.tick).toBe(i + 1);
      expect(s.hash).toBe(batch.tickHashes[i]);
    });
  });

  it('step() yields one snapshot per tick, then null once finished', () => {
    const programs = compileAll([SHOOTER, LOOPER]);
    const config = makeConfig({ tickLimit: 3, instructionBudget: 5_000 });
    const stepper = runMatchStepped(config, programs);

    expect(stepper.finished).toBe(false);
    for (let tick = 1; tick <= 3; tick++) {
      const s = stepper.step();
      expect(s).not.toBeNull();
      expect(s!.tick).toBe(tick);
      expect(s!.hash).toMatch(/^[0-9a-f]{8}$/);
    }
    expect(stepper.step()).toBeNull();
    expect(stepper.finished).toBe(true);
    expect(stepper.result().endReason).toBe('tick_limit');
  });

  it('snapshots are detached copies — caller mutation cannot corrupt the match', () => {
    const programs = compileAll([SHOOTER, PATROLLER]);
    const config = makeConfig({ tickLimit: 10, instructionBudget: 5_000, maxEnergy: 200 });

    const stepper = runMatchStepped(config, programs);
    const first = stepper.step();
    expect(first).not.toBeNull();
    first!.tanks[0]!.x = -12345;
    first!.events.push({ type: 'bullet_fired', ownerId: 99, tick: 999 });

    const second = stepper.step();
    expect(second).not.toBeNull();
    expect(second!.tanks[0]!.x).not.toBe(-12345);
    expect(second!.events.some((e) => e.type === 'bullet_fired' && e.ownerId === 99)).toBe(false);

    const result = stepper.result();
    expect(result).toEqual(runMatch(config, programs));
  });

  it('last_stand ends the match with a winner and a final snapshot', () => {
    // SHOOTER fires straight down the +x axis at the stationary LOOPER;
    // 2 hits × 30 dmg > maxEnergy 40 → tank 1 destroyed → last_stand.
    const programs = compileAll([SHOOTER, LOOPER]);
    const config = makeConfig({ tickLimit: 60, instructionBudget: 5_000, maxEnergy: 40 });

    const stepper = runMatchStepped(config, programs);
    let last: TickSnapshot | null = null;
    for (;;) {
      const s = stepper.step();
      if (s === null) break;
      last = s;
    }
    expect(last).not.toBeNull();
    expect(stepper.finished).toBe(true);

    const result = stepper.result();
    expect(result.endReason).toBe('last_stand');
    expect(result.winnerId).toBe(0);
    expect(result.tickHashes).toHaveLength(result.ticks);
    expect(last!.tanks[1]!.alive).toBe(false);
    expect(result).toEqual(runMatch(config, programs));
  });

  it('tickLimit 0 finishes immediately with a tick_limit draw', () => {
    const programs = compileAll([SHOOTER, LOOPER]);
    const config = makeConfig({ tickLimit: 0 });

    const stepper = runMatchStepped(config, programs);
    expect(stepper.step()).toBeNull();
    expect(stepper.finished).toBe(true);

    const result = stepper.result();
    expect(result.endReason).toBe('tick_limit');
    expect(result.ticks).toBe(0);
    expect(result.tickHashes).toEqual([]);
    expect(result).toEqual(runMatch(config, programs));
  });

  it('result() before completion drains the match to the same result', () => {
    const programs = compileAll([SHOOTER, PATROLLER]);
    const config = makeConfig({ tickLimit: 15, instructionBudget: 5_000, maxEnergy: 200 });

    const stepper = runMatchStepped(config, programs);
    stepper.step(); // consume one tick, then drain via result()
    const drained = stepper.result();
    expect(drained).toEqual(runMatch(config, programs));
    expect(stepper.finished).toBe(true);
    expect(stepper.step()).toBeNull();
  });
});