/**
 * Language-reference generator (TASKS.md W2-B).
 *
 * Renders docs/language-reference.md from its sources — this file is the only
 * place the document's content is defined:
 *
 *  - Grammar EBNF:            extracted verbatim from ARCHITECTURE.md §4.2.
 *  - Lexical structure:       extracted verbatim from ARCHITECTURE.md §4.1.
 *  - Diagnostic-code table:   extracted verbatim from ARCHITECTURE.md §4.4.
 *  - Builtin signatures:      generated at runtime from the `BUILTINS` export
 *                             of @botarena/lang (src/checker.ts) — the single
 *                             source of truth, never hand-copied. The `id` and
 *                             `Semantics` columns come from ARCHITECTURE.md §6.
 *  - Semantics rules + examples: curated content below (per the W2-B design).
 *
 * Regenerate the document with:
 *   UPDATE_REFERENCE=1 pnpm --filter @botarena/lang test
 * The freshness test (test/reference.test.ts) fails on any drift.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTINS } from '../src/index.js';

/** Repo root, derived from this file's location (packages/lang/scripts/). */
export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const ARCHITECTURE_PATH = join(REPO_ROOT, 'ARCHITECTURE.md');
export const DOC_PATH = join(REPO_ROOT, 'docs', 'language-reference.md');
export const REGENERATION_COMMAND = 'UPDATE_REFERENCE=1 pnpm --filter @botarena/lang test';

const ARCHITECTURE_HEADINGS = {
  lexical: '### 4.1 Lexical',
  grammar: '### 4.2 Grammar (EBNF)',
  diagnostics: '### 4.4 Diagnostic codes (locked)',
  builtins: '## 6. Built-in API (locked — BotScript v0)',
} as const;

export interface ErrorCodeRow {
  code: string;
  name: string;
  meaning: string;
}

export interface BuiltinRow {
  name: string;
  id: string;
  arity: string;
  arg: string;
  ret: string;
  semantics: string;
}

export interface Example {
  title: string;
  description: string;
  source: string;
}

// ---------------------------------------------------------------------------
// ARCHITECTURE.md extraction (locked-contract sources)
// ---------------------------------------------------------------------------

function readArchitecture(): string {
  return readFileSync(ARCHITECTURE_PATH, 'utf8');
}

/** Raw text of a markdown section, identified by its exact heading line. */
function section(md: string, heading: string): string {
  const lines = md.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === heading);
  if (start === -1) {
    throw new Error(
      `generator: heading not found in ARCHITECTURE.md: ${JSON.stringify(heading)} — ` +
        'the locked contract moved; update the generator.',
    );
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,6}\s/.test(lines[i]!)) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end).join('\n').trim();
}

/** First fenced code block inside a section. */
function extractFencedBlock(text: string, what: string): string {
  const match = text.match(/```[a-zA-Z]*\n([\s\S]*?)```/);
  if (!match || match[1] === undefined) {
    throw new Error(`generator: no fenced code block found for ${what} in ARCHITECTURE.md`);
  }
  return match[1].trimEnd();
}

/** Diagnostic rows from §4.4 (header/separator rows are skipped by the regex). */
export function extractErrorCodes(md: string): ErrorCodeRow[] {
  const rows: ErrorCodeRow[] = [];
  for (const line of section(md, ARCHITECTURE_HEADINGS.diagnostics).split('\n')) {
    const match = line.match(/^\|\s*(E\d{4})\s*\|\s*([A-Z][A-Z0-9_]*)\s*\|\s*(.+?)\s*\|\s*$/);
    if (match) {
      rows.push({ code: match[1]!, name: match[2]!, meaning: match[3]! });
    }
  }
  if (rows.length === 0) {
    throw new Error('generator: no diagnostic-code rows found in ARCHITECTURE.md §4.4');
  }
  return rows;
}

interface BuiltinContractDoc {
  id: string;
  semantics: string;
}

/** §6 builtin docs (id + semantics) keyed by builtin name, plus the non-table prose. */
export function extractBuiltinDocs(md: string): { docs: Map<string, BuiltinContractDoc>; prose: string[] } {
  const docs = new Map<string, BuiltinContractDoc>();
  const prose: string[] = [];
  for (const line of section(md, ARCHITECTURE_HEADINGS.builtins).split('\n')) {
    const match = line.match(
      /^\|\s*`([A-Za-z_][A-Za-z0-9_]*)\([^`]*\)`\s*\|\s*(\d+)\s*\|\s*`[^`]*`\s*\|\s*(.+?)\s*\|\s*$/,
    );
    if (match) {
      docs.set(match[1]!, { id: match[2]!, semantics: match[3]! });
      continue;
    }
    if (!line.startsWith('|')) {
      prose.push(line); // blank lines kept; collapsed at render time
    }
  }
  if (docs.size === 0) {
    throw new Error('generator: no builtin rows found in ARCHITECTURE.md §6');
  }
  return { docs, prose };
}

