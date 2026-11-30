# Requirements Document: DeadCode Necromancer

## Introduction
DeadCode Necromancer transforms decaying, bug-ridden legacy code into clean, production-grade TypeScript through automated static autopsy, interactive 2D SVG dependency topology, and surgical patch resurrection.

## Requirements

### Requirement 1: Real-Time Curse Autopsy Scanner
- WHEN the user pastes code or selects a haunted legacy preset, THE SYSTEM SHALL scan the source line-by-line for security, concurrency, type-safety, and dead-code curses.
- THE SYSTEM SHALL compute a deterministic Vitality Score (0–100%), Cyclomatic Complexity, and Curse Density.

### Requirement 2: Interactive 2D SVG Call & Taint Topology
- WHEN an autopsy completes, THE SYSTEM SHALL render a crisp 2D SVG topology graph of functions, data sources, and cursed sinks.
- WHEN the user clicks any node in the SVG graph, THE SYSTEM SHALL highlight and scroll to the corresponding line in the code editor.

### Requirement 3: Surgical Resurrection & Live Diff View
- WHEN the user clicks "Resurrect code" or fixes an individual curse, THE SYSTEM SHALL apply deterministic AST patches to modernize the code (`var` → `let`/`const`, `==` → `===`, parameterized SQL, arrow callbacks, XSS sanitization).
- THE SYSTEM SHALL provide a side-by-side view and a line-by-line Diff View comparing the original dead code and resurrected output, with changed lines highlighted.
- THE SYSTEM SHALL let the user download the current code and a git-compatible `.patch` that names the user's own file.

### Requirement 4: Kiro Spec & Hook Compliance Telemetry
- THE SYSTEM SHALL evaluate resurrected code against `.kiro/` policy hooks (`zero-eval-policy`, `strict-equality-guard`, `sql-parameterization`, `xss-sink-shield`, `modern-async-flow`) and display real-time pass/fail status.
- THE SYSTEM SHALL show the vitality score on an ECG-style trace that is flat below 15% and beats more strongly as the score rises.

### Requirement 5: Never Change What the Code Does
- IF a fix could change runtime behaviour, THEN THE SYSTEM SHALL NOT apply it and SHALL mark the curse "Manual review" with the specific reason.
- WHEN removing a `console.log`, THE SYSTEM SHALL keep neighbouring comments and SHALL NOT cause any other statement to become the body of an `if` or loop.
- WHEN parameterizing SQL, THE SYSTEM SHALL keep all literal SQL text, bind every dynamic value in order, and add the values only to recognised database calls that execute that query.
- IF a SQL value is a table or column name, sits inside a quoted pattern, feeds an `IN (...)` list, or has no recognised call site, THEN THE SYSTEM SHALL require manual review.
- IF a callback uses `this`, `arguments`, `super`, is a generator, or refers to itself by name, THEN THE SYSTEM SHALL NOT convert it to an arrow function.
- IF a `var` is redeclared, used before its declaration, used outside its block or loop, or is an un-braced statement body, THEN THE SYSTEM SHALL leave it as `var`.
- THE SYSTEM SHALL replace `eval` with `JSON.parse` only for the `eval("(" + data + ")")` idiom, SHALL NOT rename `componentWillReceiveProps`, and SHALL NOT create a duplicate `componentDidMount`.
- THE SYSTEM SHALL NOT report `x == null`, static `innerHTML` markup, a lone `function(e)` event handler, or a `// TODO:` comment as a curse.

### Requirement 6: Compiler Guard
- THE SYSTEM SHALL report every TypeScript syntax error, plus checker errors that prove code is broken without type information (uninitialized `const`, duplicate declaration, use before declaration, assignment to a constant).
- WHEN a set of fixes would introduce a compiler error that the original did not have, THE SYSTEM SHALL re-apply the fixes rule by rule and keep only the rules that compile.
- WHEN already-resurrected code is resurrected again, THE SYSTEM SHALL change nothing.
