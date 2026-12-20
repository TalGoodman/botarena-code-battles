/**
 * BotScript v0 recursive-descent parser — ARCHITECTURE.md §4.2.
 *
 * Grammar (precedence low → high):
 *   program   := statement*
 *   statement := letDecl | fnDecl | ifStmt | whileStmt | returnStmt | block | exprStmt
 *   letDecl   := 'let' IDENT '=' expr
 *   fnDecl    := 'fn' IDENT '(' params? ')' block
 *   ifStmt    := 'if' '(' expr ')' block ('else' ifStmt | 'else' block)?
 *   whileStmt := 'while' '(' expr ')' block
 *   returnStmt:= 'return' expr?
 *   block     := '{' statement* '}'
 *   exprStmt  := expr
 *   expr      := orExpr
 *   orExpr    := andExpr ('||' andExpr)*
 *   andExpr   := cmpExpr ('&&' cmpExpr)*
 *   cmpExpr   := addExpr (cmpOp addExpr)?      // single optional comparison
 *   addExpr   := mulExpr (('+'|'-') mulExpr)*
 *   mulExpr   := unaryExpr (('*'|'/'|'%') unaryExpr)*
 *   unaryExpr := ('-'|'!') unaryExpr | callExpr
 *   callExpr  := primary ('(' args? ')')?
 *   primary   := NUMBER | 'true' | 'false' | IDENT
 *
 * Newlines are insignificant except as statement separators: they are
 * skipped inside expressions (so an operator may start the next line,
 * JS-ASI style) and between statements. `return` does NOT skip a newline
 * before its optional value (bare `return` stays bare).
 *
 * The parser is non-recovering: it stops at the first error and reports
 * one diagnostic (E2001 / E2002 / E2003).
 */

import type { CompileDiagnostic } from './bytecode.js';
import type { BinOp, Expr, ProgramAst, Stmt } from './ast.js';
import { lex, type Token, type TokenKind } from './lexer.js';

const CMP_OPS = new Set(['==', '!=', '<', '<=', '>', '>=']);
const ADD_OPS = new Set(['+', '-']);
const MUL_OPS = new Set(['*', '/', '%']);

class ParseError extends Error {
  readonly code: 'E2001' | 'E2002' | 'E2003';
  readonly line: number;
  readonly column: number;

  constructor(code: 'E2001' | 'E2002' | 'E2003', name: string, message: string, line: number, column: number) {
    super(message);
    this.name = name; // override Error.name so diagnostics carry the locked name
    this.code = code;
    this.line = line;
    this.column = column;
  }
}

export interface ParseResult {
  ast: ProgramAst | null;
  diagnostics: CompileDiagnostic[];
}

class Parser {
  private readonly tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  // ---- token helpers ------------------------------------------------

  private peek(): Token {
    return this.tokens[this.pos]!;
  }

  private advance(): Token {
    const t = this.tokens[this.pos]!;
    if (t.kind !== 'EOF') this.pos++;
    return t;
  }

  private at(kind: TokenKind, text?: string): boolean {
    const t = this.peek();
    return t.kind === kind && (text === undefined || t.text === text);
  }

  /** Skip NEWLINE and SEMI tokens (statement separators). */
  private skipSeparators(): void {
    while (this.at('NEWLINE') || this.at('SEMI')) this.advance();
  }

  /** Skip NEWLINE tokens only (inside expressions). */
  private skipNewlines(): void {
    while (this.at('NEWLINE')) this.advance();
  }

  private expect(kind: TokenKind, text: string, what: string): Token {
    const t = this.peek();
    if (t.kind === 'EOF') {
      throw new ParseError('E2003', 'UNEXPECTED_EOF', `unexpected end of input, expected ${what}`, t.line, t.column);
    }
    if (t.kind !== kind || t.text !== text) {
      throw new ParseError(
        'E2002',
        'EXPECTED',
        `expected ${what}, got '${t.text || t.kind.toLowerCase()}'`,
        t.line,
        t.column,
      );
    }
    return this.advance();
  }

