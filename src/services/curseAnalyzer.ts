import * as ts from 'typescript';
import {
  AutopsyReport,
  CompilerDiagnostic,
  Curse,
  CurseSeverity,
  GraphEdge2D,
  GraphNode2D,
  PolicyCheck,
} from '../types/necromancer';

export interface FixEdit {
  start: number;
  end: number;
  replacement: string;
}

export interface AstCurseHit {
  curse: Curse;
  start: number;
  end: number;
  /** Offset-exact edits that fix this curse. Absent when the fix needs a human (see curse.manualReview). */
  fix?: { label: string; edits: FixEdit[] };
}

export interface AstInspectionResult {
  sourceFile: ts.SourceFile;
  hits: AstCurseHit[];
  reassignedVars: Set<string>;
  diagnostics: CompilerDiagnostic[];
  cyclomaticComplexity: number;
  functions: { id: string; label: string; line: number; endLine: number }[];
}

type FixPlan = { label: string; edits: FixEdit[] } | { manual: string };

const SPECIMEN_FILE = '/specimen.tsx';
const SECRET_NAME_RE = /(?:API_SECRET|STRIPE_KEY|SECRET_KEY|PASSWORD|AUTH_TOKEN|API_KEY|PRIVATE_KEY)/i;
const SQL_PREFIX_RE = /^\s*(?:SELECT|INSERT|UPDATE|DELETE)\b/i;
const SQL_IDENTIFIER_SLOT_RE = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE|ORDER\s+BY|GROUP\s+BY)\s*$/i;
const SQL_LIST_SLOT_RE = /\bIN\s*\(\s*$/i;
const DB_METHODS = new Set(['query', 'execute', 'run', 'all', 'get', 'each', 'raw']);
const CALLBACK_NAME_RE = /^(?:cb|callback|done|next|fn|handler)$/i;

/**
 * Checker errors that mean the code is genuinely broken even without type information
 * (the checker runs with no lib, so "cannot find name" style errors are ignored).
 * 1155 const without initializer, 2300 duplicate identifier, 2393 duplicate function implementation,
 * 2448 block-scoped variable used before declaration, 2451 redeclared block-scoped variable,
 * 2588 assignment to a constant.
 */
const BREAKING_CHECKER_CODES = new Set([1155, 2300, 2393, 2448, 2451, 2588]);

function getLine(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(Math.max(0, pos)).line + 1;
}

function getLineSnippet(sf: ts.SourceFile, pos: number): string {
  const starts = sf.getLineStarts();
  const idx = getLine(sf, pos) - 1;
  return sf.text.slice(starts[idx], starts[idx + 1] ?? sf.text.length).trim();
}

function isStatementList(node: ts.Node | undefined): boolean {
  return (
    !!node &&
    (ts.isBlock(node) ||
      ts.isSourceFile(node) ||
      ts.isCaseClause(node) ||
      ts.isDefaultClause(node) ||
      ts.isModuleBlock(node))
  );
}

/** Widens a range to swallow its whole line(s) when nothing else shares them. */
function expandToWholeLines(text: string, start: number, end: number): { start: number; end: number } {
  let s = start;
  while (s > 0 && (text[s - 1] === ' ' || text[s - 1] === '\t')) s--;
  let e = end;
  while (e < text.length && (text[e] === ' ' || text[e] === '\t')) e++;
  const startsLine = s === 0 || text[s - 1] === '\n';
  const endsLine = e === text.length || text[e] === '\n' || text[e] === '\r';
  if (!startsLine || !endsLine) return { start, end };
  if (text[e] === '\r') e++;
  if (text[e] === '\n') e++;
  return { start: s, end: e };
}

function bindingIdentifiers(name: ts.BindingName, out: ts.Identifier[] = []): ts.Identifier[] {
  if (ts.isIdentifier(name)) {
    out.push(name);
  } else {
    for (const el of name.elements) {
      if (ts.isBindingElement(el)) bindingIdentifiers(el.name, out);
    }
  }
  return out;
}

/** True when the identifier reads/writes a variable (not a property name, label, or JSX attribute). */
function isReferenceIdentifier(id: ts.Identifier): boolean {
  const p = id.parent;
  if (!p) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === id) return false;
  if (ts.isQualifiedName(p) && p.right === id) return false;
  if (
    (ts.isPropertyAssignment(p) ||
      ts.isMethodDeclaration(p) ||
      ts.isPropertyDeclaration(p) ||
      ts.isPropertySignature(p) ||
      ts.isMethodSignature(p) ||
      ts.isGetAccessorDeclaration(p) ||
      ts.isSetAccessorDeclaration(p) ||
      ts.isEnumMember(p)) &&
    p.name === id
  ) {
    return false;
  }
  if (ts.isBindingElement(p) && p.propertyName === id) return false;
  if (ts.isJsxAttribute(p) && p.name === id) return false;
  if (ts.isLabeledStatement(p) && p.label === id) return false;
  if ((ts.isBreakStatement(p) || ts.isContinueStatement(p)) && p.label === id) return false;
  return true;
}

function enclosingScope(node: ts.Node): ts.Node {
  let cur: ts.Node | undefined = node.parent;
  while (cur && !ts.isSourceFile(cur) && !ts.isFunctionLike(cur)) cur = cur.parent;
  return cur ?? node.getSourceFile();
}

/** Expressions that can be dropped without losing a side effect. */
function isPureExpression(node: ts.Expression): boolean {
  if (
    ts.isIdentifier(node) ||
    ts.isStringLiteralLike(node) ||
    ts.isNumericLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    node.kind === ts.SyntaxKind.ThisKeyword
  ) {
    return true;
  }
  if (ts.isParenthesizedExpression(node)) return isPureExpression(node.expression);
  if (ts.isPropertyAccessExpression(node)) return isPureExpression(node.expression);
  if (ts.isElementAccessExpression(node)) {
    return isPureExpression(node.expression) && isPureExpression(node.argumentExpression);
  }
  if (ts.isTypeOfExpression(node)) return isPureExpression(node.expression);
  if (ts.isPrefixUnaryExpression(node)) {
    return (
      node.operator !== ts.SyntaxKind.PlusPlusToken &&
      node.operator !== ts.SyntaxKind.MinusMinusToken &&
      isPureExpression(node.operand)
    );
  }
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    const isAssignment = op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment;
    return !isAssignment && isPureExpression(node.left) && isPureExpression(node.right);
  }
  return false;
}

