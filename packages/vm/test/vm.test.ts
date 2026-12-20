/**
 * VM unit tests — ARCHITECTURE.md §10: hand-written/compiled bytecode
 * fixtures covering budget exhaustion & resume, div/mod-by-zero, call-depth
 * limit, stack overflow, halt semantics, builtin wiring, reset & snapshot.
 */
import { describe, expect, it } from 'vitest';
import { compile, type CompiledProgram } from '@botarena/lang';
import { createVM, type VMHost } from '../src/index.js';

interface HostCall {
  name: string;
  args: number[];
}

function makeHost(): { host: VMHost; calls: HostCall[] } {
  const calls: HostCall[] = [];
  const host: VMHost = {
    scan: (angle) => {
      calls.push({ name: 'scan', args: [angle] });
      return 42;
    },
    move: (speed) => {
      calls.push({ name: 'move', args: [speed] });
    },
    turn: (deg) => {
      calls.push({ name: 'turn', args: [deg] });
    },
    fire: (power) => {
      calls.push({ name: 'fire', args: [power] });
    },
    energy: () => {
      calls.push({ name: 'energy', args: [] });
      return 100;
    },
  };
  return { host, calls };
}

function compileOrThrow(source: string): CompiledProgram {
  const result = compile(source);
  if (!result.ok || !result.program) {
    throw new Error(
      `test fixture failed to compile: ${result.diagnostics
        .map((d) => `${d.code} line ${d.line}: ${d.message}`)
        .join('; ')}`,
    );
  }
  return result.program;
}

describe('VM: halt semantics', () => {
  it('halts on end of top-level code; later runs are no-ops', () => {
    const program = compileOrThrow('move(1);');
    const { host, calls } = makeHost();
    const vm = createVM(program, host);

    const first = vm.run();
    expect(first.status).toBe('halted');
    expect(first.error).toBeNull();
    expect(first.instructionsExecuted).toBeGreaterThan(0);
    expect(calls).toEqual([{ name: 'move', args: [1] }]);

    const second = vm.run();
    expect(second).toEqual({ status: 'halted', instructionsExecuted: 0, error: null });
    expect(calls).toHaveLength(1); // host not re-invoked after halt
  });

  it('top-level return halts', () => {
    const program = compileOrThrow('return; move(1);');
    const { host, calls } = makeHost();
    const vm = createVM(program, host);
    const result = vm.run();
    expect(result.status).toBe('halted');
    expect(calls).toHaveLength(0);
  });
});

describe('VM: instruction budget', () => {
  it('budget_exhausted is a normal termination and resumes on the next run', () => {
    const program = compileOrThrow('while (true) { turn(1); }');
    const { host, calls } = makeHost();
    const vm = createVM(program, host);

    // Each loop iteration is 6 instructions: PUSH_TRUE, JUMP_IF_FALSE,
    // PUSH_CONST, CALL_BUILTIN, POP, JUMP — so a budget of 10 lands
    // mid-iteration, after the 2nd turn call.
    const first = vm.run(10);
    expect(first.status).toBe('budget_exhausted');
    expect(first.instructionsExecuted).toBe(10);
    expect(first.error).toBeNull();
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.name === 'turn' && c.args[0] === 1)).toBe(true);

    // Resume: state persists across run() calls (pc continues at 4, mid-iteration;
    // the next 10 instructions finish iteration 2 and add the 3rd turn call).
    const second = vm.run(10);
    expect(second.status).toBe('budget_exhausted');
    expect(second.instructionsExecuted).toBe(10);
    expect(calls).toHaveLength(3);
  });

  it('default budget is 100_000 instructions', () => {
    const program = compileOrThrow('while (true) { }');
    const { host } = makeHost();
    const vm = createVM(program, host);
    const result = vm.run();
    expect(result.status).toBe('budget_exhausted');
    expect(result.instructionsExecuted).toBe(100_000);
  });

  it('snapshot reports resumable state', () => {
    const program = compileOrThrow(
      'fn spin() { while (true) { turn(1); } }\nspin();',
    );
    const { host } = makeHost();
    const vm = createVM(program, host);
    vm.run(5);
    const snap = vm.snapshot();
    expect(snap.functionId).toBe(1); // inside spin()
    expect(snap.callStackDepth).toBe(2); // top level + spin
    expect(snap.instructionsExecuted).toBe(5);
    expect(snap.pc).toBeGreaterThan(0);
  });
});