  private unexpected(token: Token): ParseError {
    if (token.kind === 'EOF') {
      return new ParseError('E2003', 'UNEXPECTED_EOF', 'unexpected end of input', token.line, token.column);
    }
    return new ParseError(
      'E2001',
      'UNEXPECTED_TOKEN',
      `unexpected token '${token.text || token.kind.toLowerCase()}'`,
      token.line,
      token.column,
    );
  }

  // ---- program / statements ----------------------------------------

  parseProgram(): ParseResult {
    try {
      const statements: Stmt[] = [];
      this.skipSeparators();
      while (!this.at('EOF')) {
        statements.push(this.parseStatement());
        this.skipSeparators();
      }
      return { ast: { statements }, diagnostics: [] };
    } catch (e) {
      if (e instanceof ParseError) {
        return { ast: null, diagnostics: [{ code: e.code, name: e.name, message: e.message, line: e.line, column: e.column }] };
      }
      throw e;
    }
  }

  private parseStatement(): Stmt {
    const t = this.peek();
    if (t.kind === 'KEYWORD') {
      switch (t.text) {
        case 'let':
          return this.parseLet();
        case 'fn':
          return this.parseFn();
        case 'if':
          return this.parseIf();
        case 'while':
          return this.parseWhile();
        case 'return':
          return this.parseReturn();
        default:
          throw this.unexpected(t);
      }
    }
    if (t.kind === 'LBRACE') return this.parseBlock();
    if (this.startsExpression()) return this.parseExprStatement();
    throw this.unexpected(t);
  }

  private startsExpression(): boolean {
    const t = this.peek();
    return (
      t.kind === 'NUMBER' ||
      t.kind === 'IDENT' ||
      (t.kind === 'KEYWORD' && (t.text === 'true' || t.text === 'false')) ||
      (t.kind === 'OP' && (t.text === '-' || t.text === '!'))
    );
  }

  private parseLet(): Stmt {
    const kw = this.expect('KEYWORD', 'let', "'let'");
    const nameTok = this.peek();
    if (nameTok.kind !== 'IDENT') {
      throw nameTok.kind === 'EOF'
        ? new ParseError('E2003', 'UNEXPECTED_EOF', 'unexpected end of input, expected variable name', nameTok.line, nameTok.column)
        : new ParseError('E2002', 'EXPECTED', `expected variable name, got '${nameTok.text || nameTok.kind.toLowerCase()}'`, nameTok.line, nameTok.column);
    }
    this.advance();
    this.expect('OP', '=', "'=' after variable name");
    this.skipNewlines();
    const init = this.parseExpr();
    return { kind: 'let', name: nameTok.text, init, line: kw.line, column: kw.column };
  }

  private parseFn(): Stmt {
    const kw = this.expect('KEYWORD', 'fn', "'fn'");
    const nameTok = this.peek();
    if (nameTok.kind !== 'IDENT') {
      throw nameTok.kind === 'EOF'
        ? new ParseError('E2003', 'UNEXPECTED_EOF', 'unexpected end of input, expected function name', nameTok.line, nameTok.column)
        : new ParseError('E2002', 'EXPECTED', `expected function name, got '${nameTok.text || nameTok.kind.toLowerCase()}'`, nameTok.line, nameTok.column);
    }
    this.advance();
    this.expect('LPAREN', '(', "'(' after function name");
    const params: string[] = [];
    this.skipNewlines();
    if (!this.at('RPAREN')) {
      for (;;) {
        this.skipNewlines();
        const p = this.peek();
        if (p.kind !== 'IDENT') {
          throw p.kind === 'EOF'
            ? new ParseError('E2003', 'UNEXPECTED_EOF', 'unexpected end of input, expected parameter name', p.line, p.column)
            : new ParseError('E2002', 'EXPECTED', `expected parameter name, got '${p.text || p.kind.toLowerCase()}'`, p.line, p.column);
        }
        this.advance();
        params.push(p.text);
        this.skipNewlines();
        if (this.at('COMMA')) {
          this.advance();
          continue;
        }
        break;
      }
    }
    this.skipNewlines();
    this.expect('RPAREN', ')', "')' after parameter list");
    const body = this.parseBlockBody();
    return { kind: 'fn', name: nameTok.text, params, body, line: kw.line, column: kw.column };
  }