// ---------------------------------------------------------------------------
// Curated content (semantics rules + examples) — the only hand-written part
// ---------------------------------------------------------------------------

const SEMANTICS_RULES: string[] = [
  '**Types**: BotScript v0 has exactly two value types — `number` (f64) and `boolean`. There are no strings, no objects, no arrays, and no implicit coercion anywhere.',
  '**Variables**: `let x = expr;` — the initializer is REQUIRED (a missing initializer is E3002). Top-level `let`s live in the globals table; every `let` inside a function allocates one function-level slot for the whole function (including nested blocks) — no block scoping, no shadowing in v0.',
  '**Declarations**: redeclaring a name already declared in the same scope is E3001, and a user `fn`/`let` that shadows a builtin name is E3001. Variables are visible from their declaration point onward; a reference before the declaration (or a name that was never declared) is E3003.',
  '**Functions**: `fn name(params) { ... }` — declarations are hoisted (usable before their textual position) and recursion is allowed (bounded by the VM call-depth limit). Parameters are untyped in v0. `return expr` exits the function with a value; an implicit return yields `void`; `return` at top level terminates the script.',
  '**Builtins** are pre-declared global functions (table below), not keywords. They may not be assigned or shadowed (E3001).',
  '**Type checking (v0 scope)**: arithmetic `+ - * / %` and comparisons `< <= > >=` require `number` operands; `== !=` accept any operands; `&& || !` require `boolean`; `if`/`while` conditions must be `boolean`. A wrong operand/argument/condition type is E3004, a wrong builtin argument count is E3005. Assignment and function-parameter types are NOT checked in v0 (documented v1 hardening item).',
  '**Void results**: `move`, `turn`, and `fire` return `void`; using their result as a value — in an expression, as an argument, or as a condition — is E3006.',
  '**Limits**: a function that needs more than 255 local slots is E3007. Diagnostic code E3008 is RESERVED and must never be emitted in v0.',
];

const EXAMPLES: Example[] = [
  {
    title: 'Scan, fire, and move',
    description:
      'Reads a relative scan, fires when something is close ahead, then advances and rotates. Demonstrates builtin calls, `if` with a boolean condition, and arithmetic.',
    source: `// Scan ahead; fire if something is close, then advance.
let dist = scan(0);
if (dist > 0 && dist < 200) {
  fire(1);
}
move(4);
turn(15);`,
  },
  {
    title: 'Helper function with a loop',
    description:
      'A user-defined function called before its textual definition (declarations are hoisted), a `while` loop, assignment to a declared variable, and a comparison-driven condition.',
    source: `// Hoisting: clampSpeed is usable before its fn declaration.
let speed = clampSpeed(energy());

fn clampSpeed(v) {
  if (v > 8) {
    return 8;
  }
  return v;
}

while (speed > 0) {
  move(speed);
  speed = speed - 1;
}`,
  },
  {
    title: 'Builtins and expressions',
    description:
      'All five builtins plus unary operators and mixed arithmetic/comparison expressions.',
    source: `let e = energy();
let ray = scan(45);
let near = ray < 100;
let half = -e / 2;
let flag = !near && half < 0;

move(2);
turn(90);
fire(0.5);`,
  },
];

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function formatArity(min: number, max: number): string {
  return min === max ? String(min) : `${min}..${max}`;
}

/** Builtin table rows: signatures from BUILTINS (single source of truth), id/semantics from §6. */
export function buildBuiltinRows(): BuiltinRow[] {
  const md = readArchitecture();
  const { docs } = extractBuiltinDocs(md);

  const builtinNames = Object.keys(BUILTINS);
  const docNames = [...docs.keys()];
  const missingInDoc = builtinNames.filter((n) => !docs.has(n));
  const missingInBuiltins = docNames.filter((n) => !Object.hasOwn(BUILTINS, n));
  if (missingInDoc.length > 0 || missingInBuiltins.length > 0) {
    throw new Error(
      'generator: builtin drift detected — in BUILTINS but not ARCHITECTURE.md §6: ' +
        `[${missingInDoc.join(', ')}]; in §6 but not BUILTINS: [${missingInBuiltins.join(', ')}]`,
    );
  }

  return builtinNames.map((name) => {
    const sig = BUILTINS[name]!;
    const doc = docs.get(name)!;
    return {
      name,
      id: doc.id,
      arity: formatArity(sig.min, sig.max),
      arg: sig.arg,
      ret: sig.ret,
      semantics: doc.semantics,
    };
  });
}

