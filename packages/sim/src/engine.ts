/**
 * Deterministic arena simulation — ARCHITECTURE.md §8 (locked contract).
 *
 * Wave 1 collision decisions (documented per §8.5):
 * - Tank movement uses axis-separated clamping: proposed X is resolved against
 *   arena bounds + wall AABBs first, then proposed Y against the same geometry.
 *   A blocked axis keeps its previous coordinate ("stop at wall/bound contact").
 * - Bullets are point-circles of BULLET_RADIUS tested against wall AABBs, arena
 *   bounds, and tank circles (circle-vs-circle). On hit the bullet is removed
 *   (v0: no ricochet — full power damage on contact). Tunneling at max bullet
 *   speed is ACCEPTED for v0 (§8.5 documented limitation).
 * - scan() is an analytic raycast (ray-vs-AABB, ray-vs-circle, ray-vs-bounds),
 *   nearest positive distance wins; exact ties resolve to the smallest wall
 *   index / lowest tank id (§8.5 locked rule).
 *
 * Fixed-point discipline (§8.1): positions/velocities/energy are integers at
 * FIXED_SCALE = 4096; angles are millidegrees; trig via Q15 lookup tables.
 * f64 appears only at the VMHost boundary (builtin args/returns).
 *
 * Determinism (§9): zero Math.random, zero clock reads; explicit iteration
 * order everywhere (tanks ascending id, bullets ascending id, walls in config
 * order). Two runs of the same (MatchConfig, programs) produce byte-identical
 * tickHashes (§8.4).
 */

import type { CompiledProgram } from '@botarena/lang';
import { createVM, type VMHost, type VMInstance } from '@botarena/vm';
import { COS_TABLE, SIN_TABLE, normalizeMilli } from './trig.js';
import { createRng, fnv1a32str } from './prng.js';
import {
  ANGLE_SCALE,
  BULLET_RADIUS,
  BULLET_TTL_TICKS,
  ENERGY_REGEN_PER_TICK,
  FIRE_COOLDOWN_TICKS,
  FIRE_COST_SCALE,
  FIXED_SCALE,
  MAX_MOVE_SPEED,
  SCAN_RANGE,
  SPAWN_GRACE_TICKS,
  TANK_RADIUS,
  type BulletState,
  type MatchConfig,
  type MatchEndReason,
  type MatchResult,
  type SimEvent,
  type TankState,
  type TickSnapshot,
  type WallRect,
} from './types.js';

const Q15 = 32768;

/** value * q15 / 32768, round-half-up, pure integer (§8.1; |value| ≤ 2^30). */
function mulQ15(value: number, q15: number): number {
  return (value * q15 + (Q15 >> 1)) >> 15;
}

/** True if a circle (fixed-point center + radius) is blocked by bounds or walls. */
function circleBlocked(
  cx: number,
  cy: number,
  radiusFixed: number,
  walls: WallRect[],
  arena: MatchConfig['arena'],
): boolean {
  if (
    cx - radiusFixed < 0 ||
    cy - radiusFixed < 0 ||
    cx + radiusFixed > arena.width * FIXED_SCALE ||
    cy + radiusFixed > arena.height * FIXED_SCALE
  ) {
    return true;
  }
  for (const w of walls) {
    const nx = Math.min(Math.max(cx, w.x * FIXED_SCALE), (w.x + w.w) * FIXED_SCALE);
    const ny = Math.min(Math.max(cy, w.y * FIXED_SCALE), (w.y + w.h) * FIXED_SCALE);
    const dx = cx - nx;
    const dy = cy - ny;
    if (dx * dx + dy * dy < radiusFixed * radiusFixed) return true;
  }
  return false;
}

/** Circle-vs-circle overlap (fixed-point; strict `<` per §8.5 geometry). */
function circlesOverlap(
  ax: number,
  ay: number,
  ar: number,
  bx: number,
  by: number,
  br: number,
): boolean {
  const dx = ax - bx;
  const dy = ay - by;
  const rr = ar + br;
  return dx * dx + dy * dy < rr * rr;
}