  private parseIf(): Stmt {
    const kw = this.expect('KEYWORD', 'if', "'if'");
    this.expect('LPAREN', '(', "'(' after if");
    this.skipNewlines();
    const cond = this.parseExpr();
    this.skipNewlines();
    this.expect('RPAREN', ')', "')' after if condition");
    const then = this.parseBlockBody();
    // Allow newlines before a trailing 'else'.
    const save = this.pos;
    this.skipNewlines();
    if (this.at('KEYWORD', 'else')) {
      this.advance();
      this.skipNewlines();
      if (this.at('KEYWORD', 'if')) {
        return { kind: 'if', cond, then, else: [this.parseIf()], line: kw.line, column: kw.column };
      }
      const elseBody = this.parseBlockBody();
      return { kind: 'if', cond, then, else: elseBody, line: kw.line, column: kw.column };
    }
    this.pos = save;
    return { kind: 'if', cond, then, else: null, line: kw.line, column: kw.column };
  }

  private parseWhile(): Stmt {
    const kw = this.expect('KEYWORD', 'while', "'while'");
    this.expect('LPAREN', '(', "'(' after while");
    this.skipNewlines();
    const cond = this.parseExpr();
    this.skipNewlines();
    this.expect('RPAREN', ')', "')' after while condition");
    const body = this.parseBlockBody();
    return { kind: 'while', cond, body, line: kw.line, column: kw.column };
  }

  private parseReturn(): Stmt {
    const kw = this.expect('KEYWORD', 'return', "'return'");
    // A newline right after 'return' means a bare return (JS-ASI style).
    if (this.at('NEWLINE') || this.at('SEMI') || this.at('RBRACE') || this.at('EOF')) {
      return { kind: 'return', value: null, line: kw.line, column: kw.column };
    }
    const value = this.parseExpr();
    return { kind: 'return', value, line: kw.line, column: kw.column };
  }

  private parseBlock(): Stmt {
    const tok = this.expect('LBRACE', '{', "'{'");
    const body = this.parseBlockBody();
    return { kind: 'block', body, line: tok.line, column: tok.column };
  }

  /** Parses the '{' ... '}' of an if/while/fn/block body. */
  private parseBlockBody(): Stmt[] {
    this.expect('LBRACE', '{', "'{' to open block");
    const body: Stmt[] = [];
    this.skipSeparators();
    while (!this.at('RBRACE') && !this.at('EOF')) {
      body.push(this.parseStatement());
      this.skipSeparators();
    }
    if (this.at('EOF')) {
      const t = this.peek();
      throw new ParseError('E2003', 'UNEXPECTED_EOF', "unexpected end of input, expected '}' to close block", t.line, t.column);
    }
    this.expect('RBRACE', '}', "'}' to close block");
    return body;
  }

  private parseExprStatement(): Stmt {
    const expr = this.parseExpr();
    // Assignment statement: `name = <expr>` (a lone `=`; `==` lexes as one token).
    if (this.at('OP', '=')) {
      this.advance(); // consume '='
      if (expr.kind !== 'ident') {
        throw new ParseError(
          'E2002',
          'EXPECTED',
          'invalid assignment target — expected a variable name on the left of `=`',
          expr.line,
          expr.column,
        );
      }
      this.skipNewlines();
      const value = this.parseExpr();
      return { kind: 'assign', name: expr.name, value, line: expr.line, column: expr.column };
    }
    return { kind: 'expr', expr, line: expr.line, column: expr.column };
  }

  // ---- expressions ---------------------------------------------------