/** True when a function relies on its own this / arguments / super / new.target binding. */
function usesDynamicBinding(fn: ts.FunctionExpression): boolean {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (
      n.kind === ts.SyntaxKind.ThisKeyword ||
      n.kind === ts.SyntaxKind.SuperKeyword ||
      ts.isMetaProperty(n) ||
      (ts.isIdentifier(n) && n.text === 'arguments' && isReferenceIdentifier(n))
    ) {
      found = true;
      return;
    }
    // Non-arrow functions and classes rebind this/arguments themselves
    if (ts.isFunctionLike(n) && !ts.isArrowFunction(n)) return;
    if (ts.isClassLike(n)) return;
    ts.forEachChild(n, visit);
  };
  fn.parameters.forEach(visit);
  visit(fn.body);
  return found;
}

function flattenConcat(node: ts.Expression, out: ts.Expression[]): void {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    flattenConcat(node.left, out);
    flattenConcat(node.right, out);
  } else {
    out.push(node);
  }
}

type SqlPart = { kind: 'text'; text: string } | { kind: 'expr'; text: string };

function toSqlParts(root: ts.Expression, sf: ts.SourceFile): SqlPart[] {
  const operands: ts.Expression[] = [];
  flattenConcat(root, operands);
  const parts: SqlPart[] = [];
  for (const op of operands) {
    if (ts.isStringLiteralLike(op) || ts.isNumericLiteral(op)) {
      parts.push({ kind: 'text', text: op.text });
    } else if (ts.isTemplateExpression(op)) {
      parts.push({ kind: 'text', text: op.head.text });
      for (const span of op.templateSpans) {
        parts.push({ kind: 'expr', text: span.expression.getText(sf) });
        parts.push({ kind: 'text', text: span.literal.text });
      }
    } else {
      parts.push({ kind: 'expr', text: op.getText(sf) });
    }
  }
  return parts;
}

/**
 * Turns every dynamic piece of a concatenated SQL string into a numbered placeholder,
 * keeping all of the literal SQL text. Refuses when a placeholder could not legally stand in.
 */
function planParameterizedSql(
  input: SqlPart[]
): { sql: string; params: string[] } | { manual: string } {
  const parts = input.map((p) => ({ ...p }));
  let sql = '';
  const params: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.kind === 'text') {
      sql += part.text;
      continue;
    }
    const insideQuote = (sql.match(/'/g) || []).length % 2 === 1;
    if (insideQuote) {
      const next = parts[i + 1];
      if (sql.endsWith("'") && next && next.kind === 'text' && next.text.startsWith("'")) {
        sql = sql.slice(0, -1);
        next.text = next.text.slice(1);
      } else {
        return {
          manual:
            'A value is spliced into the middle of a quoted SQL string (e.g. a LIKE pattern); move the whole pattern into a bound parameter by hand.',
        };
      }
    }
    if (SQL_IDENTIFIER_SLOT_RE.test(sql)) {
      return {
        manual:
          'A table or column name is built dynamically; placeholders cannot bind identifiers, so validate it against an allow-list instead.',
      };
    }
    if (SQL_LIST_SLOT_RE.test(sql)) {
      return {
        manual: 'A dynamic IN (...) list needs one placeholder per value; expand it by hand.',
      };
    }
    params.push(part.text);
    sql += `$${params.length}`;
  }
  return { sql, params };
}

/**
 * Real TypeScript compiler diagnostics: every syntax error, plus the checker errors that
 * prove code is broken without needing type information.
 */
function collectCompilerDiagnostics(sourceFile: ts.SourceFile): CompilerDiagnostic[] {
  const host: ts.CompilerHost = {
    getSourceFile: (name) => (name.endsWith('specimen.tsx') ? sourceFile : undefined),
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => undefined,
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name.endsWith('specimen.tsx'),
    readFile: () => undefined,
  };
  const program = ts.createProgram(
    [SPECIMEN_FILE],
    {
      noLib: true,
      noResolve: true,
      noEmit: true,
      allowJs: true,
      types: [],
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.Preserve,
    },
    host
  );

  const raw: ts.Diagnostic[] = [...program.getSyntacticDiagnostics(sourceFile)];
  try {
    for (const d of program.getSemanticDiagnostics(sourceFile)) {
      if (BREAKING_CHECKER_CODES.has(d.code)) raw.push(d);
    }
  } catch {
    // The checker is best-effort on badly broken input; syntax errors are already collected.
  }

  const seen = new Set<string>();
  const diagnostics: CompilerDiagnostic[] = [];
  for (const d of raw) {
    const key = `${d.start ?? -1}:${d.code}`;
    if (seen.has(key)) continue;
    seen.add(key);
    diagnostics.push({
      line: d.start !== undefined ? getLine(sourceFile, d.start) : 1,
      code: d.code,
      message: ts.flattenDiagnosticMessageText(d.messageText, ' '),
      category: d.category === ts.DiagnosticCategory.Error ? 'error' : 'warning',
    });
  }
  return diagnostics;
}

/**
 * Parses source code with the Microsoft TypeScript compiler AST, runs compiler diagnostics,
 * and plans an offset-exact fix for every curse that can be fixed without changing behaviour.
 */
