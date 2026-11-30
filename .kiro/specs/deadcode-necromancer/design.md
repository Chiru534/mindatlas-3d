# Design Document: DeadCode Necromancer

This document describes the system as it is built. It was written after the fact to record the
design and to guide further work; it is not a generated artifact.

## Overview

A single-page React app with no backend. The TypeScript compiler runs in the browser, parses one
file, and drives everything else: the curse list, the diagram, the vitality score, the fixes and
the diff.

```
 specimen (preset / upload / GitHub URL / typing)
        │
        ▼
 curseAnalyzer.inspectAst ──► hits[] ── each: curse + fix edits | manualReview reason
        │                      diagnostics[] (syntax + breaking checker errors)
        ▼
 curseAnalyzer.buildAutopsyReport ──► vitality, complexity, graph nodes/edges, Kiro policies
        │
        ├──► TopBar + VitalityMonitor      (score, ECG trace, actions)
        ├──► CodeAutopsyEditor             (source, side-by-side, diff, compiler footer)
        ├──► AutopsyGraph2D                (function → curse diagram)
        └──► CurseInspectorPanel           (curse cards, severity filter, policy checks)

 "Resurrect code" / "Fix"
        │
        ▼
 resurrectionEngine.resurrectCode ──► apply edits ──► compiler guard ──► diff + .patch
```

## Components

| Component | File | Responsibility |
| --- | --- | --- |
| App | `src/App.tsx` | Owns all state: code, original code, view mode, applied fixes, AI config |
| TopBar | `src/components/TopBar.tsx` | Specimen source, engine choice, exports, resurrect action, modals |
| VitalityMonitor | `src/components/VitalityMonitor.tsx` | ECG trace and score; flat below 15, stronger beat as the score rises |
| CodeAutopsyEditor | `src/components/CodeAutopsyEditor.tsx` | Editable source with curse gutter, side-by-side view, unified diff, drag-and-drop |
| AutopsyGraph2D | `src/components/AutopsyGraph2D.tsx` | SVG diagram; selecting a node jumps to its line |
| CurseInspectorPanel | `src/components/CurseInspectorPanel.tsx` | Metrics, curse cards sorted worst-first, severity filter, manual-review notes, Kiro policies |

## Services

### `curseAnalyzer.ts`

- `inspectAst(source)` parses once and makes two passes over the tree.
  - Pass 1 builds an index of identifiers by name, records which names are reassigned
    (including destructuring targets and loop variables), counts branches for cyclomatic
    complexity, and collects functions, classes and methods for the diagram.
  - Pass 2 detects curses. For each one it calls a planner that returns either
    `{ label, edits }` or `{ manual }`.
- `buildAutopsyReport(inspection, source)` turns an inspection into the UI report without
  parsing again. `analyzeCodeAutopsy(source)` is the convenience wrapper.
- Diagnostics come from a `ts.Program` built over the already-parsed file with `noLib`. Syntax
  errors are always reported. Checker errors are reported only for codes that prove breakage
  without type information: 1155, 2300, 2393, 2448, 2451, 2588.

### `resurrectionEngine.ts`

- Collects the `fix.edits` of every hit (or of one rule), tagged with its rule id.
- `applyEdits` drops an edit that sits inside a larger one, sorts right to left, skips partial
  overlaps, and restores the original end-of-file newline.
- Compiler guard: if the result has an error the original did not, edits are re-applied one rule
  at a time against the original source and only rules that still compile are kept.
- `computeLineDiff` (LCS) and `buildUnifiedPatch` produce the diff and the `.patch` text.

### `aiNecromancer.ts`

Optional. Sends the file and curse list to Gemini or OpenAI with the user's own key, then runs
the same analysis on the reply. Never used unless a key is entered.

## Data model (`src/types/necromancer.ts`)

- `Curse`: id, ruleId, title, description, severity, category, line, snippet, fixSummary, and an
  optional `manualReview` reason.
- `AstCurseHit` (analyzer-internal): `curse`, source range, optional `fix: { label, edits[] }`.
- `AutopsyReport`: vitality, complexity, line count, curses, diagnostics, graph nodes and edges,
  policies, estimated cleanup hours.
- `ResurrectionResult`: resurrected code, applied fixes, skipped fixes, diff lines, unified
  patch, before and after reports.

## Key design decisions

1. **The analyzer plans the fix; the engine only applies it.** Deciding whether a rewrite is
   safe needs the syntax tree and scope information the analyzer already has. Keeping the
   decision there means the engine has no rule-specific code and the UI can show "Manual
   review" before the user clicks anything.
2. **Refuse instead of guess.** A fix that might change behaviour is not emitted. This lowers
   the number of automatic fixes on real code and is the point of the tool.
3. **Edits are character ranges from AST nodes.** No whole-file regex passes, so unrelated lines
   are never touched.
4. **Scope analysis without a type checker.** `var` safety is decided from declaration counts
   per function scope and reference positions, skipping references shadowed by a nested
   function. It is deliberately conservative: when unsure, it asks for manual review.
5. **Rule-by-rule rollback.** The guard is a second line of defence, so one bad rule cannot
   block the fixes from the others.
6. **Theme from one place.** Tailwind's `slate`, `emerald`, `rose` and `violet` scales are
   redefined in `tailwind.config.js`, so components use ordinary class names.

## Error handling

- Unparseable input still produces a report; syntax errors appear under the editor.
- A checker crash on badly broken input is caught; syntax diagnostics are still returned.
- GitHub import and AI failures surface as dismissible messages and leave the code untouched.

## Testing strategy

Vitest, 41 tests in `src/services/`. Every safety rule in Requirement 5 has a test showing the
input is left unchanged and flagged, alongside tests for the fixes that are applied. Two
property-style tests run over all built-in specimens: resurrection never introduces a compiler
error, and resurrecting twice equals resurrecting once.

## Known limits

- One file at a time; no cross-file or type-aware analysis.
- The TypeScript compiler (about 1 MB compressed) loads with the page.
- Analysis runs on the main thread on every edit.
- SQL placeholders are PostgreSQL style (`$1`).