describe('VM: arithmetic and division/mod by zero', () => {
  it('computes arithmetic exactly (f64)', () => {
    const program = compileOrThrow(
      [
        'let a = 7;',
        'let b = 3;',
        'move(a + b);',
        'move(a - b);',
        'move(a * b);',
        'move(a / b);',
        'move(a % b);',
        'move(-a);',
      ].join('\n'),
    );
    const { host, calls } = makeHost();
    createVM(program, host).run();
    expect(calls.map((c) => c.args[0])).toEqual([10, 4, 21, 7 / 3, 1, -7]);
  });

  it('div by zero is a fatal VM error', () => {
    const program = compileOrThrow('let z = 0;\nmove(1 / z);');
    const vm = createVM(program, makeHost().host);
    const result = vm.run();
    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('DIV_BY_ZERO');
    expect(result.error?.pc).toBeGreaterThanOrEqual(0);
    // Error is sticky: the bot stays disabled.
    const again = vm.run();
    expect(again.status).toBe('error');
    expect(again.instructionsExecuted).toBe(0);
    expect(again.error?.code).toBe('DIV_BY_ZERO');
  });

  it('mod by zero is a fatal VM error', () => {
    const program = compileOrThrow('let z = 0;\nmove(5 % z);');
    const result = createVM(program, makeHost().host).run();
    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('MOD_BY_ZERO');
  });
});

describe('VM: call depth limit', () => {
  it('unbounded recursion exceeds MAX_CALL_DEPTH', () => {
    const program = compileOrThrow('fn boom(n) {\n  return boom(n + 1);\n}\nboom(0);');
    const vm = createVM(program, makeHost().host);
    const result = vm.run();
    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('CALL_DEPTH_EXCEEDED');
  });

  it('custom maxCallDepth is honored', () => {
    const program = compileOrThrow('fn boom(n) {\n  return boom(n + 1);\n}\nboom(0);');
    const vm = createVM(program, makeHost().host, { maxCallDepth: 4 });
    const result = vm.run();
    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('CALL_DEPTH_EXCEEDED');
    expect(vm.snapshot().callStackDepth).toBeLessThanOrEqual(4);
  });
});

describe('VM: stack overflow', () => {
  it('operand stack beyond maxStackSlots is a fatal error', () => {
    // five(1,2,3,4,5) pushes 5 constants before CALL; cap at 4 slots.
    const program = compileOrThrow(
      'fn five(a, b, c, d, e) {\n  move(a);\n}\nfive(1, 2, 3, 4, 5);',
    );
    const vm = createVM(program, makeHost().host, { maxStackSlots: 4 });
    const result = vm.run();
    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('STACK_OVERFLOW');
  });
});

describe('VM: builtins and host wiring', () => {
  it('builtins receive arguments in order and return values flow back', () => {
    const program = compileOrThrow(
      [
        'let e = energy();',
        'let d = scan(30);',
        'move(e + d);',
        'turn(90);',
        'fire(0.5);',
      ].join('\n'),
    );
    const { host, calls } = makeHost();
    const result = createVM(program, host).run();
    expect(result.status).toBe('halted');
    expect(calls).toEqual([
      { name: 'energy', args: [] },
      { name: 'scan', args: [30] },
      { name: 'move', args: [142] }, // energy()=100 + scan()=42
      { name: 'turn', args: [90] },
      { name: 'fire', args: [0.5] },
    ]);
  });

  it('each instruction — including builtin calls — consumes exactly one budget unit', () => {
    const program = compileOrThrow('move(1);');
    const full = createVM(program, makeHost().host).run();
    expect(full.status).toBe('halted');

    // One fewer instruction than the program needs: budget must run out
    // exactly one instruction early (the CALL_BUILTIN for move is one unit).
    const short = createVM(program, makeHost().host).run(full.instructionsExecuted - 1);
    expect(short.status).toBe('budget_exhausted');
    expect(short.instructionsExecuted).toBe(full.instructionsExecuted - 1);
  });
});

