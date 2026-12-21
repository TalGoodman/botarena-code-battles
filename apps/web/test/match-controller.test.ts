/**
 * MatchController tests (Wave 2 requirement 5): stepped ticking, determinism
 * (ARCHITECTURE.md §9 — identical tickHashes across runs of the same
 * config+programs), deterministic reset/replay, the capped sim-event log, and
 * per-bot VM status tracking.
 */
import { describe, expect, it, vi } from 'vitest';
import { compile } from '@botarena/lang';
import type { CompiledProgram } from '@botarena/lang';
import { DEFAULT_MAX_ENERGY, type MatchConfig } from '@botarena/sim';
import { MAX_LOGGED_EVENTS, MatchController } from '../src/sim/match-controller.js';
import { SAMPLE_BOTS } from '../src/samples.js';

function compileOrThrow(source: string): CompiledProgram {
  const result = compile(source);
  if (!result.ok || result.program === null) {
    throw new Error(`sample failed to compile: ${JSON.stringify(result.diagnostics)}`);
  }
  return result.program;
}

function makeConfig(): MatchConfig {
  return {
    seed: 42,
    arena: { width: 100, height: 100, walls: [] },
    tickLimit: 300,
    instructionBudget: 50_000,
    maxEnergy: DEFAULT_MAX_ENERGY,
    tanks: [
      { x: 10, y: 50, headingDeg: 0 },
      { x: 90, y: 50, headingDeg: 180 },
    ],
  };
}

function programs(): [CompiledProgram, CompiledProgram] {
  return [compileOrThrow(SAMPLE_BOTS[0]!.source), compileOrThrow(SAMPLE_BOTS[1]!.source)];
}

describe('MatchController stepping', () => {
  it('steps tick by tick with snapshots carrying tanks and an 8-hex hash', () => {
    const controller = new MatchController({ config: makeConfig(), programs: programs() });
    const snap = controller.step();
    expect(snap).not.toBeNull();
    expect(snap!.tick).toBe(1);
    expect(snap!.tanks).toHaveLength(2);
    expect(snap!.hash).toMatch(/^[0-9a-f]{8}$/);
    expect(controller.finished).toBe(false);
  });

  it('fires onSnapshot once per stepped tick and onFinished exactly once', () => {
    const onSnapshot = vi.fn();
    const onFinished = vi.fn();
    const controller = new MatchController({ config: makeConfig(), programs: programs(), onSnapshot, onFinished });
    const result = controller.runToCompletion();
    expect(onSnapshot).toHaveBeenCalledTimes(result.ticks);
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(controller.finished).toBe(true);
    expect(result.tickHashes).toHaveLength(result.ticks);
    expect(['last_stand', 'tick_limit', 'all_destroyed']).toContain(result.endReason);
  });

  it('step() returns null and stops once the match is finished', () => {
    const controller = new MatchController({ config: makeConfig(), programs: programs() });
    controller.runToCompletion();
    expect(controller.step()).toBeNull();
    expect(controller.stepMany(5)).toBe(0);
  });
});

describe('determinism (§9)', () => {
  it('two runs of the same config+programs produce identical tick hashes', () => {
    const config = makeConfig();
    const progs = programs();
    const a = new MatchController({ config, programs: progs }).runToCompletion();
    const b = new MatchController({ config, programs: progs }).runToCompletion();
    expect(a.tickHashes).toEqual(b.tickHashes);
    expect(a.ticks).toBe(b.ticks);
    expect(a.winnerId).toBe(b.winnerId);
    expect(a.endReason).toBe(b.endReason);
  });

  it('reset() replays the match with identical hashes and a cleared event log', () => {
    const controller = new MatchController({ config: makeConfig(), programs: programs() });
    const first = controller.runToCompletion();
    controller.reset();
    expect(controller.snapshot).toBeNull();
    expect(controller.events()).toHaveLength(0);
    const second = controller.runToCompletion();
    expect(second.tickHashes).toEqual(first.tickHashes);
  });
});

describe('sim-event log (requirement 3 feed)', () => {
  it('records events tagged with their tick and respects the cap', () => {
    // The canonical samples barely interact (a few events at most), so they
    // cannot exercise the cap. Two inline shooters in a non-aligned arena
    // produce 620 raw sim events, which overflows MAX_LOGGED_EVENTS (400) and
    // forces the log to truncate to exactly the cap. Fast (~140ms) and
    // deterministic (fixed seed), unlike the sample-bot configuration.
    const shooter = compileOrThrow('while (true) { fire(1); }');
    const controller = new MatchController({
      config: {
        seed: 42,
        arena: { width: 200, height: 200, walls: [] },
        tickLimit: 3000,
        instructionBudget: 1000,
        maxEnergy: DEFAULT_MAX_ENERGY,
        tanks: [
          { x: 30, y: 40, headingDeg: 25 },
          { x: 170, y: 160, headingDeg: 205 },
        ],
      },
      programs: [shooter, shooter],
    });
    controller.runToCompletion();
    const events = controller.events();
    // Raw count (620) exceeded the cap, so the retained log is exactly full.
    expect(events.length).toBe(MAX_LOGGED_EVENTS);
    const validTypes = new Set(['bullet_fired', 'bullet_hit', 'tank_destroyed', 'bot_error', 'budget_exhausted']);
    for (const logged of events) {
      expect(logged.tick).toBeGreaterThanOrEqual(1);
      expect(validTypes.has(logged.event.type)).toBe(true);
    }
  });

  it('tracks per-bot VM status from sim events', () => {
    const controller = new MatchController({ config: makeConfig(), programs: programs() });
    const initial = controller.botStatuses();
    expect(initial).toHaveLength(2);
    expect(initial.every((s) => s.vmStatus === 'running' && s.alive)).toBe(true);
    controller.runToCompletion();
    const statuses = controller.botStatuses();
    expect(statuses).toHaveLength(2);
    for (const s of statuses) {
      expect(['running', 'budget_exhausted', 'error']).toContain(s.vmStatus);
      expect(s.energy).toBeGreaterThanOrEqual(0);
    }
  });
});