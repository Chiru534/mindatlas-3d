# Implementation Plan: DeadCode Necromancer

Tasks 1 to 7 are complete and are recorded here against the requirements they satisfy. Task 8
onward is future work that is not started; none of it changes the existing interface or
features.

- [x] 1. Curse autopsy engine
  - [x] 1.1 Parse the specimen with the TypeScript compiler and collect compiler diagnostics
  - [x] 1.2 Detect the eleven curse rules from AST nodes, never from raw text
  - [x] 1.3 Compute vitality score, cyclomatic complexity and estimated cleanup time
  - _Requirements: 1_

- [x] 2. Curse map
  - [x] 2.1 Build graph nodes and edges from functions and their curses
  - [x] 2.2 Render the SVG diagram; selecting a node jumps to its line
  - _Requirements: 2_

- [x] 3. Resurrection and diff
  - [x] 3.1 Apply offset-exact edits right to left; resolve nested and overlapping edits
  - [x] 3.2 Line diff, side-by-side view with changed-line highlighting, unified diff view
  - [x] 3.3 Download the code and a `.patch` that names the user's file
  - [x] 3.4 Fix a single rule from its curse card
  - _Requirements: 3_

- [x] 4. Specimen sources
  - [x] 4.1 Four built-in legacy specimens
  - [x] 4.2 File upload and drag-and-drop
  - [x] 4.3 Import from a GitHub blob or raw URL
  - _Requirements: 1_

- [x] 5. Behaviour-preserving fixes
  - [x] 5.1 Move fix planning into the analyzer; each hit carries edits or a manual-review reason
  - [x] 5.2 `console.log` removal that keeps comments and never re-parents the next statement
  - [x] 5.3 SQL parameterization that keeps all text, binds every value, and only edits db calls
  - [x] 5.4 Callback conversion that respects `this`, `arguments`, `async` and self-reference
  - [x] 5.5 Scope-aware `var` upgrade (redeclaration, hoisting, block escape, missing initializer)
  - [x] 5.6 Narrow `eval` and React lifecycle fixes to the cases that are safe
  - [x] 5.7 Show "Manual review" on curse cards in place of the Fix button
  - _Requirements: 5_

- [x] 6. Compiler guard
  - [x] 6.1 Report breaking checker errors in addition to syntax errors
  - [x] 6.2 Roll back, rule by rule, any fix that introduces a compiler error
  - [x] 6.3 Regression tests: one per safety rule, plus no-new-errors and idempotence over all specimens
  - _Requirements: 6_

- [x] 7. Vital signs and Kiro policies
  - [x] 7.1 ECG vitality monitor and resurrection flash, both honouring reduced motion
  - [x] 7.2 Policy checks mirroring `.kiro/hooks/resurrection-validator.json`
  - [x] 7.3 Optional bring-your-own-key AI rewrite, checked by the same analysis
  - _Requirements: 4_

## Future work (not started)

- [ ] 8. Load the TypeScript compiler on demand
  - [ ] 8.1 Move `curseAnalyzer` and `resurrectionEngine` behind a dynamic `import()`
  - [ ] 8.2 Show a loading state for the score, curse list and diagram until it resolves
  - [ ] 8.3 Show an error with a retry action if the chunk fails to load

- [ ] 9. Keep typing smooth on large files
  - [ ] 9.1 Debounce analysis by 200 ms after the last keystroke
  - [ ] 9.2 Run analysis in a Web Worker and discard stale results

- [ ] 10. AI suggestions for manual-review curses only
  - [ ] 10.1 Send one flagged snippet and its reason, not the whole file
  - [ ] 10.2 Show the suggestion as a diff the user accepts or rejects

- [ ] 11. Choose the SQL placeholder style (`$1` or `?`)
