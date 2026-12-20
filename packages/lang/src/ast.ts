/**
 * BotScript v0 AST node definitions. Internal to @botarena/lang.
 */

export type BinOp = '||' | '&&' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '+' | '-' | '*' | '/' | '%';

export type Expr =
  | { kind: 'number'; value: number; line: number; column: number }
  | { kind: 'boolean'; value: boolean; line: number; column: number }
  | { kind: 'ident'; name: string; line: number; column: number }
  | { kind: 'unary'; op: '-' | '!'; operand: Expr; line: number; column: number }
  | { kind: 'binary'; op: BinOp; left: Expr; right: Expr; line: number; column: number }
  | { kind: 'call'; callee: Expr; args: Expr[]; line: number; column: number };

export interface LetStmt {
  kind: 'let';
  name: string;
  init: Expr;
  line: number;
  column: number;
}

export interface FuncDeclStmt {
  kind: 'fn';
  name: string;
  params: string[];
  body: Stmt[];
  line: number;
  column: number;
}

export interface IfStmt {
  kind: 'if';
  cond: Expr;
  then: Stmt[];
  /** null when no else branch; else-if chains nest an if statement here. */
  else: Stmt[] | null;
  line: number;
  column: number;
}

export interface WhileStmt {
  kind: 'while';
  cond: Expr;
  body: Stmt[];
  line: number;
  column: number;
}

export interface ReturnStmt {
  kind: 'return';
  value: Expr | null;
  line: number;
  column: number;
}

export interface BlockStmt {
  kind: 'block';
  body: Stmt[];
  line: number;
  column: number;
}

export interface AssignStmt {
  kind: 'assign';
  name: string;
  value: Expr;
  line: number;
  column: number;
}

export interface ExprStmt {
  kind: 'expr';
  expr: Expr;
  line: number;
  column: number;
}

export type Stmt =
  | LetStmt
  | FuncDeclStmt
  | IfStmt
  | WhileStmt
  | ReturnStmt
  | BlockStmt
  | AssignStmt
  | ExprStmt;

export interface ProgramAst {
  statements: Stmt[];
}