export function inspectAst(sourceCode: string): AstInspectionResult {
  const sourceFile = ts.createSourceFile(
    SPECIMEN_FILE,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );

  const diagnostics = collectCompilerDiagnostics(sourceFile);

  const reassignedVars = new Set<string>();
  const identifiersByName = new Map<string, ts.Identifier[]>();
  const hits: AstCurseHit[] = [];
  const functions: { id: string; label: string; line: number; endLine: number }[] = [];
  let cyclomaticComplexity = 1;

  const markAssignmentTarget = (target: ts.Node) => {
    if (ts.isIdentifier(target)) {
      reassignedVars.add(target.text);
    } else if (ts.isArrayLiteralExpression(target)) {
      target.elements.forEach(markAssignmentTarget);
    } else if (ts.isObjectLiteralExpression(target)) {
      target.properties.forEach((p) => {
        if (ts.isShorthandPropertyAssignment(p)) reassignedVars.add(p.name.text);
        else if (ts.isPropertyAssignment(p)) markAssignmentTarget(p.initializer);
        else if (ts.isSpreadAssignment(p)) markAssignmentTarget(p.expression);
      });
    } else if (ts.isSpreadElement(target) || ts.isParenthesizedExpression(target)) {
      markAssignmentTarget(target.expression);
    } else if (ts.isBinaryExpression(target)) {
      // default value inside a destructuring target: [a = 1] = arr
      markAssignmentTarget(target.left);
    }
  };

  // Pass 1: identifier index, variable reassignments, cyclomatic complexity, function definitions
  const scanPass1 = (node: ts.Node) => {
    if (ts.isIdentifier(node)) {
      const list = identifiersByName.get(node.text);
      if (list) list.push(node);
      else identifiersByName.set(node.text, [node]);
    }

    if (
      ts.isIfStatement(node) ||
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isWhileStatement(node) ||
      ts.isDoStatement(node) ||
      ts.isCaseClause(node) ||
      ts.isConditionalExpression(node) ||
      ts.isCatchClause(node)
    ) {
      cyclomaticComplexity += 1;
    } else if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    ) {
      cyclomaticComplexity += 1;
    }

    // Track reassignments for smart var -> const vs let
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      markAssignmentTarget(node.left);
    } else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      markAssignmentTarget(node.operand);
    } else if (
      (ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
      !ts.isVariableDeclarationList(node.initializer)
    ) {
      markAssignmentTarget(node.initializer);
    }

    // Collect named functions, classes, and methods for 2D SVG topology
    if (ts.isFunctionDeclaration(node) && node.name) {
      const line = getLine(sourceFile, node.getStart(sourceFile));
      const endLine = getLine(sourceFile, node.getEnd());
      functions.push({
        id: `fn-${node.name.text}-${line}`,
        label: `${node.name.text}()`,
        line,
        endLine,
      });
    } else if (ts.isClassDeclaration(node) && node.name) {
      const line = getLine(sourceFile, node.getStart(sourceFile));
      const endLine = getLine(sourceFile, node.getEnd());
      functions.push({
        id: `class-${node.name.text}-${line}`,
        label: `class ${node.name.text}`,
        line,
        endLine,
      });
    } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
      const line = getLine(sourceFile, node.getStart(sourceFile));
      const endLine = getLine(sourceFile, node.getEnd());
      functions.push({
        id: `method-${node.name.text}-${line}`,
        label: `.${node.name.text}()`,
        line,
        endLine,
      });
    }

    ts.forEachChild(node, scanPass1);
  };
  scanPass1(sourceFile);

  const pushHit = (curse: Curse, start: number, end: number, plan: FixPlan) => {
    if ('manual' in plan) {
      hits.push({ curse: { ...curse, manualReview: plan.manual }, start, end });
    } else {
      hits.push({ curse, start, end, fix: plan });
    }
  };

  // ── Scope helpers ──────────────────────────────────────────────────────────
  const scopeDeclCounts = new Map<ts.Node, Map<string, number>>();
  const declCountsFor = (scope: ts.Node): Map<string, number> => {
    const cached = scopeDeclCounts.get(scope);
    if (cached) return cached;
    const counts = new Map<string, number>();
    const bump = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
    if (ts.isFunctionLike(scope)) {
      scope.parameters.forEach((p) => bindingIdentifiers(p.name).forEach((i) => bump(i.text)));
    }
    const visit = (n: ts.Node) => {
      if (ts.isVariableDeclaration(n)) {
        bindingIdentifiers(n.name).forEach((i) => bump(i.text));
      } else if ((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) && n.name) {
        bump(n.name.text);
      }
      if (ts.isFunctionLike(n)) return; // nested functions own their declarations
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(scope, visit);
    scopeDeclCounts.set(scope, counts);
    return counts;
  };

  /** References to `name` inside `scope` that are not shadowed by a nested function's own declaration. */
  const referencesIn = (name: string, scope: ts.Node): ts.Identifier[] =>
    (identifiersByName.get(name) ?? []).filter((ref) => {
      const pos = ref.getStart(sourceFile);
      if (pos < scope.pos || pos >= scope.end) return false;
      if (!isReferenceIdentifier(ref)) return false;
      let cur: ts.Node | undefined = ref.parent;
      while (cur && cur !== scope) {
        if (ts.isFunctionLike(cur) && declCountsFor(cur).has(name)) return false;
        cur = cur.parent;
      }
      return true;
    });

  const planVarUpgrade = (
    list: ts.VariableDeclarationList
  ): { keyword: 'let' | 'const'; manual?: string } => {
    const holder = list.parent;
    const isLoopOf = ts.isForInStatement(holder) || ts.isForOfStatement(holder);
    const isLoop = isLoopOf || ts.isForStatement(holder);
    const names = new Set<string>();
    list.declarations.forEach((d) => bindingIdentifiers(d.name).forEach((i) => names.add(i.text)));
    const reassigned = [...names].some((n) => reassignedVars.has(n));
    const missingInit = !isLoopOf && list.declarations.some((d) => !d.initializer);
    const keyword = reassigned || missingInit ? 'let' : 'const';

    let region: ts.Node;
    if (isLoop) {
      region = holder;
    } else if (ts.isVariableStatement(holder) && isStatementList(holder.parent)) {
      const container = holder.parent;
      region =
        ts.isCaseClause(container) || ts.isDefaultClause(container) ? container.parent : container;
    } else {
      return {
        keyword,
        manual:
          'This var is the un-braced body of another statement, where let/const are not allowed; wrap it in a block first.',
      };
    }

    const scope = enclosingScope(list);
    const counts = declCountsFor(scope);
    for (const n of names) {
      if ((counts.get(n) ?? 0) > 1) {
        return {
          keyword,
          manual: `"${n}" is declared more than once in this scope; let/const cannot be redeclared, so merge the declarations by hand.`,
        };
      }
    }

    const regionStart = region.getStart(sourceFile);
    const regionEnd = region.getEnd();
    for (const decl of list.declarations) {
      const own = bindingIdentifiers(decl.name);
      for (const id of own) {
        for (const ref of referencesIn(id.text, scope)) {
          if (own.includes(ref)) continue;
          const pos = ref.getStart(sourceFile);
          if (pos < decl.getEnd()) {
            return {
              keyword,
              manual: `"${id.text}" is used before this declaration (line ${getLine(
                sourceFile,
                pos
              )}), which only works with var hoisting; move the declaration up first.`,
            };
          }
          if (pos < regionStart || pos >= regionEnd) {
            return {
              keyword,
              manual: `"${id.text}" is used outside the block it is declared in (line ${getLine(
                sourceFile,
                pos
              )}), which only works with var function scope; hoist the declaration first.`,
            };
          }
        }
      }
    }
    return { keyword };
  };

  /** Where to insert the bound-values array for a db call, or why it cannot be done. */
  const planDbCallBinding = (call: ts.CallExpression): { insertAt: number } | { manual: string } | null => {
    const callee = call.expression;
    const method = ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : ts.isIdentifier(callee)
      ? callee.text
      : '';
    if (!DB_METHODS.has(method)) return null;
    const second = call.arguments[1];
    const secondIsCallback =
      !!second &&
      (ts.isFunctionExpression(second) ||
        ts.isArrowFunction(second) ||
        (ts.isIdentifier(second) && CALLBACK_NAME_RE.test(second.text)));
    if (second && !secondIsCallback) {
      return {
        manual:
          'The db call already passes a second argument; merge the bound values into it by hand.',
      };
    }
    return { insertAt: call.arguments[0].getEnd() };
  };

  const planSqlFix = (node: ts.Expression, sql: string, params: string[]): FixPlan => {
    const label = 'Parameterized SQL query and bound its values at the db call site';
    const literal = JSON.stringify(sql);
    const binding = `, [${params.join(', ')}]`;
    const start = node.getStart(sourceFile);
    const end = node.getEnd();
    const parent = node.parent;

    if (ts.isCallExpression(parent) && parent.arguments[0] === node) {
      const site = planDbCallBinding(parent);
      if (!site) {
        return {
          manual:
            'This query is passed to a call that is not a recognised db method; bind the values where it is executed.',
        };
      }
      if ('manual' in site) return site;
      return { label, edits: [{ start, end, replacement: literal + binding }] };
    }

    if (ts.isVariableDeclaration(parent) && parent.initializer === node && ts.isIdentifier(parent.name)) {
      const varName = parent.name.text;
      if (reassignedVars.has(varName)) {
        return {
          manual: `"${varName}" is modified after it is built; parameterize the full query by hand.`,
        };
      }
      const edits: FixEdit[] = [{ start, end, replacement: literal }];
      for (const ref of referencesIn(varName, enclosingScope(node))) {
        const call = ref.parent;
        if (!ts.isCallExpression(call) || call.arguments[0] !== ref) continue;
        const site = planDbCallBinding(call);
        if (!site) continue;
        if ('manual' in site) return site;
        edits.push({ start: site.insertAt, end: site.insertAt, replacement: binding });
      }
      if (edits.length === 1) {
        return {
          manual: `No db.query/execute call using "${varName}" was found, so the values cannot be bound automatically.`,
        };
      }
      return { label, edits };
    }

    return { manual: 'Bind the values by hand where this query is executed.' };
  };

  // Track seen comment positions so we don't duplicate comment curses
  const seenCommentPos = new Set<number>();

  const checkComments = (pos: number) => {
    const leading = ts.getLeadingCommentRanges(sourceCode, pos) || [];
    for (const c of leading) {
      if (seenCommentPos.has(c.pos)) continue;
      seenCommentPos.add(c.pos);
      const commentText = sourceCode.slice(c.pos, c.end);
      if (/\/\/\s*(?:function|var|const|let|eval\(|}|\/\/)/.test(commentText)) {
        const line = getLine(sourceFile, c.pos);
        pushHit(
          {
            id: `zombie-commented-code-L${line}-${c.pos}`,
            ruleId: 'zombie-commented-code',
            title: 'Zombie Commented-Out Code',
            description:
              'Dead commented-out code rots over time and obscures incident root causes.',
            severity: 'LOW',
            category: 'DEAD_CODE',
            line,
            snippet: commentText.trim(),
            fixSummary: 'Purge dead commented block (preserved in git history).',
          },
          c.pos,
          c.end,
          {
            label: 'Purged zombie commented-out code',
            edits: [{ ...expandToWholeLines(sourceCode, c.pos, c.end), replacement: '' }],
          }
        );
      }
    }
  };

  // Pass 2: AST Curse Detection + fix planning
  const scanPass2 = (node: ts.Node) => {
    checkComments(node.getFullStart());

    // 1. var declarations
    if (
      ts.isVariableDeclarationList(node) &&
      (node.flags & ts.NodeFlags.BlockScoped) === 0
    ) {
      const start = node.getStart(sourceFile);
      const line = getLine(sourceFile, start);
      const plan = planVarUpgrade(node);
      pushHit(
        {
          id: `var-hoisting-leak-L${line}-${start}`,
          ruleId: 'var-hoisting-leak',
          title: 'Function-Scoped var Hoisting Leak',
          description:
            'var ignores block scope and hoists to the nearest function boundary, enabling subtle mutation bugs.',
          severity: 'MEDIUM',
          category: 'TYPE_SAFETY',
          line,
          snippet: getLineSnippet(sourceFile, start),
          fixSummary: `Upgrade var declaration to block-scoped ${plan.keyword}.`,
        },
        start,
        start + 3, // exact 'var' keyword span
        plan.manual
          ? { manual: plan.manual }
          : {
              label: `Upgraded var declarations to block-scoped ${plan.keyword}`,
              edits: [{ start, end: start + 3, replacement: plan.keyword }],
            }
      );
    }

    // 2. Hardcoded secrets in VariableDeclaration
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      SECRET_NAME_RE.test(node.name.text) &&
      node.initializer &&
      ts.isStringLiteralLike(node.initializer) &&
      node.initializer.text.length >= 6
    ) {
      const start = node.initializer.getStart(sourceFile);
      const end = node.initializer.getEnd();
      const line = getLine(sourceFile, start);
      pushHit(
        {
          id: `hardcoded-secret-L${line}-${start}`,
          ruleId: 'hardcoded-secret',
          title: 'Hardcoded Secret / API Credential',
          description:
            'Static credentials embedded in source code expose production infrastructure via git history and bundles.',
          severity: 'CRITICAL',
          category: 'SECURITY',
          line,
          snippet: getLineSnippet(sourceFile, start),
          fixSummary: `Load ${node.name.text} from process.env.${node.name.text} (and rotate the leaked value).`,
        },
        start,
        end,
        {
          label: 'Moved hardcoded secret to process.env',
          edits: [{ start, end, replacement: `process.env.${node.name.text} ?? ""` }],
        }
      );
    }

    // 3. eval(...) or new Function(...)
    const isEvalCall =
      ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'eval';
    const isNewFunction =
      ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function';
    if (isEvalCall || isNewFunction) {
      const start = node.getStart(sourceFile);
      const end = node.getEnd();
      const line = getLine(sourceFile, start);

      // Only the legacy JSON idiom eval("(" + data + ")") is safe to swap for JSON.parse
      let jsonExpr: string | null = null;
      if (isEvalCall && ts.isCallExpression(node) && node.arguments.length === 1) {
        const operands: ts.Expression[] = [];
        flattenConcat(node.arguments[0], operands);
        const first = operands[0];
        const last = operands[operands.length - 1];
        if (
          operands.length >= 3 &&
          ts.isStringLiteralLike(first) &&
          first.text.trim() === '(' &&
          ts.isStringLiteralLike(last) &&
          last.text.trim() === ')'
        ) {
          jsonExpr = sourceCode.slice(
            operands[1].getStart(sourceFile),
            operands[operands.length - 2].getEnd()
          );
        }
      }

      pushHit(
        {
          id: `no-eval-injection-L${line}-${start}`,
          ruleId: 'no-eval-injection',
          title: 'Arbitrary Code Execution (eval / Function)',
          description:
            'eval() compiles and runs untrusted strings in local lexical scope, creating an immediate RCE backdoor.',
          severity: 'CRITICAL',
          category: 'SECURITY',
          line,
          snippet: getLineSnippet(sourceFile, start),
          fixSummary: 'Replace eval() with safe JSON.parse().',
        },
        start,
        end,
        jsonExpr
          ? {
              label: 'Replaced eval() RCE vector with JSON.parse()',
              edits: [{ start, end, replacement: `JSON.parse(String(${jsonExpr}))` }],
            }
          : {
              manual:
                'This runs arbitrary code, not just JSON, so JSON.parse would change what it does; replace it with explicit logic by hand.',
            }
      );
    }

    // 4. SQL built by string concatenation or template interpolation
    const isConcatRoot =
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
      !(ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.PlusToken);
    const isTemplateRoot =
      ts.isTemplateExpression(node) &&
      !ts.isTaggedTemplateExpression(node.parent) &&
      !(ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.PlusToken);
    if (isConcatRoot || isTemplateRoot) {
      const sqlNode = node as ts.Expression;
      const parts = toSqlParts(sqlNode, sourceFile);
      const first = parts[0];
      if (
        first &&
        first.kind === 'text' &&
        SQL_PREFIX_RE.test(first.text) &&
        parts.some((p) => p.kind === 'expr')
      ) {
        const start = sqlNode.getStart(sourceFile);
        const end = sqlNode.getEnd();
        const line = getLine(sourceFile, start);
        const sqlPlan = planParameterizedSql(parts);
        const plan: FixPlan =
          'manual' in sqlPlan ? sqlPlan : planSqlFix(sqlNode, sqlPlan.sql, sqlPlan.params);
        pushHit(
          {
            id: `sql-string-concat-L${line}-${start}`,
            ruleId: 'sql-string-concat',
            title: 'SQL Injection via String Concatenation',
            description:
              'Concatenating dynamic variables directly into SQL text enables attackers to bypass authentication or dump tables.',
            severity: 'CRITICAL',
            category: 'SECURITY',
            line,
            snippet: getLineSnippet(sourceFile, start),
            fixSummary:
              'manual' in sqlPlan
                ? 'Parameterize the query and bind its values at the db call site.'
                : `Parameterize SQL ($1${
                    sqlPlan.params.length > 1 ? `…$${sqlPlan.params.length}` : ''
                  }) and bind [${sqlPlan.params.join(', ')}] at the db call site.`,
          },
          start,
          end,
          plan
        );
      }
    }

    // 5. DOM XSS sink: .innerHTML = <dynamic value>
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === 'innerHTML' &&
      !ts.isStringLiteralLike(node.right) // static markup is not an injection sink
    ) {
      const start = node.left.name.getStart(sourceFile);
      const end = node.left.name.getEnd();
      const line = getLine(sourceFile, start);
      pushHit(
        {
          id: `dom-xss-sink-L${line}-${start}`,
          ruleId: 'dom-xss-sink',
          title: 'DOM XSS Sink (.innerHTML)',
          description:
            'Assigning unescaped markup to .innerHTML executes injected event handlers and script payloads.',
          severity: 'HIGH',
          category: 'SECURITY',
          line,
          snippet: getLineSnippet(sourceFile, start),
          fixSummary: 'Replace .innerHTML with .textContent to safely escape text.',
        },
        start,
        end,
        {
          label: 'Replaced .innerHTML XSS sink with .textContent',
          edits: [{ start, end, replacement: 'textContent' }],
        }
      );
    }

    // 6. JSX dangerouslySetInnerHTML
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const attr = node.attributes.properties.find(
        (p): p is ts.JsxAttribute =>
          ts.isJsxAttribute(p) && ts.isIdentifier(p.name) && p.name.text === 'dangerouslySetInnerHTML'
      );
      if (attr) {
        const start = node.getStart(sourceFile);
        const end = node.getEnd();
        const line = getLine(sourceFile, start);

        let htmlExpr: string | null = null;
        const init = attr.initializer;
        if (init && ts.isJsxExpression(init) && init.expression && ts.isObjectLiteralExpression(init.expression)) {
          const prop = init.expression.properties.find(
            (p): p is ts.PropertyAssignment =>
              ts.isPropertyAssignment(p) &&
              (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) &&
              p.name.text === '__html'
          );
          if (prop) htmlExpr = prop.initializer.getText(sourceFile);
        }

        const label = 'Removed dangerouslySetInnerHTML XSS sink';
        let plan: FixPlan;
        if (!htmlExpr) {
          plan = {
            manual: 'The __html value is not written inline; render it as escaped text by hand.',
          };
        } else if (ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText(sourceFile);
          const others = node.attributes.properties
            .filter((p) => p !== attr)
            .map((p) => p.getText(sourceFile))
            .join(' ');
          plan = {
            label,
            edits: [
              {
                start,
                end,
                replacement: `<${tag}${others ? ` ${others}` : ''}>{String(${htmlExpr})}</${tag}>`,
              },
            ],
          };
        } else {
          const element = node.parent;
          const hasChildren =
            ts.isJsxElement(element) &&
            element.children.some((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces));
          plan = hasChildren
            ? { manual: 'This element also has children; decide by hand how the escaped text fits in.' }
            : {
                label,
                edits: [
                  { start: attr.getFullStart(), end: attr.getEnd(), replacement: '' },
                  { start: end, end, replacement: `{String(${htmlExpr})}` },
                ],
              };
        }

        pushHit(
          {
            id: `dom-xss-sink-L${line}-${start}`,
            ruleId: 'dom-xss-sink',
            title: 'React XSS Sink (dangerouslySetInnerHTML)',
            description:
              'Bypassing React automatic escaping via dangerouslySetInnerHTML exposes components to stored XSS.',
            severity: 'HIGH',
            category: 'SECURITY',
            line,
            snippet: getLineSnippet(sourceFile, start),
            fixSummary: 'Render escaped JSX text {String(...)} instead of raw HTML.',
          },
          start,
          end,
          plan
        );
      }
    }

    // 7. Loose equality (== / !=). `x == null` is the idiomatic null-or-undefined check and is left alone.
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken)
    ) {
      const isNullish = (e: ts.Expression) =>
        e.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(e) && e.text === 'undefined');
      if (!isNullish(node.left) && !isNullish(node.right)) {
        const start = node.operatorToken.getStart(sourceFile);
        const end = node.operatorToken.getEnd();
        const line = getLine(sourceFile, start);
        const replacement =
          node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ? '===' : '!==';
        pushHit(
          {
            id: `loose-equality-L${line}-${start}`,
            ruleId: 'loose-equality',
            title: 'Loose Equality Coercion (== / !=)',
            description:
              'Abstract equality triggers implicit JS type coercion (e.g. "" == 0), causing logic bypasses.',
            severity: 'MEDIUM',
            category: 'TYPE_SAFETY',
            line,
            snippet: getLineSnippet(sourceFile, start),
            fixSummary: `Enforce strict operator (${replacement}).`,
          },
          start,
          end,
          { label: 'Enforced strict equality (=== / !==)', edits: [{ start, end, replacement }] }
        );
      }
    }

    // 8. Deprecated React lifecycle methods
    if (
      ts.isMethodDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      /^(?:UNSAFE_)?(?:componentWillMount|componentWillReceiveProps)$/.test(node.name.text)
    ) {
      const start = node.name.getStart(sourceFile);
      const end = node.name.getEnd();
      const line = getLine(sourceFile, start);
      const isWillMount = node.name.text.endsWith('componentWillMount');
      const owner = node.parent;
      const hasDidMount =
        ts.isClassLike(owner) &&
        owner.members.some(
          (m) => m.name && ts.isIdentifier(m.name) && m.name.text === 'componentDidMount'
        );

      let plan: FixPlan;
      if (!isWillMount) {
        plan = {
          manual:
            'componentWillReceiveProps has no drop-in replacement; port its logic to componentDidUpdate(prevProps) or getDerivedStateFromProps by hand.',
        };
      } else if (hasDidMount) {
        plan = {
          manual:
            'This class already has componentDidMount; move this method body into it by hand.',
        };
      } else {
        plan = {
          label: `Migrated deprecated ${node.name.text} to componentDidMount`,
          edits: [{ start, end, replacement: 'componentDidMount' }],
        };
      }

      pushHit(
        {
          id: `unsafe-react-lifecycle-L${line}-${start}`,
          ruleId: 'unsafe-react-lifecycle',
          title: `Deprecated React Lifecycle (${node.name.text})`,
          description:
            'Legacy pre-commit lifecycle hooks fail under React Concurrent Mode and commonly leak intervals/subscriptions.',
          severity: 'HIGH',
          category: 'LEGACY_API',
          line,
          snippet: getLineSnippet(sourceFile, start),
          fixSummary: isWillMount
            ? 'Migrate to componentDidMount() or functional useEffect().'
            : 'Migrate to componentDidUpdate(prevProps) or getDerivedStateFromProps.',
        },
        start,
        end,
        plan
      );
    }

    // 9. Error-first callback pyramid
    if (
      ts.isFunctionExpression(node) &&
      ts.isCallExpression(node.parent) &&
      node.parameters.length > 0 &&
      ts.isIdentifier(node.parameters[0].name)
    ) {
      const firstParam = node.parameters[0].name.text;
      const isErrorFirst =
        /^(?:err|error)$/i.test(firstParam) ||
        /^[a-z]\w*(?:Err|Error)$/.test(firstParam) ||
        (firstParam === 'e' && node.parameters.length >= 2); // function(e) alone is usually a DOM event
      if (isErrorFirst) {
        const start = node.getStart(sourceFile);
        const end = node.body.getStart(sourceFile);
        const line = getLine(sourceFile, start);

        let plan: FixPlan;
        const ownName = node.name?.text;
        const callsItself =
          !!ownName &&
          (identifiersByName.get(ownName) ?? []).some(
            (id) => id !== node.name && id.pos >= node.body.pos && id.end <= node.body.end
          );
        if (node.asteriskToken) {
          plan = { manual: 'Generator callbacks cannot be arrow functions; convert by hand.' };
        } else if (usesDynamicBinding(node)) {
          plan = {
            manual:
              'This callback uses its own this/arguments, which an arrow function would rebind; convert by hand.',
          };
        } else if (callsItself) {
          plan = {
            manual: `This callback refers to itself by name ("${ownName}"), which an arrow function cannot do; convert by hand.`,
          };
        } else {
          const isAsync = !!node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
          const typeParams = node.typeParameters
            ? `<${sourceCode.slice(node.typeParameters.pos, node.typeParameters.end)}>`
            : '';
          const params = sourceCode.slice(node.parameters.pos, node.parameters.end).trim();
          const returnType = node.type ? `: ${node.type.getText(sourceFile)}` : '';
          plan = {
            label: 'Modernized legacy callback signature to arrow handler',
            edits: [
              {
                start,
                end,
                replacement: `${isAsync ? 'async ' : ''}${typeParams}(${params})${returnType} => `,
              },
            ],
          };
        }

        pushHit(
          {
            id: `callback-pyramid-L${line}-${start}`,
            ruleId: 'callback-pyramid',
            title: 'Legacy Error-First Callback Pyramid',
            description:
              'Nested error-first callbacks fragment exception handling and create brittle pyramidal control flow.',
            severity: 'HIGH',
            category: 'ASYNC',
            line,
            snippet: getLineSnippet(sourceFile, start),
            fixSummary: 'Convert legacy function(err, ...) callback to modern arrow / async flow.',
          },
          start,
          end,
          plan
        );
      }
    }

    // 10. Floating promise chain: a .then() statement with no rejection handler anywhere in its chain
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'then'
    ) {
      let handled = node.arguments.length >= 2;
      let hasOuterThen = false;
      let top: ts.CallExpression = node;
      for (;;) {
        const access = top.parent;
        if (!ts.isPropertyAccessExpression(access) || access.expression !== top) break;
        const call = access.parent;
        if (!ts.isCallExpression(call) || call.expression !== access) break;
        if (access.name.text === 'catch') handled = true;
        if (access.name.text === 'then') {
          hasOuterThen = true;
          if (call.arguments.length >= 2) handled = true;
        }
        top = call;
      }
      // Returned, awaited, or stored promises are the consumer's responsibility
      const isFloating = ts.isExpressionStatement(top.parent);
      if (!handled && !hasOuterThen && isFloating) {
        const start = node.getStart(sourceFile);
        const end = top.getEnd();
        const line = getLine(sourceFile, node.expression.name.getStart(sourceFile));
        pushHit(
          {
            id: `unhandled-promise-L${line}-${start}`,
            ruleId: 'unhandled-promise',
            title: 'Unhandled Promise Rejection (.then without .catch)',
            description:
              'Floating promise chains without rejection handlers trigger UnhandledPromiseRejection crashes.',
            severity: 'MEDIUM',
            category: 'ASYNC',
            line,
            snippet: getLineSnippet(sourceFile, node.expression.name.getStart(sourceFile)),
            fixSummary: 'Attach a .catch() rejection handler to the end of the chain.',
          },
          start,
          end,
          {
            label: 'Added rejection .catch() handler to promise chain',
            edits: [
              { start: end, end, replacement: `.catch((err: unknown) => { console.error(err); })` },
            ],
          }
        );
      }
    }

    // 11. Stray console.log
    if (
      ts.isExpressionStatement(node) &&
      ts.isCallExpression(node.expression) &&
      ts.isPropertyAccessExpression(node.expression.expression) &&
      ts.isIdentifier(node.expression.expression.expression) &&
      node.expression.expression.expression.text === 'console' &&
      node.expression.expression.name.text === 'log'
    ) {
      const stmtStart = node.getStart(sourceFile);
      const line = getLine(sourceFile, stmtStart);

      // If the log is all a side-effect-free `if` does, the whole `if` goes with it.
      let target: ts.Statement = node;
      for (;;) {
        let holder: ts.Statement = target;
        const block = target.parent;
        if (ts.isBlock(block) && block.statements.length === 1) {
          const inner = sourceCode.slice(block.getStart(sourceFile) + 1, block.getEnd() - 1);
          const around = inner.replace(sourceCode.slice(target.getStart(sourceFile), target.getEnd()), '');
          if (around.trim() === '') holder = block; // no comments sharing the block
        }
        const maybeIf = holder.parent;
        if (
          ts.isIfStatement(maybeIf) &&
          maybeIf.thenStatement === holder &&
          !maybeIf.elseStatement &&
          isPureExpression(maybeIf.expression)
        ) {
          target = maybeIf;
          continue;
        }
        break;
      }

      const start = target.getStart(sourceFile);
      const end = target.getEnd();
      // In a statement list the statement can simply be deleted; anywhere else (e.g. the un-braced
      // body of an if/for) deleting it would make the *next* statement the body, so leave `{}`.
      const edit: FixEdit = isStatementList(target.parent)
        ? { ...expandToWholeLines(sourceCode, start, end), replacement: '' }
        : { start, end, replacement: '{}' };

      pushHit(
        {
          id: `console-ghost-L${line}-${stmtStart}`,
          ruleId: 'console-ghost',
          title: 'Production Console Ghost (console.log)',
          description:
            'Unstructured console.log statements leak internal payloads in production telemetry.',
          severity: 'LOW',
          category: 'DEAD_CODE',
          line,
          snippet: getLineSnippet(sourceFile, stmtStart),
          fixSummary: 'Purge stray debug log statement.',
        },
        start,
        end,
        { label: 'Exorcised stray console.log telemetry', edits: [edit] }
      );
    }

    ts.forEachChild(node, scanPass2);
  };

  scanPass2(sourceFile);
  // Also check end-of-file trailing comments (like zombie functions at bottom)
  checkComments(sourceCode.length);

  return {
    sourceFile,
    hits,
    reassignedVars,
    diagnostics,
    cyclomaticComplexity,
    functions,
  };
}

