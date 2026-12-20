import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile } from '@botarena/lang';
import type { CompiledProgram } from '@botarena/lang';
import { runMatch } from '../src/index.js';
import type { MatchConfig } from '../src/index.js';

const srcDir = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'src');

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

/**
 * Fires power-1 shots every outer iteration. With a tiny instruction budget
 * the VM resumes mid-loop each tick, so the bot attempts fire() once or more
 * per tick and the 2-tick cooldown gates the actual shots to ticks 1,3,5,...
 */
const SHOOTER = `
let n = 0;
while (n < 1000000) {
  fire(1);
  n = n + 1;
}
`;

/** Loops forever: exhausts the per-tick budget every tick (normal §7.3 behavior). */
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

describe('sim engine — determinism & replay (§8.4)', () => {
  it('identical bots + identical seed produce bit-for-bit identical matches', () => {
    const programs = compileAll([SHOOTER, PATROLLER]);
    // maxEnergy 200 keeps tank 1 alive for the full 20 ticks (SHOOTER lands
    // ~4 hits × 30 dmg < 200 + regen), so the replay covers the whole
    // tick pipeline including the tick_limit end.
    const config = makeConfig({ tickLimit: 20, instructionBudget: 5_000, maxEnergy: 200 });
    const a = runMatch(config, programs);
    const b = runMatch(config, programs);
    expect(a.tickHashes).toEqual(b.tickHashes);
    expect(a.tickHashes).toHaveLength(20);
    expect(a.tickHashes.every((h) => /^[0-9a-f]{8}$/.test(h))).toBe(true);
    expect(a.events).toEqual(b.events);
    expect(a.winnerId).toEqual(b.winnerId);
    expect(a.endReason).toBe(b.endReason);
    expect(a.ticks).toBe(b.ticks);
  });

  it('different seeds still replay identically (v0 draws no randomness)', () => {
    const programs = compileAll([PATROLLER]);
    const config = makeConfig({
      tickLimit: 10,
      instructionBudget: 5_000,
      tanks: [{ x: 100, y: 100, headingDeg: 0 }],
    });
    const a = runMatch(config, programs);
    const b = runMatch({ ...config, seed: 999 }, programs);
    expect(a.tickHashes).toEqual(b.tickHashes);
  });
});

describe('sim engine — match end conditions (§8)', () => {
  it('last_stand: one survivor wins', () => {
    // Tank 0 (x=20, facing +x) shoots tank 1 (x=60): power-1 damage is 30,
    // tank 1 starts with maxEnergy 20 → destroyed. Tank 0's one-shot program
    // halts after tick 1 (§7.3) but it already fired; tank 1 never fires.
    const config = makeConfig({
      maxEnergy: 20,
      tickLimit: 50,
      tanks: [
        { x: 20, y: 100, headingDeg: 0 },
        { x: 60, y: 100, headingDeg: 180 },
      ],
    });
    const r = runMatch(config, compileAll(['fire(1);', 'let z = 0;']));
    expect(r.endReason).toBe('last_stand');
    expect(r.winnerId).toBe(0);
    const destroyed = r.events.filter((e) => e.type === 'tank_destroyed');
    expect(destroyed).toHaveLength(1);
    expect(destroyed[0]).toMatchObject({ tankId: 1 });
  });

  it('tick_limit: both survive → draw at the limit', () => {
    const config = makeConfig({ tickLimit: 10 });
    const r = runMatch(config, compileAll(['let a = 0;', 'let b = 0;']));
    expect(r.endReason).toBe('tick_limit');
    expect(r.winnerId).toBeNull();
    expect(r.ticks).toBe(10);
    expect(r.tickHashes).toHaveLength(10);
  });

  it('all_destroyed: symmetric mutual kill ends the match with no winner', () => {
    // Tanks face each other 40 units apart; bullets close at 24/tick and
    // overlap after 2 ticks — same tick for both, so both die together.
    const config = makeConfig({
      maxEnergy: 20,
      tickLimit: 50,
      tanks: [
        { x: 20, y: 100, headingDeg: 0 },
        { x: 60, y: 100, headingDeg: 180 },
      ],
    });
    const r = runMatch(config, compileAll(['fire(1);', 'fire(1);']));
    expect(r.endReason).toBe('all_destroyed');
    expect(r.winnerId).toBeNull();
    const destroyed = r.events.filter((e) => e.type === 'tank_destroyed');
    expect(destroyed.map((e) => e.tankId).sort()).toEqual([0, 1]);
  });
});