function renderTable(headers: string[], rows: string[][]): string {
  const escape = (cell: string): string => cell.replace(/\|/g, '\\|');
  const out = [`| ${headers.map(escape).join(' | ')} |`, `|${headers.map(() => '---').join('|')}|`];
  for (const row of rows) {
    out.push(`| ${row.map(escape).join(' | ')} |`);
  }
  return out.join('\n');
}

/** The complete language reference. Pure function of the sources + curated content. */
export function renderLanguageReference(): string {
  const md = readArchitecture();
  const lexical = section(md, ARCHITECTURE_HEADINGS.lexical);
  const grammar = extractFencedBlock(section(md, ARCHITECTURE_HEADINGS.grammar), 'the §4.2 grammar');
  const errorCodes = extractErrorCodes(md);
  const builtinRows = buildBuiltinRows();
  const { prose } = extractBuiltinDocs(md);

  const parts: string[] = [];

  parts.push(`# BotScript v0 — Language Reference`);
  parts.push('');
  parts.push(
    [
      '> **AUTO-GENERATED — DO NOT EDIT.**',
      '>',
      '> This document is generated from the locked contract in `ARCHITECTURE.md` (§4.1 lexical,',
      '> §4.2 grammar, §4.4 diagnostic codes, §6 built-in API) and from the `BUILTINS` export of',
      '> `@botarena/lang` (the single source of truth for builtin signatures). Hand edits are',
      '> overwritten on regeneration and flagged by the freshness test',
      '> (`packages/lang/test/reference.test.ts`).',
      '>',
      `> Regenerate with: \`${REGENERATION_COMMAND}\``,
    ].join('\n'),
  );
  parts.push('');

  parts.push('## 1. Overview');
  parts.push('');
  parts.push(
    'BotScript v0 is the bot language of BotArena. Source text is compiled by `@botarena/lang`',
    'through the pipeline **lex → parse → type-check → generate** into the locked bytecode format',
    '(ARCHITECTURE.md §5). Compilation diagnostics carry stable codes (E1xxx lexer, E2xxx parser,',
    'E3xxx checker — full table in section 6) with 1-based `line` and `column` pointing at the',
    'offending token, e.g. `E3004 TYPE_MISMATCH: expected number, got boolean (line 7, col 12)`.',
  );
  parts.push('');

  parts.push('## 2. Lexical structure');
  parts.push('');
  parts.push(lexical);
  parts.push('');

  parts.push('## 3. Grammar (EBNF)');
  parts.push('');
  parts.push('Extracted verbatim from ARCHITECTURE.md §4.2:');
  parts.push('');
  parts.push('```');
  parts.push(grammar);
  parts.push('```');
  parts.push('');

  parts.push('## 4. Semantics (v0)');
  parts.push('');
  for (const rule of SEMANTICS_RULES) {
    parts.push(`- ${rule}`);
  }
  parts.push('');

  parts.push('## 5. Builtins');
  parts.push('');
  parts.push(
    'Signatures are generated at runtime from the `BUILTINS` export of `@botarena/lang`',
    '(single source of truth — never hand-maintained). The `id` and `Semantics` columns are',
    'extracted from ARCHITECTURE.md §6.',
  );
  parts.push('');
  parts.push(
    renderTable(
      ['Builtin', 'id', 'Arity', 'Argument type', 'Returns', 'Semantics'],
      builtinRows.map((r) => [`\`${r.name}\``, r.id, r.arity, `\`${r.arg}\``, `\`${r.ret}\``, r.semantics]),
    ),
  );
  parts.push('');
  parts.push('Contract notes (ARCHITECTURE.md §6, verbatim):');
  parts.push('');
  parts.push(prose.join('\n').replace(/\n{3,}/g, '\n\n').trim());
  parts.push('');

  parts.push('## 6. Diagnostic codes');
  parts.push('');
  parts.push(
    'Extracted verbatim from ARCHITECTURE.md §4.4. Every diagnostic carries a stable code plus',
    '1-based line/column of the offending token.',
  );
  parts.push('');
  parts.push(
    renderTable(
      ['Code', 'Name', 'Meaning'],
      errorCodes.map((r) => [`\`${r.code}\``, `\`${r.name}\``, r.meaning]),
    ),
  );
  parts.push('');

  parts.push('## 7. Examples');
  parts.push('');
  for (const example of EXAMPLES) {
    parts.push(`### ${example.title}`);
    parts.push('');
    parts.push(example.description);
    parts.push('');
    parts.push('```botscript');
    parts.push(example.source);
    parts.push('```');
    parts.push('');
  }

  return parts.join('\n');
}