describe('VM: control flow, functions, globals', () => {
  it('if/else, comparisons and boolean ops behave', () => {
    const program = compileOrThrow(
      [
        'let a = 7;',
        'let b = 3;',
        'if (a > b) { move(1); }',
        'if (a < b) { move(2); } else { move(3); }',
        'if (a == b) { move(4); }',
        'if (a != b) { move(5); }',
        'if (!false) { move(6); }',
        'if (true && false) { move(7); } else { move(8); }',
        'if (true || false) { move(9); }',
      ].join('\n'),
    );
    const { host, calls } = makeHost();
    createVM(program, host).run();
    expect(calls.map((c) => c.args[0])).toEqual([1, 3, 5, 6, 8, 9]);
  });

  it('while loops iterate', () => {
    const program = compileOrThrow(
      'let i = 0;\nwhile (i < 5) { move(i); i = i + 1; }',
    );
    const { host, calls } = makeHost();
    const result = createVM(program, host).run();
    expect(result.status).toBe('halted');
    expect(calls.map((c) => c.args[0])).toEqual([0, 1, 2, 3, 4]);
  });

  it('user functions: params, locals, return values', () => {
    const program = compileOrThrow(
      'fn add(a, b) {\n  let s = a + b;\n  return s;\n}\nmove(add(2, 3));',
    );
    const { host, calls } = makeHost();
    createVM(program, host).run();
    expect(calls).toEqual([{ name: 'move', args: [5] }]);
  });

  it('void functions (bare return and implicit fall-through) are safe', () => {
    const program = compileOrThrow(
      'fn noValue() {\n  return;\n}\nfn implicit() {\n  let x = 1;\n}\nnoValue();\nimplicit();\nmove(1);',
    );
    const { host, calls } = makeHost();
    const result = createVM(program, host).run();
    expect(result.status).toBe('halted');
    expect(calls).toEqual([{ name: 'move', args: [1] }]);
  });

  it('globals persist across function calls', () => {
    const program = compileOrThrow(
      'let g = 5;\nfn bump() {\n  g = g + 2;\n}\nbump();\nbump();\nmove(g);',
    );
    const { host, calls } = makeHost();
    createVM(program, host).run();
    expect(calls).toEqual([{ name: 'move', args: [9] }]);
  });
});

describe('VM: reset and determinism', () => {
  it('reset restores pristine state for replay', () => {
    const program = compileOrThrow('while (true) { turn(1); }');
    const { host, calls } = makeHost();
    const vm = createVM(program, host);
    // 6-instruction loop iteration: budget 7 completes one turn call.
    vm.run(7);
    expect(calls).toHaveLength(1);

    vm.reset();
    expect(calls).toHaveLength(1); // host history untouched by VM reset
    const result = vm.run(3);
    expect(result.status).toBe('budget_exhausted');
    expect(result.instructionsExecuted).toBe(3);
    expect(vm.snapshot().instructionsExecuted).toBe(3); // counter reset too
  });

  it('identical programs on fresh instances produce identical host call streams', () => {
    const source = [
      'let x = 3;',
      'fn helper(n) { return n * 2 + x; }',
      'move(helper(4));',
      'if (energy() > 50) { fire(1); }',
    ].join('\n');
    const program = compileOrThrow(source);

    const a = makeHost();
    const b = makeHost();
    const ra = createVM(program, a.host).run();
    const rb = createVM(program, b.host).run();

    expect(ra).toEqual(rb);
    expect(a.calls).toEqual(b.calls);
    expect(a.calls).toEqual([
      { name: 'move', args: [11] }, // 4*2 + 3
      { name: 'energy', args: [] },
      { name: 'fire', args: [1] },
    ]);
  });
});

describe('VM: defensive error codes (hand-written bytecode)', () => {
  function handProgram(code: import('@botarena/lang').Instruction[]): CompiledProgram {
    return {
      magic: 'BOTSC',
      version: 1,
      constants: [],
      globals: [],
      functions: [{ id: 0, name: null, paramCount: 0, localCount: 0, code }],
      entryFunctionId: 0,
      maxStack: 4,
    };
  }

  it('unknown builtin id is a fatal error', () => {
    const vm = createVM(handProgram([{ op: 'CALL_BUILTIN', args: [99, 0] }]), makeHost().host);
    const result = vm.run();
    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('UNKNOWN_BUILTIN');
  });

  it('builtin arity mismatch is a fatal error', () => {
    // energy() (id 4) takes 0 args; CALL_BUILTIN with argc=1 must fail.
    const program: CompiledProgram = {
      magic: 'BOTSC',
      version: 1,
      constants: [{ kind: 'number', value: 1 }],
      globals: [],
      functions: [
        {
          id: 0,
          name: null,
          paramCount: 0,
          localCount: 0,
          code: [
            { op: 'PUSH_CONST', args: [0] },
            { op: 'CALL_BUILTIN', args: [4, 1] },
          ],
        },
      ],
      entryFunctionId: 0,
      maxStack: 4,
    };
    const result = createVM(program, makeHost().host).run();
    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('ARG_COUNT_MISMATCH');
  });
});