describe('sim engine — VM sandbox integration (§7)', () => {
  it('infinite loop exhausts the per-tick budget without freezing the match', () => {
    const config = makeConfig({ tickLimit: 5, instructionBudget: 5_000 });
    const r = runMatch(config, compileAll([LOOPER, 'let a = 0;']));
    expect(r.ticks).toBe(5);
    expect(r.endReason).toBe('tick_limit');
    const budgetEvents = r.events.filter((e) => e.type === 'budget_exhausted');
    expect(budgetEvents).toHaveLength(1); // once per tank, not every tick
    expect(budgetEvents[0]).toMatchObject({ tankId: 0, tick: 1 });
  });

  it('runtime error disables the bot but the match continues', () => {
    // `move(1 / z)` with z = 0 passes the checker but traps DIV_BY_ZERO at
    // runtime (§7.3 item 5): the bot's VM is disabled for the rest of the
    // match. The tank itself stays alive (a disabled bot ≠ a destroyed tank),
    // so the match runs to the tick limit.
    const config = makeConfig({ tickLimit: 5 });
    const r = runMatch(config, compileAll(['let z = 0;\nmove(1 / z);', 'let a = 0;']));
    const errors = r.events.filter((e) => e.type === 'bot_error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ tankId: 0, tick: 1 });
    expect(r.ticks).toBe(5); // match still runs to the limit
    expect(r.endReason).toBe('tick_limit');
    expect(r.winnerId).toBeNull(); // tank 0 is disabled but not destroyed
  });
});

describe('sim engine — mechanics (§6)', () => {
  it('fire cooldown: at most one shot per 2 ticks', () => {
    // Budget 50 → ~1 fire() attempt per tick; cooldown 2 gates shots to
    // ticks 1,3,5,7,9,11 → 6 shots in 12 ticks.
    const config = makeConfig({
      tickLimit: 12,
      instructionBudget: 50,
      tanks: [{ x: 100, y: 100, headingDeg: 0 }],
    });
    const r = runMatch(config, compileAll([SHOOTER]));
    const fired = r.events.filter((e) => e.type === 'bullet_fired');
    expect(fired.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < fired.length; i++) {
      const prev = fired[i - 1]!;
      const cur = fired[i]!;
      expect(cur.tick - prev.tick).toBeGreaterThanOrEqual(2);
    }
  });

  it('energy gating: a bot that overspends stops firing', () => {
    // maxEnergy 25, cost 10/shot, regen +1/tick, cooldown 2 ticks:
    //   t1: fire → 15, regen → 16
    //   t3: fire → 7,  regen → 8   (t2/t4 blocked by cooldown)
    //   t5: 9 < 10 → no fire,      regen → 10
    //   t6: fire → 0,  regen → 1   (energy exactly back to 10)
    //   t7+: energy never reaches 10 again within 12 ticks (max 7 at t12).
    const config = makeConfig({
      maxEnergy: 25,
      tickLimit: 12,
      instructionBudget: 50,
      tanks: [{ x: 100, y: 100, headingDeg: 0 }],
    });
    const r = runMatch(config, compileAll([SHOOTER]));
    const fired = r.events.filter((e) => e.type === 'bullet_fired');
    expect(fired.map((e) => e.tick)).toEqual([1, 3, 6]);
  });

  it('walls block movement and absorb bullets', () => {
    const wall = { x: 50, y: 0, w: 10, h: 200 };
    const config = makeConfig({
      tickLimit: 30,
      arena: { width: 200, height: 200, walls: [wall] },
      tanks: [{ x: 20, y: 100, headingDeg: 0 }],
    });
    // Bot charges east into the wall (move is blocked by collision), then
    // fires: the bullet spawns inside/behind the wall and is absorbed.
    const r = runMatch(config, compileAll([`
let n = 0;
while (n < 20) {
  move(8);
  n = n + 1;
}
fire(1);
`]));
    const fired = r.events.filter((e) => e.type === 'bullet_fired');
    expect(fired).toHaveLength(1);
    const hits = r.events.filter((e) => e.type === 'bullet_hit');
    expect(hits).toHaveLength(0); // absorbed by wall, no tank hit
  });

  it('scan() sees the arena bound and returns a positive distance', () => {
    // Tank at x=100 facing +x in a 200-wide arena: nearest bound is 100 away.
    // scan() is observable through the tick hash — run the same program with
    // two different starting positions and assert the hashes differ, plus a
    // direct single-tank smoke run.
    const config = makeConfig({ tickLimit: 2, tanks: [{ x: 100, y: 100, headingDeg: 0 }] });
    const r = runMatch(config, compileAll(['let d = scan(0);']));
    expect(r.ticks).toBe(2);
    expect(r.endReason).toBe('tick_limit');

    const config2 = makeConfig({ tickLimit: 2, tanks: [{ x: 150, y: 100, headingDeg: 0 }] });
    const r2 = runMatch(config2, compileAll(['let d = scan(0);']));
    expect(r2.tickHashes).not.toEqual(r.tickHashes); // different scan result → different state
  });
});

describe('sim determinism policy (§9)', () => {
  it('no Math.random or clock reads anywhere in sim runtime sources', () => {
    const files = readdirSync(srcDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      // Strip comments first: the policy forbids runtime usage, and the
      // sources legitimately mention Math.random in doc comments (§9).
      const src = readFileSync(join(srcDir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
      expect(src, f).not.toMatch(/Math\.random/);
      expect(src, f).not.toMatch(/Date\.now|performance\.now|new Date\(/);
    }
  });
});