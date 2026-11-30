# Submission kit

Working notes for the Devpost entry. Anything in [square brackets] needs your own words:
only you know how you actually used Kiro, and judges will compare the write-up with the repo.

## Before you submit

- [ ] Open the live link and confirm the new version is showing (ECG strip under the header).
- [ ] Check the deadline and time zone on the hackathon's Devpost page.
- [ ] Record the demo video (script below) and upload it where the rules ask.
- [ ] Fill in the "How we used Kiro" section below, in your own words.
- [ ] Read the rules on using other AI tools alongside Kiro, or ask the organisers. Later work
      on this project was done with Claude Code, and the commit history shows it.
- [ ] Open the project in Kiro and confirm `.kiro/hooks/test-fix-rules.kiro.hook` appears in
      the hooks panel and fires when you save `src/services/curseAnalyzer.ts`.
- [ ] If you have Kiro credits, have Kiro implement task 8 or 9 from
      `.kiro/specs/deadcode-necromancer/tasks.md`, so there is current Kiro-built work to show.
- [ ] Confirm the repository is public and the `.kiro/` folder is not in `.gitignore`.

## One-line pitch

DeadCode Necromancer finds what is rotting in legacy JavaScript and brings it back to life,
fixing only what it can prove is safe.

## Description (draft)

**The problem.** Old JavaScript is full of the same handful of problems: `eval`, SQL glued
together from strings, secrets in source, callback pyramids, `var`. Automatic fixers exist, but
a fixer that quietly changes what your code does is worse than no fixer.

**What it does.** Drop in a legacy file and the app parses it with the real TypeScript compiler,
in the browser. It lists every problem by severity, draws which function each one lives in, and
shows a vitality score on an ECG monitor that flatlines for dead code. One click fixes
everything that is provably safe and shows a side-by-side diff you can export as a git patch.

**What makes it different.** It refuses to guess. Every fix edits exact syntax-tree positions,
and anything that could change behaviour is left for a human with a note explaining why: a
callback that uses `this`, a `var` that relies on hoisting, a SQL `LIKE` pattern. The result is
compiled again, and any rule that would break the build is rolled back automatically. There are
41 tests, one for each of these cases.

**The Frankenstein angle.** It stitches together a compiler front end, a codemod engine, a diff
and patch generator, an SVG graph, and procedural Web Audio into one tool that runs with no
backend.

**Built with.** React 19, TypeScript, the TypeScript compiler API, Tailwind CSS, Vite, Vitest,
Web Audio, GitHub Pages.

## How we used Kiro (fill this in)

Facts you can state as they are: the steering file, the requirements spec and the policy hook
came from the Kiro phase of the project. `design.md`, `tasks.md` and the test-on-save hook were
written afterwards to document the system as built, and the fix-safety rewrite and current
interface were done with Claude Code. Describe the Kiro parts from your own experience:

- **Steering:** [How `.kiro/steering/frankenstein-rules.md` shaped the code Kiro wrote.]
- **Specs:** [How you went from `requirements.md` to working features; what Kiro generated.]
- **Hooks:** [What `resurrection-validator` runs on and what it caught.]
- **Vibe coding vs spec-driven:** [Which parts you built each way, and what worked better.]
- **Most impressive thing Kiro did:** [One concrete example.]

## Demo video script (about 3 minutes)

| Time | Show | Say |
| --- | --- | --- |
| 0:00 | Live app, first specimen loaded, red flatline | "This is a 2014 login handler. Vitality zero. No pulse." |
| 0:15 | Scroll the curse list; click the Critical filter | "Twelve problems. Three are critical: a hardcoded key, SQL injection, and eval." |
| 0:35 | Click a curse node in the diagram | "The diagram shows which function each one lives in. Click to jump to the line." |
| 0:50 | Click **Resurrect code** | "One click." (pause for the flash and heartbeat) "It's alive." |
| 1:00 | Side-by-side view | "Every change is highlighted. The SQL is parameterised and the value is bound at the call site." |
| 1:25 | Paste `if (debug) console.log(x);` + a next line, then a callback using `this` | "Here is the part I care about most. A naive fixer breaks this code. This one removes the log safely, and leaves the callback alone with a note explaining why." |
| 2:05 | Kiro policies tab, 5 of 5 passing | "The result is checked against the policies defined in the project's Kiro hooks." |
| 2:20 | Download the `.patch`; show the `.kiro` folder in the repo | "Export a git patch. And this is how Kiro was used to build it: [your one-sentence summary]." |
| 2:45 | Back to the beating ECG | "DeadCode Necromancer. It only raises what it can prove is safe." |
