/**
 * Deterministic hashing + RNG primitives (locked, ARCHITECTURE.md §8.1).
 * Test vectors: "" → 811c9dc5, "a" → e40c292c, "foobar" → bf9cf968.
 *
 * Zero `Math.random` anywhere in runtime paths (§9).
 */

/** FNV-1a 32-bit → 8-char lowercase hex. */
export function fnv1a32(bytes: Uint8Array): string {
  let h = 0x811c9dc5 >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i]!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function fnv1a32str(s: string): string {
  return fnv1a32(new TextEncoder().encode(s));
}

export interface Rng {
  /** xorshift32 — locked algorithm (ARCHITECTURE.md §8.1) */
  nextU32(): number;
  /** [0, 1) */
  next(): number;
}

export function createRng(seed: number): Rng {
  let state = (seed >>> 0) || 0x6c078965;
  const nextU32 = (): number => {
    state = (state ^ (state << 13)) >>> 0;
    state = (state ^ (state >>> 17)) >>> 0;
    state = (state ^ (state << 5)) >>> 0;
    return state;
  };
  return { nextU32, next: () => nextU32() / 0x100000000 };
}