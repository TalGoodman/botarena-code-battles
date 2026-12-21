/**
 * CodeMirror 6 BotScript language — syntax highlighting only.
 *
 * BotScript v0 is small enough (ARCHITECTURE.md §4–§6) that a streaming
 * tokenizer is the right tool: no Lezer grammar/codegen step needed.
 * Semantic errors (unknown identifiers, type mismatches, …) are NOT handled
 * here — they come from @botarena/lang compile() via the diagnostics adapter.
 */
import { StreamLanguage } from '@codemirror/language';
import { tags } from '@lezer/highlight';

const KEYWORDS = new Set(['let', 'if', 'else', 'while', 'fn', 'return']);
const BUILTINS = new Set(['scan', 'move', 'turn', 'fire', 'energy']);

/** Tokenizer state: nothing persists across lines in BotScript v0. */
export interface BotScriptState {}

// NOTE: token names must NOT collide with CodeMirror's legacy default table
// (which pre-defines 'builtin', 'variable', 'type', 'def', … and would shadow
// our tokenTable entries). Prefixed names keep our mapping authoritative.
export const botScriptLanguage = StreamLanguage.define<BotScriptState>({
  name: 'botscript',
  tokenTable: {
    keyword: tags.keyword,
    bool: tags.bool,
    botbuiltin: tags.standard(tags.function(tags.variableName)),
    number: tags.number,
    comment: tags.lineComment,
    operator: tags.operator,
    punctuation: tags.punctuation,
    botident: tags.variableName,
  },
  token(stream) {
    if (stream.eatSpace()) return null;
    const ch = stream.peek();
    if (ch === undefined) return null;

    // Line comment: // … to end of line (§4.1)
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }

    // Decimal numbers only (§4.2): digits [. digits]
    if (stream.match(/^[0-9]+(\.[0-9]+)?/)) return 'number';

    // Identifiers / keywords / builtins
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) {
      const word = stream.current();
      if (word === 'true' || word === 'false') return 'bool';
      if (KEYWORDS.has(word)) return 'keyword';
      if (BUILTINS.has(word)) return 'botbuiltin';
      return 'botident';
    }

    // Operators (§4.3): || && == != < <= > >= + - * / % !
    if (stream.match(/^(\|\||&&|==|!=|<=|>=|[-+*/%<>!])/)) return 'operator';

    // Brackets & punctuation
    if (stream.match(/^[(){};,]/)) return 'punctuation';

    // Anything else (stray characters) — let the linter/compiler flag it.
    stream.next();
    return null;
  },
});