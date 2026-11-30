import { describe, it, expect } from 'vitest';
import { analyzeCodeAutopsy } from './curseAnalyzer';
import { resurrectCode } from './resurrectionEngine';
import { LEGACY_PRESETS } from '../data/legacyPresets';

const errorsOf = (code: string) =>
  analyzeCodeAutopsy(code).diagnostics.filter((d) => d.category === 'error');

const curseOf = (code: string, ruleId: string) =>
  analyzeCodeAutopsy(code).curses.find((c) => c.ruleId === ruleId);

describe('Resurrection codemod: behaviour-preserving fixes', () => {
  describe('console.log removal', () => {
    it('never turns the next statement into the body of an un-braced if', () => {
      const res = resurrectCode(`if (debug) console.log(x);\nlaunchMissiles();`);
      expect(res.resurrectedCode).toBe(`launchMissiles();`);
    });

    it('leaves an empty block when the if condition has side effects', () => {
      const res = resurrectCode(`if (check()) console.log(x);\nlaunchMissiles();`);
      expect(res.resurrectedCode).toBe(`if (check()) {}\nlaunchMissiles();`);
    });

    it('keeps the loop when a log is its un-braced body', () => {
      const res = resurrectCode(`for (const x of xs) console.log(x);\ndone();`);
      expect(res.resurrectedCode).toBe(`for (const x of xs) {}\ndone();`);
    });

    it('keeps the comment above a removed log', () => {
      const res = resurrectCode(`// keep this important note\nconsole.log(a);\nfoo();`);
      expect(res.resurrectedCode).toBe(`// keep this important note\nfoo();`);
    });

    it('keeps an if that has an else branch', () => {
      const res = resurrectCode(`if (a) {\n  console.log(a);\n} else {\n  run();\n}`);
      expect(res.resurrectedCode).toBe(`if (a) {\n} else {\n  run();\n}`);
      expect(errorsOf(res.resurrectedCode)).toHaveLength(0);
    });

    it('does not delete empty if-blocks the user wrote themselves', () => {
      const src = `const a = 1;\nif (ready) {\n}\nconsole.log(a);\nexport { a };`;
      const res = resurrectCode(src);
      expect(res.resurrectedCode).toBe(`const a = 1;\nif (ready) {\n}\nexport { a };`);
    });
  });

  describe('SQL parameterization', () => {
    it('keeps the SQL text that follows the bound value', () => {
      const res = resurrectCode(
        `const q = "SELECT * FROM t WHERE id = " + id + " AND active = 1";\ndb.query(q);`
      );
      expect(res.resurrectedCode).toContain(`"SELECT * FROM t WHERE id = $1 AND active = 1"`);
      expect(res.resurrectedCode).toContain(`db.query(q, [id]);`);
    });

    it('binds every dynamic value, in order', () => {
      const res = resurrectCode(
        `const q = "SELECT * FROM t WHERE a = '" + a + "' AND b = '" + b + "'";\ndb.query(q);`
      );
      expect(res.resurrectedCode).toContain(`"SELECT * FROM t WHERE a = $1 AND b = $2"`);
      expect(res.resurrectedCode).toContain(`db.query(q, [a, b]);`);
    });

    it('only adds the values to db calls, not to other calls using the query', () => {
      const res = resurrectCode(
        `const q = "SELECT * FROM t WHERE id = " + id;\nlogger.info(q);\ndb.query(q);`
      );
      expect(res.resurrectedCode).toContain(`logger.info(q);`);
      expect(res.resurrectedCode).toContain(`db.query(q, [id]);`);
    });

    it('parameterizes a query passed inline and a template-literal query', () => {
      const inline = resurrectCode(`db.query("DELETE FROM t WHERE id = " + id, cb);`);
      expect(inline.resurrectedCode).toBe(`db.query("DELETE FROM t WHERE id = $1", [id], cb);`);

      const template = resurrectCode('db.query(`SELECT * FROM t WHERE id = ${id} LIMIT 1`);');
      expect(template.resurrectedCode).toBe(`db.query("SELECT * FROM t WHERE id = $1 LIMIT 1", [id]);`);
    });

    it('leaves the query alone when the values cannot be bound safely', () => {
      const cases = [
        `const q = "SELECT * FROM " + table;\ndb.query(q);`, // dynamic identifier
        `const q = "SELECT * FROM t WHERE n LIKE '%" + term + "%'";\ndb.query(q);`, // inside quotes
        `const q = "SELECT * FROM t WHERE id = " + id;\nsend(q);`, // no db call site
        `const q = "SELECT * FROM t WHERE id = " + id;\ndb.query(q, values);`, // already has params
      ];
      for (const src of cases) {
        const res = resurrectCode(src);
        expect(res.resurrectedCode).toBe(src);
        expect(curseOf(src, 'sql-string-concat')?.manualReview).toBeTruthy();
        expect(res.skippedFixes.length).toBeGreaterThan(0);
      }
    });
  });

  describe('callback modernization', () => {
    it('keeps async callbacks valid', () => {
      const res = resurrectCode(`fs.readFile(p, async function(err, data) { return data; });`);
      expect(res.resurrectedCode).toBe(`fs.readFile(p, async (err, data) => { return data; });`);
      expect(errorsOf(res.resurrectedCode)).toHaveLength(0);
    });

    it('drops an unused function name instead of producing a syntax error', () => {
      const res = resurrectCode(`fs.readFile(p, function onRead(err, data) { if (err) throw err; });`);
      expect(res.resurrectedCode).toBe(`fs.readFile(p, (err, data) => { if (err) throw err; });`);
      expect(errorsOf(res.resurrectedCode)).toHaveLength(0);
    });

    it('does not convert callbacks that rely on this, arguments, or their own name', () => {
      const cases = [
        `stream.on('data', function(err, chunk) { this.push(chunk); });`,
        `run(function(err, a) { return arguments.length; });`,
        `retry(function attempt(err, n) { if (err) retry(attempt); });`,
      ];
      for (const src of cases) {
        expect(resurrectCode(src).resurrectedCode).toBe(src);
        expect(curseOf(src, 'callback-pyramid')?.manualReview).toBeTruthy();
      }
    });

    it('does not mistake a DOM event handler for an error-first callback', () => {
      const src = `el.addEventListener('click', function(e) { this.classList.add('x'); });`;
      expect(analyzeCodeAutopsy(src).curses).toHaveLength(0);
      expect(resurrectCode(src).resurrectedCode).toBe(src);
    });
  });

  describe('React lifecycle migration', () => {
    it('never renames componentWillReceiveProps to componentDidMount', () => {
      const src = `class A extends React.Component { componentWillReceiveProps(n) { this.setState(n); } }`;
      expect(resurrectCode(src).resurrectedCode).toBe(src);
      expect(curseOf(src, 'unsafe-react-lifecycle')?.manualReview).toBeTruthy();
    });

    it('does not create a duplicate componentDidMount', () => {
      const src = `class A extends React.Component { componentDidMount() {} componentWillMount() { load(); } }`;
      expect(resurrectCode(src).resurrectedCode).toBe(src);
    });

    it('still migrates componentWillMount when it is safe', () => {
      const res = resurrectCode(`class A extends React.Component { UNSAFE_componentWillMount() { load(); } }`);
      expect(res.resurrectedCode).toContain('componentDidMount() { load(); }');
    });
  });

  describe('equality', () => {
    it('leaves the null-or-undefined idiom alone', () => {
      const src = `if (x == null || y != undefined) { run(); }`;
      expect(analyzeCodeAutopsy(src).curses).toHaveLength(0);
      expect(resurrectCode(src).resurrectedCode).toBe(src);
    });

    it('still tightens ordinary loose comparisons', () => {
      expect(resurrectCode(`if (a == b) { run(); }`).resurrectedCode).toBe(`if (a === b) { run(); }`);
    });
  });

  describe('var upgrades', () => {
    it('uses let for a var with no initializer', () => {
      const res = resurrectCode(`var later;\nexport { later };`);
      expect(res.resurrectedCode).toBe(`let later;\nexport { later };`);
      expect(errorsOf(res.resurrectedCode)).toHaveLength(0);
    });

    it('uses let when a destructured name is reassigned', () => {
      const res = resurrectCode(`var { a, b } = obj;\na = 2;\nexport { a, b };`);
      expect(res.resurrectedCode).toContain(`let { a, b } = obj;`);
    });

    it('leaves var alone when converting would change behaviour', () => {
      const cases = [
        `var x = 1;\nvar x = 2;\nexport { x };`, // redeclared
        `use(early);\nvar early = 1;`, // read before declaration
        `if (ok) {\n  var inner = 1;\n}\nuse(inner);`, // escapes its block
        `for (var i = 0; i < 3; i++) {}\nuse(i);`, // escapes its loop
        `if (ok) var bare = 1;`, // un-braced body
      ];
      for (const src of cases) {
        expect(resurrectCode(src).resurrectedCode).toBe(src);
        expect(curseOf(src, 'var-hoisting-leak')?.manualReview).toBeTruthy();
      }
    });

    it('is not fooled by an unrelated variable of the same name in another function', () => {
      const res = resurrectCode(`function f(el) { return el; }\nvar el = find();\nuse(el);`);
      expect(res.resurrectedCode).toContain(`const el = find();`);
    });
  });

  describe('eval', () => {
    it('only swaps eval for JSON.parse in the legacy JSON idiom', () => {
      expect(resurrectCode(`const d = eval("(" + raw + ")");`).resurrectedCode).toBe(
        `const d = JSON.parse(String(raw));`
      );
      for (const src of [`const r = eval(userFormula);`, `const f = new Function("a", body);`]) {
        expect(resurrectCode(src).resurrectedCode).toBe(src);
        expect(curseOf(src, 'no-eval-injection')?.manualReview).toBeTruthy();
      }
    });
  });

  describe('promises', () => {
    it('flags a floating chain even when another chain in the file has a catch', () => {
      const src = `a().then(x).catch(h);\nb().then(y);`;
      const res = resurrectCode(src);
      expect(res.resurrectedCode).toContain(`a().then(x).catch(h);`);
      expect(res.resurrectedCode).toMatch(/b\(\)\.then\(y\)\.catch\(/);
    });

    it('adds one catch at the end of a multi-step chain', () => {
      const res = resurrectCode(`load().then(a).then(b);`);
      expect(res.resurrectedCode.match(/\.catch\(/g)).toHaveLength(1);
      expect(res.resurrectedCode).toMatch(/\.then\(b\)\.catch\(/);
    });

    it('ignores promises that are returned, awaited, or already handled', () => {
      const src = `async function f() {\n  await a().then(x);\n  b().then(y, onError);\n  return c().then(z);\n}`;
      expect(analyzeCodeAutopsy(src).curses).toHaveLength(0);
    });
  });

  describe('JSX', () => {
    it('keeps the other attributes and the whole __html expression', () => {
      const res = resurrectCode(
        `const v = <div className="box" dangerouslySetInnerHTML={{ __html: a + b }} />;`
      );
      expect(res.resurrectedCode).toBe(`const v = <div className="box">{String(a + b)}</div>;`);
    });
  });

  describe('compiler verification', () => {
    it('reports errors a syntax-only check would miss', () => {
      expect(errorsOf(`const later;`).length).toBeGreaterThan(0);
      expect(errorsOf(`const x = 1;\nconst x = 2;`).length).toBeGreaterThan(0);
      expect(errorsOf(`const x = 1;\nx = 2;`).length).toBeGreaterThan(0);
    });

    it('never introduces a compiler error on any built-in specimen', () => {
      for (const preset of LEGACY_PRESETS) {
        const res = resurrectCode(preset.code);
        expect(res.afterReport.diagnostics.filter((d) => d.category === 'error')).toHaveLength(0);
        expect(res.afterReport.vitalityScore).toBeGreaterThan(res.beforeReport.vitalityScore);
      }
    });

    it('is stable: resurrecting already-resurrected code changes nothing', () => {
      for (const preset of LEGACY_PRESETS) {
        const once = resurrectCode(preset.code).resurrectedCode;
        expect(resurrectCode(once).resurrectedCode).toBe(once);
      }
    });
  });

  describe('output hygiene', () => {
    it('names the real file in the patch and preserves the trailing newline', () => {
      const res = resurrectCode(`var a = 1;\nexport { a };\n`, undefined, 'legacy/auth.js');
      expect(res.resurrectedCode).toBe(`const a = 1;\nexport { a };\n`);
      expect(res.unifiedPatch).toContain('--- a/legacy/auth.js');
      expect(res.unifiedPatch).toContain('+++ b/legacy/auth.js');
    });

    it('applies only the requested rule', () => {
      const res = resurrectCode(`var a = 1;\nif (a == b) {\n}\nexport { a };`, 'loose-equality');
      expect(res.resurrectedCode).toBe(`var a = 1;\nif (a === b) {\n}\nexport { a };`);
    });
  });
});
