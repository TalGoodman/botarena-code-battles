import { describe, expect, it } from 'vitest';
import { BYTECODE_MAGIC, BYTECODE_VERSION, Opcode, compile } from '../src/index.js';

describe('lang scaffold (contract smoke)', () => {
  it('locks the bytecode contract constants', () => {
    expect(BYTECODE_MAGIC).toBe('BOTSC');
    expect(BYTECODE_VERSION).toBe(1);
    expect(Opcode.PUSH_CONST).toBe(0x01);
    expect(Opcode.ADD).toBe(0x10);
    expect(Opcode.DIV).toBe(0x13);
    expect(Opcode.CALL_BUILTIN).toBe(0x51);
    expect(Opcode.HALT).toBe(0x54);
  });

  it('exposes the locked compile entry point (stub until Wave 1)', () => {
    expect(typeof compile).toBe('function');
  });
});