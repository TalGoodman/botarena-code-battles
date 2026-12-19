import { describe, expect, it } from 'vitest';
import {
  BUILTIN_IDS,
  DEFAULT_INSTRUCTION_BUDGET,
  MAX_CALL_DEPTH,
  MAX_STACK_SLOTS,
  createVM,
} from '../src/index.js';

describe('vm scaffold (contract smoke)', () => {
  it('locks the VM limits and builtin ids', () => {
    expect(DEFAULT_INSTRUCTION_BUDGET).toBe(100_000);
    expect(MAX_CALL_DEPTH).toBe(256);
    expect(MAX_STACK_SLOTS).toBe(4096);
    expect(BUILTIN_IDS).toEqual(['scan', 'move', 'turn', 'fire', 'energy']);
  });

  it('exposes the locked createVM entry point (stub until Wave 1)', () => {
    expect(typeof createVM).toBe('function');
  });
});