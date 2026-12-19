/**
 * Simulation types + locked constants — ARCHITECTURE.md §8. LOCKED contract.
 * runMatch lives in ./index.ts (same signature as the contract block below).
 */

export const FIXED_SCALE = 4096;
export const ANGLE_SCALE = 1000;
export const FULL_CIRCLE_MILLI = 360_000;
export const DEFAULT_TICK_LIMIT = 3000;
export const DEFAULT_MAX_ENERGY = 100;
export const ENERGY_REGEN_PER_TICK = 1 * FIXED_SCALE; // fixed-point: +1 energy/tick
export const TANK_RADIUS = 8; // world units
export const BULLET_RADIUS = 2;
export const SCAN_RANGE = 1024; // world units
export const MAX_MOVE_SPEED = 8;
export const FIRE_COOLDOWN_TICKS = 2;
export const BULLET_TTL_TICKS = 128;
export const FIRE_COST_SCALE = 10; // fire(power) costs 10*power energy
export const SPAWN_GRACE_TICKS = 2; // bullet ignores owner for this many ticks

export interface WallRect {
  /** fixed-point world units */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ArenaConfig {
  /** world units (integers) */
  width: number;
  height: number;
  /** walls in config order — iteration order is part of the determinism contract */
  walls: WallRect[];
}

export interface TankSpawn {
  x: number;
  y: number;
  headingDeg: number;
}

export interface MatchConfig {
  seed: number;
  arena: ArenaConfig;
  tickLimit: number;
  instructionBudget: number;
  maxEnergy: number;
  tanks: TankSpawn[];
}

export interface TankState {
  /** 0..N-1, index into the compiled-programs array */
  id: number;
  x: number;
  y: number;
  /** millidegrees, [0, 360000) */
  headingMilli: number;
  energy: number;
  alive: boolean;
  fireCooldown: number;
  /** fnv1a32 hex of the bot source (replay identity) */
  botHash: string;
}

export interface BulletState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  power: number;
  ownerId: number;
  ttl: number;
}

export type SimEvent =
  | { type: 'bullet_fired'; ownerId: number; tick: number }
  | { type: 'bullet_hit'; bulletId: number; tankId: number; damage: number; tick: number }
  | { type: 'tank_destroyed'; tankId: number; tick: number }
  | { type: 'bot_error'; tankId: number; code: string; tick: number }
  | { type: 'budget_exhausted'; tankId: number; tick: number };

export interface TickSnapshot {
  tick: number;
  tanks: TankState[];
  bullets: BulletState[];
  events: SimEvent[];
  /** fnv1a32 hex — replay verification (canonical encoding: ARCHITECTURE.md §8.4) */
  hash: string;
}

export type MatchEndReason = 'last_stand' | 'tick_limit' | 'all_destroyed';

export interface MatchResult {
  /** null = draw */
  winnerId: number | null;
  endReason: MatchEndReason;
  ticks: number;
  /** fnv1a32 hex per tick — two runs of the same inputs MUST be identical */
  tickHashes: string[];
  events: SimEvent[];
}