/** Ray vs axis-aligned box (slab method); nearest positive t or null. */
function rayAabb(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  w: WallRect,
): number | null {
  let tmin = 0;
  let tmax = Number.POSITIVE_INFINITY;
  if (dx !== 0) {
    let t1 = (w.x - ox) / dx;
    let t2 = (w.x + w.w - ox) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
  } else if (ox < w.x || ox > w.x + w.w) {
    return null;
  }
  if (dy !== 0) {
    let t1 = (w.y - oy) / dy;
    let t2 = (w.y + w.h - oy) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
  } else if (oy < w.y || oy > w.y + w.h) {
    return null;
  }
  if (tmin > tmax) return null;
  return tmin >= 0 ? tmin : tmax >= 0 ? 0 : null;
}

/** Ray vs circle; nearest positive t or null (0 if origin inside). */
function rayCircle(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  r: number,
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  if (c < 0) return 0;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t1 = (-b - sq) / (2 * a);
  if (t1 >= 0) return t1;
  const t2 = (-b + sq) / (2 * a);
  return t2 >= 0 ? 0 : null;
}

/**
 * Deterministic match driver (§8) as a generator over the locked tick pipeline.
 *
 * Each `yield` is the post-tick {@link TickSnapshot} (§8.2 shape, plus the §8.4
 * tick hash); the generator's return value is the final {@link MatchResult}.
 * `runMatch` and `runMatchStepped` are both thin drivers over this single code
 * path, so batch execution and animated playback can never diverge — the tick
 * pipeline below is byte-for-byte the Wave 1 implementation.
 *
 * `programs[i]` is the compiled bot for `config.tanks[i]`. The seeded RNG is
 * threaded through but unused in v0 (no stochastic mechanics yet); it exists so
 * Wave 2 additions stay replay-safe by construction.
 *
 * Event conventions (Wave 1 decisions, documented):
 * - `budget_exhausted` is emitted **once per tank, on the tick the budget is
 *   first exhausted** (§7.3 observability note; tracked by the per-tank
 *   `budgetNotified` flag). A looping bot that keeps exhausting its budget on
 *   later ticks is NOT re-emitted.
 * - `bot_error` is emitted on the tick the bot throws; the bot is disabled
 *   for the rest of the match (§8.3 "dead/erroring tanks are skipped").
 * - Bullet-vs-wall/bound absorption emits no event in v0 (SimEvent has no
 *   such variant); only bullet→tank hits record `bullet_hit`.
 * - Spawn grace: a bullet ignores its owner during the first 2 ticks of its
 *   existence (firing tick + next tick), i.e. `tick - spawnTick < 2`.
 */
