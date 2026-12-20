/**
 * BotScript v0 lexer — ARCHITECTURE.md §4.1–§4.4.
 * Emits tokens with 1-based line/column. Diagnostics: E1001, E1002.
 */

import type { CompileDiagnostic } from './bytecode.js';

export type TokenKind =
  | 'NUMBER'
  | 'IDENT'
  | 'KEYWORD'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACE'
  | 'RBRACE'
  | 'SEMI'
  | 'COMMA'
  | 'NEWLINE'
  | 'EOF';

export interface Token {
  kind: TokenKind;
  /** Raw source text of the token (for NEWLINE this is '\n'). */
  text: string;
  line: number;
  column: number;
}

export interface LexResult {
  tokens: Token[];
  diagnostics: CompileDiagnostic[];
}

const KEYWORDS = new Set(['let', 'if', 'else', 'while', 'fn', 'return', 'true', 'false']);

/** Two-char operators first so '==' never lexes as two '='. */
const OPERATORS = ['||', '&&', '==', '!=', '<=', '>=', '<', '>', '+', '-', '*', '/', '%', '!', '='];

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch);
}

export function lex(source: string): LexResult {
  const tokens: Token[] = [];
  const diagnostics: CompileDiagnostic[] = [];
  const n = source.length;
  let i = 0;
  let line = 1;
  let col = 1;

  const push = (kind: TokenKind, text: string, tokLine: number, tokCol: number): void => {
    tokens.push({ kind, text, line: tokLine, column: tokCol });
  };

  while (i < n) {
    const ch = source[i]!;

    // Line breaks: significant as statement separators.
    if (ch === '\n') {
      push('NEWLINE', '\n', line, col);
      i++;
      line++;
      col = 1;
      continue;
    }
    // Spaces, tabs, carriage returns: insignificant.
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      col++;
      continue;
    }

    // Line comments: '// ...' to end of line. Reaching EOF without a
    // newline is E1002 (locked code table — the only way a line comment
    // can be "unterminated").
    if (ch === '/' && source[i + 1] === '/') {
      const startLine = line;
      const startCol = col;
      i += 2;
      col += 2;
      let closed = false;
      while (i < n) {
        if (source[i] === '\n') {
          closed = true;
          break;
        }
        i++;
        col++;
      }
      if (!closed) {
        diagnostics.push({
          code: 'E1002',
          name: 'UNTERMINATED_COMMENT',
          message: 'comment started with // is never terminated by a newline',
          line: startLine,
          column: startCol,
        });
      }
      continue; // newline itself (if any) is consumed on the next loop turn
    }

    // Numbers: decimal only, no exponent notation, no leading dot.
    if (isDigit(ch)) {
      const startCol = col;
      let j = i;
      while (j < n && isDigit(source[j]!)) {
        j++;
        col++;
      }
      if (source[j] === '.' && j + 1 < n && isDigit(source[j + 1]!)) {
        j++; // consume '.'
        col++;
        while (j < n && isDigit(source[j]!)) {
          j++;
          col++;
        }
      }
      push('NUMBER', source.slice(i, j), line, startCol);
      i = j;
      continue;
    }

    // Identifiers and keywords.
    if (isIdentStart(ch)) {
      const startCol = col;
      let j = i;
      while (j < n && isIdentPart(source[j]!)) {
        j++;
        col++;
      }
      const text = source.slice(i, j);
      push(KEYWORDS.has(text) ? 'KEYWORD' : 'IDENT', text, line, startCol);
      i = j;
      continue;
    }

    // Punctuation.
    if (ch === '(') {
      push('LPAREN', ch, line, col);
      i++;
      col++;
      continue;
    }
    if (ch === ')') {
      push('RPAREN', ch, line, col);
      i++;
      col++;
      continue;
    }
    if (ch === '{') {
      push('LBRACE', ch, line, col);
      i++;
      col++;
      continue;
    }
    if (ch === '}') {
      push('RBRACE', ch, line, col);
      i++;
      col++;
      continue;
    }
    if (ch === ';') {
      push('SEMI', ch, line, col);
      i++;
      col++;
      continue;
    }
    if (ch === ',') {
      push('COMMA', ch, line, col);
      i++;
      col++;
      continue;
    }

    // Operators (longest match first).
    const op = OPERATORS.find((o) => source.startsWith(o, i));
    if (op !== undefined) {
      push('OP', op, line, col);
      i += op.length;
      col += op.length;
      continue;
    }

    // Anything else is E1001. Skip one character and keep going so the
    // lexer can report more than one bad character per file.
    diagnostics.push({
      code: 'E1001',
      name: 'UNEXPECTED_CHARACTER',
      message: `unexpected character '${ch === '\n' ? '\\n' : ch}'`,
      line,
      column: col,
    });
    i++;
    col++;
  }

  push('EOF', '', line, col);
  return { tokens, diagnostics };
}