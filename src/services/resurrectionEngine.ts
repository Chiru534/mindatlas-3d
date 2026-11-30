import { CompilerDiagnostic, DiffLine, ResurrectionResult } from '../types/necromancer';
import { buildAutopsyReport, inspectAst } from './curseAnalyzer';

interface TextEdit {
  start: number;
  end: number;
  replacement: string;
  label: string;
  ruleId: string;
}

function errorCountsByCode(diagnostics: CompilerDiagnostic[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const d of diagnostics) {
    if (d.category !== 'error') continue;
    counts.set(d.code, (counts.get(d.code) ?? 0) + 1);
  }
  return counts;
}

/** True when `after` contains a compiler error that `before` did not already have. */
function introducesErrors(before: CompilerDiagnostic[], after: CompilerDiagnostic[]): boolean {
  const baseline = errorCountsByCode(before);
  for (const [code, count] of errorCountsByCode(after)) {
    if (count > (baseline.get(code) ?? 0)) return true;
  }
  return false;
}

/**
 * Applies edits right-to-left so earlier offsets stay valid. An edit that sits inside a larger
 * edit is dropped in favour of the larger one; partially overlapping edits are skipped.
 */
function applyEdits(sourceCode: string, edits: TextEdit[]): { code: string; labels: string[] } {
  if (edits.length === 0) return { code: sourceCode, labels: [] };

  const surviving = edits.filter(
    (inner) =>
      !edits.some((outer) => {
        if (outer === inner || outer.end === outer.start) return false;
        if (inner.start === inner.end) return outer.start < inner.start && inner.start < outer.end;
        const sameRange = outer.start === inner.start && outer.end === inner.end;
        return !sameRange && outer.start <= inner.start && inner.end <= outer.end;
      })
  );
  surviving.sort((a, b) => b.start - a.start || b.end - a.end);

  let code = sourceCode;
  let lastStart = Infinity;
  let touchedFileStart = false;
  const labels = new Set<string>();
  for (const edit of surviving) {
    if (edit.end > lastStart) continue;
    code = code.slice(0, edit.start) + edit.replacement + code.slice(edit.end);
    lastStart = edit.start;
    labels.add(edit.label);
    if (edit.start === 0 && edit.replacement === '') touchedFileStart = true;
  }

  // Deleting the first or last lines can leave stray blank lines at the file edges; keep the
  // original end-of-file newline style and leave everything in between untouched.
  if (touchedFileStart) code = code.replace(/^(?:[ \t]*\r?\n)+/, '');
  const originalEnding = /\r?\n$/.exec(sourceCode)?.[0] ?? '';
  code = code.replace(/\s+$/, '') + originalEnding;

  return { code, labels: Array.from(labels) };
}

/**
 * Applies the behaviour-preserving, AST-offset fixes planned by the analyzer (codemod style).
 * Curses flagged for manual review are left untouched, and any rule whose fix would introduce
 * a compiler error is reverted before the result is returned.
 */
export function resurrectCode(
  sourceCode: string,
  targetRuleId?: string,
  fileName = 'specimen.ts'
): ResurrectionResult {
  const inspection = inspectAst(sourceCode);
  const beforeReport = buildAutopsyReport(inspection, sourceCode);

  const edits: TextEdit[] = [];
  const skippedFixes: string[] = [];
  for (const hit of inspection.hits) {
    const { curse, fix } = hit;
    if (targetRuleId && targetRuleId !== curse.ruleId) continue;
    if (!fix) {
      skippedFixes.push(
        `Line ${curse.line}, ${curse.title}: ${curse.manualReview ?? 'needs manual review'}`
      );
      continue;
    }
    for (const e of fix.edits) {
      edits.push({ ...e, label: fix.label, ruleId: curse.ruleId });
    }
  }

  let applied = applyEdits(sourceCode, edits);
  let afterInspection = inspectAst(applied.code);

  // Compiler guard: if the combined result has a new error, re-apply rule by rule and keep
  // only the rules that leave the code compiling.
  if (introducesErrors(inspection.diagnostics, afterInspection.diagnostics)) {
    const ruleIds = Array.from(new Set(edits.map((e) => e.ruleId)));
    const accepted = new Set<string>();
    applied = { code: sourceCode, labels: [] };
    afterInspection = inspection;
    for (const ruleId of ruleIds) {
      const candidate = applyEdits(
        sourceCode,
        edits.filter((e) => accepted.has(e.ruleId) || e.ruleId === ruleId)
      );
      const candidateInspection = inspectAst(candidate.code);
      if (introducesErrors(inspection.diagnostics, candidateInspection.diagnostics)) {
        skippedFixes.push(`${ruleId}: fix reverted because it would introduce a compiler error`);
        continue;
      }
      accepted.add(ruleId);
      applied = candidate;
      afterInspection = candidateInspection;
    }
  }

  const resurrectedCode = applied.code;
  const afterReport = buildAutopsyReport(afterInspection, resurrectedCode);
  const diffLines = computeLineDiff(sourceCode, resurrectedCode);
  const unifiedPatch = buildUnifiedPatch(diffLines, fileName);

  return {
    resurrectedCode,
    appliedFixes: applied.labels,
    skippedFixes,
    diffLines,
    unifiedPatch,
    mode: 'local-ast',
    beforeReport,
    afterReport,
  };
}

/**
 * Generates a standard git-compatible unified diff patch.
 */
export function buildUnifiedPatch(diffLines: DiffLine[], fileName = 'specimen.ts'): string {
  const header = `--- a/${fileName}\n+++ b/${fileName}\n@@ -1,${
    diffLines.filter((d) => d.type !== 'added').length
  } +1,${diffLines.filter((d) => d.type !== 'removed').length} @@`;
  const body = diffLines
    .map((d) => {
      const prefix = d.type === 'added' ? '+' : d.type === 'removed' ? '-' : ' ';
      return `${prefix}${d.content}`;
    })
    .join('\n');
  return `${header}\n${body}\n`;
}

/**
 * Computes a clean line-by-line diff using Longest Common Subsequence (LCS).
 */
export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const oldLines = oldText.split(/\r?\n/);
  const newLines = newText.split(/\r?\n/);
  const m = oldLines.length;
  const n = newLines.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldNum = 1;
  let newNum = 1;

  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      result.push({
        type: 'unchanged',
        oldLineNum: oldNum++,
        newLineNum: newNum++,
        content: oldLines[i],
      });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({
        type: 'removed',
        oldLineNum: oldNum++,
        newLineNum: null,
        content: oldLines[i],
      });
      i++;
    } else {
      result.push({
        type: 'added',
        oldLineNum: null,
        newLineNum: newNum++,
        content: newLines[j],
      });
      j++;
    }
  }

  while (i < m) {
    result.push({
      type: 'removed',
      oldLineNum: oldNum++,
      newLineNum: null,
      content: oldLines[i++],
    });
  }

  while (j < n) {
    result.push({
      type: 'added',
      oldLineNum: null,
      newLineNum: newNum++,
      content: newLines[j++],
    });
  }

  return result;
}
