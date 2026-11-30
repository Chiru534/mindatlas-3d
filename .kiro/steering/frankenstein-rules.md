# DeadCode Necromancer — Kiro Steering Rules (Resurrection & Frankenstein Track)

## Project Identity
DeadCode Necromancer is an ultra-crisp 2D static-analysis and surgical code resurrection studio built for the Kiroween Hackathon:
1. **Static Curse Scanner (TypeScript AST/Pattern Engine):** Diagnoses security vulnerabilities (`eval`, SQL injection, XSS), concurrency anti-patterns (callback hell, unhandled promises), and dead/deprecated code.
2. **Interactive 2D SVG Autopsy Topology:** Visualizes function call flows, tainted data sinks, and curse hotspots in a sharp 2D SVG diagram with zero 3D bloat.
3. **Surgical Resurrection Engine & Diff Viewer:** Transforms decaying legacy code into strict, modern TypeScript/async-await with line-by-line diff verification.
4. **Procedural Web Audio Telemetry:** Subtle, zero-asset `AudioContext` sound cues for scan ticks, curse alerts, and resurrection completion.

## Mandatory Coding Standards
- **Strict TypeScript:** Zero `any` types. All curse definitions, autopsy reports, graph nodes, and patches live in `src/types/necromancer.ts`.
- **Zero 3D / Three.js Bloat:** All visualizations must use crisp 2D React + Tailwind + SVG.
- **Deterministic & Verifiable:** Every surgical patch must be covered by Vitest unit tests.

## Fix Safety Rules
- **Analyzer plans, engine applies:** each curse in `src/services/curseAnalyzer.ts` carries its own offset-exact `fix` edits, or a `manualReview` reason. `src/services/resurrectionEngine.ts` only applies edits and runs the compiler guard; it never decides what a fix is.
- **Never change behaviour:** if a rewrite could alter what the code does at runtime, do not emit a `fix`. Emit a `manualReview` reason that tells the user what to decide.
- **No whole-file regex passes:** every edit must come from an AST node position. Do not post-process the output with global replacements.
- **New rule checklist:** a detection test, a fix test, and at least one "left alone" test for a case where the fix would be unsafe, all in `src/services/resurrectionEngine.test.ts`.
- **The result must compile:** a fix that introduces a compiler error is a bug, even though the guard would revert it.

## UI Rules
- **Colours come from `tailwind.config.js`:** `slate` (steel greys), `emerald` (alive / passing), `rose` (curses / errors), `violet` (focus and selection). Do not hard-code hex colours in components.
- **Plain wording:** sentence case, name actions by what they do ("Resurrect code", "Fix"), no all-caps labels.
- **Motion:** only the ECG trace and the resurrection flash animate, and both stop under `prefers-reduced-motion`.
