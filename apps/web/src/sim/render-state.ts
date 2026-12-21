/**
 * Snapshot → render-state mapping (pure).
 *
 * The Pixi renderer consumes only RenderState — never sim types — so the
 * sim/render seam stays testable without WebGL. Fixed-point world units are
 * converted to display units here; the renderer applies its own pixel scale.
 */
import { ANGLE_SCALE, FIXED_SCALE } from '@botarena/sim';
import type { TickSnapshot } from '@botarena/sim';

export interface RenderTank {
  id: number;
  /** display units (world units) */
  x: number;
  y: number;
  /** degrees [0, 360) */
  headingDeg: number;
  /** display units, 0..maxEnergy */
  energy: number;
  /** 0..1 fraction of maxEnergy */
  energyFraction: number;
  alive: boolean;
  /** true when fire() is on cooldown this tick */
  coolingDown: boolean;
}

export interface RenderBullet {
  id: number;
  x: number;
  y: number;
  ownerId: number;
  /** 0..1 — visual size hint */
  power: number;
}

export interface RenderState {
  tick: number;
  /** §8.4 tick hash (fnv1a32 hex) */
  hash: string;
  tanks: RenderTank[];
  bullets: RenderBullet[];
}

/** Map a sim TickSnapshot to renderer-facing state. Pure function. */
export function snapshotToRenderState(snapshot: TickSnapshot, maxEnergy: number): RenderState {
  return {
    tick: snapshot.tick,
    hash: snapshot.hash,
    tanks: snapshot.tanks.map((t) => {
      const energy = t.energy / FIXED_SCALE;
      return {
        id: t.id,
        x: t.x / FIXED_SCALE,
        y: t.y / FIXED_SCALE,
        headingDeg: t.headingMilli / ANGLE_SCALE,
        energy,
        energyFraction: maxEnergy > 0 ? Math.min(1, Math.max(0, energy / maxEnergy)) : 0,
        alive: t.alive,
        coolingDown: t.fireCooldown > 0,
      };
    }),
    bullets: snapshot.bullets.map((b) => ({
      id: b.id,
      x: b.x / FIXED_SCALE,
      y: b.y / FIXED_SCALE,
      ownerId: b.ownerId,
      power: Math.min(1, Math.max(0, b.power)),
    })),
  };
}

/** Initial render state before the first tick: tanks at spawn positions. */
export function spawnRenderState(
  spawns: { x: number; y: number; headingDeg: number }[],
  maxEnergy: number,
): RenderState {
  return {
    tick: 0,
    hash: '',
    tanks: spawns.map((s, i) => ({
      id: i,
      x: s.x,
      y: s.y,
      headingDeg: s.headingDeg,
      energy: maxEnergy,
      energyFraction: 1,
      alive: true,
      coolingDown: false,
    })),
    bullets: [],
  };
}