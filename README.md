# DeadCode Necromancer

Finds what is rotting in legacy JavaScript, then fixes it safely, entirely in your browser.

- **Live app:** https://chiru534.github.io/mindatlas-3d/
- **Hackathon:** Kiroween 2026, Resurrection / Frankenstein track
- **Author:** Chiru534

| Dead code: 0% vitality, flatline | After resurrection: 100%, beating |
| --- | --- |
| ![Autopsy view listing 12 curses in a legacy auth file](docs/screenshot-autopsy.jpg) | ![Side-by-side diff after every curse is fixed](docs/screenshot-resurrected.jpg) |

## What it does

Paste, upload, or import a legacy `.js` / `.ts` / `.jsx` / `.tsx` file. The app then:

1. **Diagnoses it.** The real TypeScript compiler parses the file in the browser and reports
   "curses": `eval`, SQL built by string concatenation, hardcoded secrets, `innerHTML` and
   `dangerouslySetInnerHTML` sinks, `var`, loose `==`, deprecated React lifecycles, error-first
   callback pyramids, floating promises, stray `console.log`, and commented-out code.
2. **Shows where the problems live.** A clickable diagram links each function to the curses
   inside it, and an ECG-style vitality monitor flatlines or beats according to the score.
3. **Fixes what is provably safe.** One click rewrites the code and shows a side-by-side diff.
   You can download the result or a git `.patch` file.
4. **Refuses to guess.** A fix that could change what the code does is not applied. The curse
   stays in the list with a "Manual review" note that says what a human needs to decide.

## How the fixes work

Fixes are **rule-based, not AI-generated**. Each rule finds an exact syntax-tree node and edits
only those characters, so the same input always gives the same output and it works offline with
no API key.

Safety checks built into the fixer:

| Situation | What the fixer does |
| --- | --- |
| `if (debug) console.log(x);` | Removes the whole `if`, so the next line never becomes its body |
| SQL with several values or trailing text | Keeps all the SQL and binds every value in order (`$1`, `$2`, …) |
| Dynamic table name, `LIKE '%…%'`, `IN (…)` list | Left alone, flagged for manual review |
| Callback that uses `this`, `arguments`, or its own name | Left as a `function`, flagged for manual review |
| `var` that is redeclared, read early, or escapes its block | Left as `var`, flagged for manual review |
| `x == null` | Left alone: it is the idiomatic null-or-undefined check |
| `eval` of anything other than the old `eval("(" + json + ")")` idiom | Left alone, flagged for manual review |
| `componentWillReceiveProps` | Never renamed; flagged for manual review |

After every run the result is compiled again. If any rule would introduce a compiler error
(a syntax error, a `const` without a value, a duplicate declaration, assignment to a constant),
that rule is reverted automatically.

SQL placeholders use PostgreSQL's `$1` style. MySQL and SQLite use `?` instead.

### Optional AI mode

The "Local engine" button lets you add your own Gemini or OpenAI key, kept in memory for the
session only. In that mode the whole file is sent to the provider for a rewrite and the result
is checked by the compiler. This is off by default and not needed for anything above.

## How Kiro was used

The `.kiro/` folder holds the project's Kiro configuration:

- `.kiro/steering/frankenstein-rules.md`: project identity, coding standards, and the fix-safety
  and UI rules any new work must follow.
- `.kiro/specs/deadcode-necromancer/`: `requirements.md` (WHEN / SHALL acceptance criteria),
  `design.md` (architecture and key decisions) and `tasks.md` (completed tasks mapped to
  requirements, plus future work).
- `.kiro/hooks/resurrection-validator.json`: the five policies shown in the app's
  "Kiro policies" tab (`zero-eval-policy`, `sql-parameterization`, `xss-sink-shield`,
  `strict-equality-guard`, `modern-async-flow`).
- `.kiro/hooks/test-fix-rules.kiro.hook`: on saving the analyzer or the fix engine, runs the
  tests and checks the change against the fix-safety rules.

The project began in Kiro. Later work, including the fix-safety rewrite and the current
interface, was done with other AI tooling, and `design.md` and `tasks.md` were written
afterwards to document the system as built.

## Run it locally

```bash
npm install
npm run dev      # start the dev server
npm test         # 41 tests, including one per safety case in the table above
npm run lint     # typecheck
npm run build    # production build into dist/
```

## Project layout

| Path | Purpose |
| --- | --- |
| `src/services/curseAnalyzer.ts` | Parses the code, detects curses, and plans each safe fix |
| `src/services/resurrectionEngine.ts` | Applies the planned edits, runs the compiler guard, builds the diff and patch |
| `src/services/aiNecromancer.ts` | Optional bring-your-own-key AI rewrite |
| `src/components/VitalityMonitor.tsx` | The ECG vitality readout |
| `src/components/CodeAutopsyEditor.tsx` | Editor, side-by-side view, and diff view |
| `src/components/AutopsyGraph2D.tsx` | Function-to-curse diagram |
| `src/components/CurseInspectorPanel.tsx` | Curse list, severity filters, Kiro policy checks |
| `src/data/legacyPresets.ts` | The four built-in legacy specimens |

## Known limits

- It analyses one file at a time and has no type information from the rest of your project.
- The first load downloads the TypeScript compiler (about 1 MB compressed).
- Moving a hardcoded secret to `process.env` does not un-leak it: rotate the old value.

## License

MIT. See [LICENSE](LICENSE).