const SEVERITY_WEIGHT: Record<CurseSeverity, number> = {
  CRITICAL: 22,
  HIGH: 14,
  MEDIUM: 8,
  LOW: 4,
};

/**
 * Full AST-powered autopsy report including compiler diagnostics, vitality score,
 * interactive 2D SVG topology graph, and Kiro policy hook telemetry.
 */
export function analyzeCodeAutopsy(sourceCode: string): AutopsyReport {
  return buildAutopsyReport(inspectAst(sourceCode), sourceCode);
}

/** Builds the report from an inspection that has already been run (avoids re-parsing). */
export function buildAutopsyReport(
  inspection: AstInspectionResult,
  sourceCode: string
): AutopsyReport {
  const curses = inspection.hits.map((h) => h.curse);
  const lines = sourceCode.split(/\r?\n/);

  const diagPenalty = inspection.diagnostics.filter((d) => d.category === 'error').length * 18;
  const cursePenalty = curses.reduce((acc, c) => acc + SEVERITY_WEIGHT[c.severity], 0);
  const vitalityScore = Math.max(0, Math.min(100, 100 - cursePenalty - diagPenalty));

  const { nodes, edges } = buildTopologyGraph(inspection.functions, curses);

  const hasRule = (id: string) => curses.some((c) => c.ruleId === id);
  const hasErrors = inspection.diagnostics.some((d) => d.category === 'error');

  const policies: PolicyCheck[] = [
    {
      id: 'zero-eval-policy',
      label: 'zero-eval-policy',
      passed: !hasRule('no-eval-injection'),
      detail: hasRule('no-eval-injection')
        ? 'Blocked: eval() / Function() AST node detected'
        : 'Verified: Zero arbitrary code execution',
    },
    {
      id: 'sql-parameterization',
      label: 'sql-parameterization',
      passed: !hasRule('sql-string-concat'),
      detail: hasRule('sql-string-concat')
        ? 'Blocked: Unescaped SQL binary concatenation'
        : 'Verified: Parameterized query safety',
    },
    {
      id: 'xss-sink-shield',
      label: 'xss-sink-shield',
      passed: !hasRule('dom-xss-sink'),
      detail: hasRule('dom-xss-sink')
        ? 'Blocked: Raw HTML sink exposed'
        : 'Verified: DOM sinks sanitized',
    },
    {
      id: 'strict-equality-guard',
      label: 'strict-equality-guard',
      passed: !hasRule('loose-equality') && !hasRule('var-hoisting-leak'),
      detail:
        hasRule('loose-equality') || hasRule('var-hoisting-leak')
          ? 'Warning: var hoisting or == coercion present'
          : 'Verified: Block-scoped & strict equality',
    },
    {
      id: 'modern-async-flow',
      label: 'modern-async-flow',
      passed: !hasRule('callback-pyramid') && !hasRule('unhandled-promise') && !hasErrors,
      detail: hasErrors
        ? 'Blocked: TypeScript compiler syntax errors detected'
        : hasRule('callback-pyramid') || hasRule('unhandled-promise')
        ? 'Warning: Legacy callback / unhandled promise'
        : 'Verified: Clean async flow & valid TS syntax',
    },
  ];

  const estimatedDebtHours = Number(
    (curses.length * 0.75 + inspection.cyclomaticComplexity * 0.2).toFixed(1)
  );

  return {
    vitalityScore,
    cyclomaticComplexity: inspection.cyclomaticComplexity,
    lineCount: lines.length,
    curses,
    diagnostics: inspection.diagnostics,
    nodes,
    edges,
    policies,
    estimatedDebtHours,
  };
}