function* matchGenerator(
  config: MatchConfig,
  programs: CompiledProgram[],
): Generator<TickSnapshot, MatchResult, void> {
  if (config.tanks.length !== programs.length) {
    throw new Error(
      `runMatch: config has ${config.tanks.length} tanks but ${programs.length} programs`,
    );
  }
  const rng = createRng(config.seed);
  void rng; // v0: no RNG draws; kept for replay-safe Wave 2 extension

  const maxEnergyFixed = config.maxEnergy * FIXED_SCALE;
  const tanks: TankState[] = config.tanks.map((spawn, i) => ({
    id: i,
    x: Math.round(spawn.x * FIXED_SCALE),
    y: Math.round(spawn.y * FIXED_SCALE),
    headingMilli: normalizeMilli(Math.round(spawn.headingDeg * ANGLE_SCALE)),
    energy: maxEnergyFixed,
    alive: true,
    fireCooldown: 0,
    botHash: fnv1a32str(JSON.stringify(programs[i]!)),
  }));

  let bullets: BulletState[] = [];
  let nextBulletId = 1;
  const bulletSpawnTick = new Map<number, number>();

  const tickHashes: string[] = [];
  const allEvents: SimEvent[] = [];

  // Live tick context shared with host closures (bots mutate state immediately,
  // §8.3 step 1: a later tank's scan sees earlier tanks' post-move positions).
  const sim = { tick: 0, events: [] as SimEvent[] };

  const vms: (VMInstance | null)[] = tanks.map((_, i) => createVM(programs[i]!, hostFor(i)));
  // budget_exhausted is emitted once per tank (first time it happens), per §7.3
  // observability note; a looping bot would otherwise spam the event every tick.
  const budgetNotified: boolean[] = tanks.map(() => false);

  // ------------------------------------------------------------------
  // Host implementation — §6 built-ins, per-tank closures.
  // ------------------------------------------------------------------
  function hostFor(tankIndex: number): VMHost {
    const tank = tanks[tankIndex]!;
    return {
      scan(angle: number): number {
        const heading = normalizeMilli(
          tank.headingMilli + normalizeMilli(Math.round(angle * ANGLE_SCALE)),
        );
        return scanDistance(tank, heading);
      },
      move(speed: number): void {
        if (!tank.alive) return;
        const clamped = Math.min(Math.max(speed, 0), MAX_MOVE_SPEED);
        const speedFixed = Math.round(clamped * FIXED_SCALE);
        if (speedFixed === 0) return;
        const milli = tank.headingMilli;
        const dx = mulQ15(speedFixed, COS_TABLE[milli]!);
        const dy = mulQ15(speedFixed, SIN_TABLE[milli]!);
        const r = TANK_RADIUS * FIXED_SCALE;
        // Axis-separated clamping (§8.5 Wave 1 decision): X first, then Y.
        if (!circleBlocked(tank.x + dx, tank.y, r, config.arena.walls, config.arena)) {
          tank.x += dx;
        }
        if (!circleBlocked(tank.x, tank.y + dy, r, config.arena.walls, config.arena)) {
          tank.y += dy;
        }
      },
      turn(deg: number): void {
        if (!tank.alive) return;
        tank.headingMilli = normalizeMilli(
          tank.headingMilli + normalizeMilli(Math.round(deg * ANGLE_SCALE)),
        );
      },
      fire(power: number): void {
        if (!tank.alive) return;
        const p = Math.min(Math.max(power, 0), 1);
        const powerFixed = Math.round(p * FIXED_SCALE);
        const costFixed = FIRE_COST_SCALE * powerFixed; // 10 * power (§6)
        if (tank.energy < costFixed || tank.fireCooldown > 0) return; // silent no-op (§6)
        tank.energy -= costFixed;
        tank.fireCooldown = FIRE_COOLDOWN_TICKS;
        const speedFixed = Math.round((6 + 6 * p) * FIXED_SCALE); // 6 + 6*power (§6)
        const milli = tank.headingMilli;
        const id = nextBulletId++;
        bullets.push({
          id,
          x: tank.x,
          y: tank.y,
          vx: mulQ15(speedFixed, COS_TABLE[milli]!),
          vy: mulQ15(speedFixed, SIN_TABLE[milli]!),
          power: powerFixed,
          ownerId: tank.id,
          ttl: BULLET_TTL_TICKS,
        });
        bulletSpawnTick.set(id, sim.tick);
        sim.events.push({ type: 'bullet_fired', ownerId: tank.id, tick: sim.tick });
      },
      energy(): number {
        return tank.energy / FIXED_SCALE; // f64 at the boundary (§8.1)
      },
    };
  }

  /** Analytic raycast in world units (f64 boundary values, §6/§8.5). */
  function scanDistance(tank: TankState, headingMilli: number): number {
    const dxQ = COS_TABLE[headingMilli]! / Q15;
    const dyQ = SIN_TABLE[headingMilli]! / Q15;
    const ox = tank.x / FIXED_SCALE;
    const oy = tank.y / FIXED_SCALE;
    let best = -1;
    let bestKey = Number.POSITIVE_INFINITY; // tie-break key (§8.5)

    // Arena bounds (keys before walls/tanks; single bound hit per axis).
    const W = config.arena.width;
    const H = config.arena.height;
    const bounds: number[] = [];
    if (dxQ > 0) bounds.push((W - ox) / dxQ);
    if (dxQ < 0) bounds.push((0 - ox) / dxQ);
    if (dyQ > 0) bounds.push((H - oy) / dyQ);
    if (dyQ < 0) bounds.push((0 - oy) / dyQ);
    for (const t of bounds) {
      if (t < 0 || t > SCAN_RANGE) continue;
      const hx = ox + dxQ * t;
      const hy = oy + dyQ * t;
      if (hx < 0 || hx > W || hy < 0 || hy > H) continue; // hit point off-bound
      if (t < best || (t === best && 0 < bestKey)) {
        best = t;
        bestKey = 0;
      }
    }

    // Wall AABBs, config order (tie-break: smallest wall index).
    for (let wi = 0; wi < config.arena.walls.length; wi++) {
      const t = rayAabb(ox, oy, dxQ, dyQ, config.arena.walls[wi]!);
      if (t === null || t > SCAN_RANGE) continue;
      if (t < best || (t === best && wi < bestKey)) {
        best = t;
        bestKey = wi;
      }
    }

    // Enemy tank circles, ascending id (tie-break: lowest tank id).
    for (const t of tanks) {
      if (t.id === tank.id || !t.alive) continue;
      const d = rayCircle(
        ox,
        oy,
        dxQ,
        dyQ,
        t.x / FIXED_SCALE,
        t.y / FIXED_SCALE,
        TANK_RADIUS,
      );
      if (d === null || d > SCAN_RANGE) continue;
      if (d < best || (d === best && t.id + config.arena.walls.length < bestKey)) {
        best = d;
        bestKey = t.id + config.arena.walls.length;
      }
    }

    return best;
  }

  // ------------------------------------------------------------------
  // Tick pipeline (§8.3, locked order).
  // ------------------------------------------------------------------
  let endReason: MatchEndReason | null = null;
  let winnerId: number | null = null;

  for (let tick = 1; tick <= config.tickLimit && endReason === null; tick++) {
    sim.tick = tick;
    sim.events = [];
    const ctx = sim;

    // -- Phase 1: bots, ascending tank id. Host calls mutate state immediately.
    for (let i = 0; i < tanks.length; i++) {
      const tank = tanks[i]!;
      const vm = vms[i];
      if (!tank.alive || vm == null) continue;
      const result = vm.run(config.instructionBudget);
      if (result.status === 'error') {
        ctx.events.push({
          type: 'bot_error',
          tankId: tank.id,
          code: result.error?.code ?? 'INTERNAL',
          tick,
        });
        vms[i] = null; // disabled for the rest of the match (§8.3)
      } else if (result.status === 'budget_exhausted' && !budgetNotified[i]) {
        budgetNotified[i] = true;
        ctx.events.push({ type: 'budget_exhausted', tankId: tank.id, tick });
      }
      // 'halted' / 'budget_exhausted' are normal; VM persists across ticks.
    }

    // -- Phase 2: bullets, ascending id: ttl, advance, collide at NEW position.
    const survivors: BulletState[] = [];
    const pendingDamage: { tankId: number; damage: number }[] = [];
    for (const b of bullets) {
      b.ttl -= 1;
      if (b.ttl <= 0) {
        bulletSpawnTick.delete(b.id); // expired
        continue;
      }
      const nx = b.x + b.vx;
      const ny = b.y + b.vy;
      if (
        circleBlocked(nx, ny, BULLET_RADIUS * FIXED_SCALE, config.arena.walls, config.arena)
      ) {
        bulletSpawnTick.delete(b.id); // absorbed by wall/bound (no event in v0)
        continue;
      }
      const spawnTick = bulletSpawnTick.get(b.id) ?? tick;
      const ownerGrace = tick - spawnTick < SPAWN_GRACE_TICKS;
      let hit: TankState | null = null;
      for (const t of tanks) {
        if (!t.alive) continue;
        if (t.id === b.ownerId && ownerGrace) continue;
        if (
          circlesOverlap(
            nx,
            ny,
            BULLET_RADIUS * FIXED_SCALE,
            t.x,
            t.y,
            TANK_RADIUS * FIXED_SCALE,
          )
        ) {
          hit = t;
          break; // ascending tank id: first hit wins
        }
      }
      if (hit) {
        // §6: damage = 10 + 20*power world units → fixed-point integer.
        const damageFixed = FIRE_COST_SCALE * FIXED_SCALE + 20 * b.power;
        ctx.events.push({
          type: 'bullet_hit',
          bulletId: b.id,
          tankId: hit.id,
          damage: damageFixed / FIXED_SCALE,
          tick,
        });
        pendingDamage.push({ tankId: hit.id, damage: damageFixed });
        bulletSpawnTick.delete(b.id); // consumed
        continue;
      }
      b.x = nx;
      b.y = ny;
      survivors.push(b);
    }
    bullets = survivors;

    // -- Phase 3: damage, simultaneous (apply in ascending tank id for
    //    deterministic event order; outcome is order-independent, §8.3).
    pendingDamage.sort((a, b) => a.tankId - b.tankId);
    for (const d of pendingDamage) {
      const t = tanks[d.tankId]!;
      if (!t.alive) continue;
      t.energy -= d.damage;
      if (t.energy <= 0) {
        t.energy = 0;
        t.alive = false;
        ctx.events.push({ type: 'tank_destroyed', tankId: t.id, tick });
      }
    }

    // -- Phase 4: regen + cooldown, alive tanks only.
    for (const t of tanks) {
      if (!t.alive) continue;
      t.energy = Math.min(maxEnergyFixed, t.energy + ENERGY_REGEN_PER_TICK);
      if (t.fireCooldown > 0) t.fireCooldown -= 1;
    }

    // -- Phase 5: tick hash (§8.4 locked canonical encoding; events excluded).
    const canonical = JSON.stringify({
      tick,
      tanks: tanks.map((t) => [
        t.id,
        t.x,
        t.y,
        t.headingMilli,
        t.energy,
        t.alive ? 1 : 0,
        t.fireCooldown,
      ]),
      bullets: bullets.map((b) => [b.id, b.x, b.y, b.vx, b.vy, b.power, b.ownerId, b.ttl]),
    });
    tickHashes.push(fnv1a32str(canonical));
    allEvents.push(...ctx.events);

    // -- Phase 6: end check — only after a destruction occurred this tick.
    // A match that starts with ≤1 tank is not "already over": last_stand /
    // all_destroyed describe survivors *dropping* to 1 or 0 (§8). Lone-tank
    // matches therefore run to the tick limit unless the tank is destroyed.
    if (ctx.events.some((e) => e.type === 'tank_destroyed')) {
      const aliveCount = tanks.filter((t) => t.alive).length;
      if (aliveCount === 0) {
        endReason = 'all_destroyed';
        winnerId = null;
      } else if (aliveCount === 1) {
        endReason = 'last_stand';
        winnerId = tanks.find((t) => t.alive)?.id ?? null;
      }
    } else if (tick === config.tickLimit) {
      endReason = 'tick_limit';
      winnerId = null;
    }

    // Post-tick snapshot for animated playback (Wave 2 addition — §8.2 shape
    // plus the §8.4 tick hash). Shallow copies keep the snapshot immutable for
    // the caller; the engine keeps mutating the live state on later ticks.
    yield {
      tick,
      tanks: tanks.map((t) => ({ ...t })),
      bullets: bullets.map((b) => ({ ...b })),
      events: [...ctx.events],
      hash: tickHashes[tickHashes.length - 1]!,
    };
  }

  return {
    winnerId,
    endReason: endReason ?? 'tick_limit',
    ticks: tickHashes.length,
    tickHashes,
    events: allEvents,
  };
}

