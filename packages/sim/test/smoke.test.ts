import { describe, expect, it } from 'vitest';
import { createRng, fnv1a32, fnv1a32str } from '../src/index.js';

describe('sim scaffold (determinism primitives)', () => {
  it('fnv1a32 matches the locked test vectors', () => {
    expect(fnv1a32str('')).toBe('811c9dc5');
    expect(fnv1a32str('a')).toBe('e40c292c');
    expect(fnv1a32str('foobar')).toBe('bf9cf968');
  });

  it('createRng is deterministic per seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 8 }, () => a.nextU32());
    const seqB = Array.from({ length: 8 }, () => b.nextU32());
    expect(seqA).toEqual(seqB);
    expect(seqA.every((v) => v >= 0 && v <= 0xffffffff)).toBe(true);
    const c = createRng(43);
    expect(Array.from({ length: 8 }, () => c.nextU32())).not.toEqual(seqA);
  });

  it('createRng.next() stays in [0, 1)', () => {
    const r = createRng(7);
    for (let i = 0; i < 100; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});