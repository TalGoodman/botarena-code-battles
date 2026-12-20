/**
 * Deterministic trig (ARCHITECTURE.md §8.1 — locked).
 *
 * sin/cos lookup tables at 1-millidegree resolution over [0, 360000),
 * generated ONCE at module init from Math.sin/cos rounded to int16 (Q15:
 * real = q15 / 32768). Rounding absorbs sub-ULP platform differences; the
 * tables are pure integers afterwards. This is the ONLY allowed use of float
 * trig in sim runtime paths.
 */

import { ANGLE_SCALE, FULL_CIRCLE_MILLI } from './types.js';

/** Q15 scale for trig table values: real = q15 / 32768. */
export const Q15_SCALE = 32768;

/** sin table indexed by millidegrees [0, 360000). */
export const SIN_TABLE: Int16Array = new Int16Array(FULL_CIRCLE_MILLI);
/** cos table indexed by millidegrees [0, 360000). */
export const COS_TABLE: Int16Array = new Int16Array(FULL_CIRCLE_MILLI);
for (let milli = 0; milli < FULL_CIRCLE_MILLI; milli++) {
  const rad = (milli * Math.PI) / (180 * ANGLE_SCALE);
  // Q15 int16 range is [-32768, 32767]; Math.round(±1 * 32768) can hit 32768
  // which wraps in Int16Array — clamp to the representable max.
  const s = Math.round(Math.sin(rad) * Q15_SCALE);
  const c = Math.round(Math.cos(rad) * Q15_SCALE);
  SIN_TABLE[milli] = s > 32767 ? 32767 : s;
  COS_TABLE[milli] = c > 32767 ? 32767 : c;
}

/** Normalize millidegrees to [0, 360000). */
export function normalizeMilli(milli: number): number {
  const m = milli % FULL_CIRCLE_MILLI;
  return m < 0 ? m + FULL_CIRCLE_MILLI : m;
}