/**
 * Incremental driver over {@link matchGenerator} (Wave 2 addition).
 *
 * Drives the locked tick pipeline one tick at a time so the web client can
 * render real snapshots while the match runs. Semantics:
 * - `step()` advances exactly one tick and returns the post-tick snapshot, or
 *   `null` once the match is finished (the final tick's snapshot comes from
 *   the last successful `step()` call).
 * - `finished` is true once the generator has been exhausted (a subsequent
 *   `step()` returns `null`).
 * - `result()` returns the final {@link MatchResult}; calling it before the
 *   match is over drains the remaining ticks (same result as `runMatch`).
 */
export interface MatchStepper {
  /** Advance exactly one tick; returns the post-tick snapshot, or null if finished. */
  step(): TickSnapshot | null;
  /** True once the match has ended (last_stand / all_destroyed / tick limit). */
  readonly finished: boolean;
  /** Final result — only meaningful once `finished` is true (earlier calls drain). */
  result(): MatchResult;
}

export function runMatchStepped(
  config: MatchConfig,
  programs: CompiledProgram[],
): MatchStepper {
  const gen = matchGenerator(config, programs);
  let finished = false;
  let finalResult: MatchResult | null = null;

  const drain = (): MatchResult => {
    if (!finished) {
      let r = gen.next();
      while (!r.done) r = gen.next();
      finalResult = r.value;
      finished = true;
    }
    return finalResult!;
  };

  return {
    step(): TickSnapshot | null {
      if (finished) return null;
      const r = gen.next();
      if (r.done) {
        finished = true;
        finalResult = r.value;
        return null;
      }
      return r.value;
    },
    get finished(): boolean {
      return finished;
    },
    result(): MatchResult {
      return drain();
    },
  };
}

/**
 * Run a full match deterministically (§8) — drives {@link runMatchStepped} to
 * completion; identical behavior to the Wave 1 implementation.
 */
export function runMatch(config: MatchConfig, programs: CompiledProgram[]): MatchResult {
  return runMatchStepped(config, programs).result();
}