function buildTopologyGraph(
  functions: { id: string; label: string; line: number; endLine: number }[],
  curses: Curse[]
): { nodes: GraphNode2D[]; edges: GraphEdge2D[] } {
  const nodes: GraphNode2D[] = [];
  const edges: GraphEdge2D[] = [];

  nodes.push({
    id: 'entry-module',
    label: 'Module Entry',
    kind: 'ENTRY',
    line: 1,
    x: 82,
    y: 135,
  });

  const fnNodes =
    functions.length > 0
      ? functions.slice(0, 4)
      : [{ id: 'fn-main', label: 'moduleScope()', line: 1, endLine: 9999 }];

  fnNodes.forEach((fn, idx) => {
    const yPos = 60 + idx * 62;
    nodes.push({
      id: fn.id,
      label: fn.label,
      kind: 'FUNCTION',
      line: fn.line,
      x: 270,
      y: yPos,
    });
    edges.push({
      id: `e-entry-${fn.id}`,
      from: 'entry-module',
      to: fn.id,
      tainted: curses.some(
        (c) => c.line >= fn.line && c.line <= fn.endLine && c.severity === 'CRITICAL'
      ),
    });
  });

  // Prioritize CRITICAL & HIGH curses in the topology graph
  const severityRank: Record<CurseSeverity, number> = {
    CRITICAL: 0,
    HIGH: 1,
    MEDIUM: 2,
    LOW: 3,
  };
  const prioritizedCurses = [...curses]
    .sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || a.line - b.line)
    .slice(0, 5);

  if (prioritizedCurses.length === 0) {
    nodes.push({
      id: 'clean-vessel',
      label: 'Clean: no curses',
      kind: 'SINK',
      line: 1,
      x: 495,
      y: 135,
    });
    fnNodes.forEach((fn) => {
      edges.push({
        id: `e-${fn.id}-clean`,
        from: fn.id,
        to: 'clean-vessel',
        tainted: false,
      });
    });
  } else {
    prioritizedCurses.forEach((curse, idx) => {
      const yPos = 42 + idx * 52;
      const curseNodeId = `curse-${curse.id}`;
      nodes.push({
        id: curseNodeId,
        label: `L${curse.line}: ${curse.ruleId}`,
        kind: 'CURSE',
        line: curse.line,
        severity: curse.severity,
        x: 495,
        y: yPos,
      });

      // Match innermost enclosing function/method; fallback to Module Entry if top-level
      const matchingFns = fnNodes.filter((fn) => curse.line >= fn.line && curse.line <= fn.endLine);
      const parentId =
        matchingFns.length > 0 ? matchingFns[matchingFns.length - 1].id : 'entry-module';
      edges.push({
        id: `e-${parentId}-${curseNodeId}`,
        from: parentId,
        to: curseNodeId,
        tainted: curse.severity === 'CRITICAL' || curse.severity === 'HIGH',
      });
    });
  }

  return { nodes, edges };
}