  private parseExpr(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    for (;;) {
      const save = this.pos;
      this.skipNewlines();
      if (this.at('OP', '||')) {
        const opTok = this.advance();
        this.skipNewlines();
        const right = this.parseAnd();
        left = { kind: 'binary', op: '||', left, right, line: opTok.line, column: opTok.column };
      } else {
        this.pos = save;
        break;
      }
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseCmp();
    for (;;) {
      const save = this.pos;
      this.skipNewlines();
      if (this.at('OP', '&&')) {
        const opTok = this.advance();
        this.skipNewlines();
        const right = this.parseCmp();
        left = { kind: 'binary', op: '&&', left, right, line: opTok.line, column: opTok.column };
      } else {
        this.pos = save;
        break;
      }
    }
    return left;
  }

  private parseCmp(): Expr {
    const left = this.parseAdd();
    const save = this.pos;
    this.skipNewlines();
    const t = this.peek();
    if (t.kind === 'OP' && CMP_OPS.has(t.text)) {
      const opTok = this.advance();
      this.skipNewlines();
      const right = this.parseAdd();
      return { kind: 'binary', op: t.text as BinOp, left, right, line: opTok.line, column: opTok.column };
    }
    this.pos = save;
    return left;
  }

  private parseAdd(): Expr {
    let left = this.parseMul();
    for (;;) {
      const save = this.pos;
      this.skipNewlines();
      const t = this.peek();
      if (t.kind === 'OP' && ADD_OPS.has(t.text)) {
        const opTok = this.advance();
        this.skipNewlines();
        const right = this.parseMul();
        left = { kind: 'binary', op: t.text as BinOp, left, right, line: opTok.line, column: opTok.column };
      } else {
        this.pos = save;
        break;
      }
    }
    return left;
  }

  private parseMul(): Expr {
    let left = this.parseUnary();
    for (;;) {
      const save = this.pos;
      this.skipNewlines();
      const t = this.peek();
      if (t.kind === 'OP' && MUL_OPS.has(t.text)) {
        const opTok = this.advance();
        this.skipNewlines();
        const right = this.parseUnary();
        left = { kind: 'binary', op: t.text as BinOp, left, right, line: opTok.line, column: opTok.column };
      } else {
        this.pos = save;
        break;
      }
    }
    return left;
  }

  private parseUnary(): Expr {
    const save = this.pos;
    this.skipNewlines();
    const t = this.peek();
    if (t.kind === 'OP' && (t.text === '-' || t.text === '!')) {
      const opTok = this.advance();
      this.skipNewlines();
      const operand = this.parseUnary();
      return { kind: 'unary', op: t.text as '-' | '!', operand, line: opTok.line, column: opTok.column };
    }
    this.pos = save;
    return this.parseCall();
  }

  private parseCall(): Expr {
    const primary = this.parsePrimary();
    // A '(' immediately after the primary (no newline) is a call.
    if (this.at('LPAREN')) {
      const openTok = this.advance();
      const args: Expr[] = [];
      this.skipNewlines();
      if (!this.at('RPAREN')) {
        for (;;) {
          this.skipNewlines();
          args.push(this.parseExpr());
          this.skipNewlines();
          if (this.at('COMMA')) {
            this.advance();
            continue;
          }
          break;
        }
      }
      this.skipNewlines();
      this.expect('RPAREN', ')', "')' to close call arguments");
      return { kind: 'call', callee: primary, args, line: openTok.line, column: openTok.column };
    }
    return primary;
  }

  private parsePrimary(): Expr {
    const t = this.peek();
    if (t.kind === 'NUMBER') {
      this.advance();
      return { kind: 'number', value: Number(t.text), line: t.line, column: t.column };
    }
    if (t.kind === 'KEYWORD' && (t.text === 'true' || t.text === 'false')) {
      this.advance();
      return { kind: 'boolean', value: t.text === 'true', line: t.line, column: t.column };
    }
    if (t.kind === 'IDENT') {
      this.advance();
      return { kind: 'ident', name: t.text, line: t.line, column: t.column };
    }
    if (t.kind === 'LPAREN') {
      this.advance();
      this.skipNewlines();
      const inner = this.parseExpr();
      this.skipNewlines();
      this.expect('RPAREN', ')', "')' to close parenthesized expression");
      return inner;
    }
    throw this.unexpected(t);
  }
}

/**
 * Parse a BotScript source string. Returns the AST plus diagnostics
 * (empty on success). Lexer diagnostics are returned as-is when present.
 */
export function parse(source: string): ParseResult {
  const lexed = lex(source);
  if (lexed.diagnostics.length > 0) {
    return { ast: null, diagnostics: lexed.diagnostics };
  }
  const parser = new Parser(lexed.tokens);
  return parser.parseProgram();
}