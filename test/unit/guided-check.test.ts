import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { checkGuided } from '../../src/cli/guided-check.ts';
import { parsePlan } from '../../src/formats/plan.ts';
import { skeletonText, SKELETON_THROW } from '../../src/pipeline/skeleton.ts';
import { PLAN_TEXT } from '../helpers/code.ts';
import { scratchDir } from '../helpers/scratch.ts';

function setup() {
  const root = scratchDir('guided-test-');
  const plan = parsePlan(JSON.parse(PLAN_TEXT));
  plan.appRoot = 'replacement';
  plan.legacyRoot = 'legacy';
  plan.seams.length = 1;
  plan.buildOrder.length = 1;
  const file = plan.seams[0].files[0];
  const source = skeletonText('pricing', file).replace(SKELETON_THROW, 'return a + b;');
  const key = join(root, 'replacement', file.path);
  mkdirSync(join(root, 'replacement/src/pricing'), { recursive: true });
  writeFileSync(key, source);
  mkdirSync(join(root, 'plan'));
  writeFileSync(join(root, 'plan/plan.json'), JSON.stringify(plan));
  mkdirSync(join(root, 'tests/real'), { recursive: true });
  writeFileSync(join(root, 'tests/real/live.test.ts'), "throw Error('live tests should never run');");
  symlinkSync(resolve(import.meta.dirname, '../../node_modules'), join(root, 'node_modules'), 'junction');
  const suite = join(root, 'tests/pricing.test.ts');
  const tests = [
    "import { expect, test } from 'vitest';",
    "import { total } from '../replacement/src/pricing/total';",
    "test('P-pricing-1 total', () => expect(total(2, 3)).toBe(5));",
    "test('P-pricing-2 zero', () => expect(total(0, 0)).toBe(0));",
  ].join('\n');
  writeFileSync(suite, tests);
  return { root, key, suite, tests, plan, source, verify: () => checkGuided(root, plan) };
}

test('guided verification uses real tests, stays offline and never writes approval records', () => {
  const { root, key, source, verify } = setup();
  expect(verify().passed).toEqual(['P-pricing-1', 'P-pricing-2']);
  expect(readFileSync(key, 'utf8')).toBe(source);
  expect(existsSync(join(root, '.seam'))).toBe(false);
}, 60000);

test('guided verification checks headers, signatures and steps even when runtime behavior passes', () => {
  const { key, source, verify } = setup();
  writeFileSync(key, source.replace('a: number', 'a: 2 | 0'));
  expect(verify).toThrow(/header was changed/);
  writeFileSync(key, source.replace('total(a: number', 'total(a: 2 | 0'));
  expect(verify).toThrow(/signature changed/);
  writeFileSync(key, source.replace('// Step 1:', '// Step 1: changed'));
  expect(verify).toThrow(/step 1/);
}, 60000);

test('a vacuous success and a hollow implementation cannot prove a promise', () => {
  const { tests, suite, verify } = setup();
  writeFileSync(suite, tests.replace('total(2, 3)', '5'));
  expect(verify).toThrow(/not exercised by P-pricing-1/);
  writeFileSync(suite, tests.replace('toBe(5)', 'toBeDefined()'));
  expect(verify).toThrow(/passes with an empty body/);
}, 90000);

test('a valid case cannot give a second case credit for the same promise', () => {
  const { tests, suite, verify } = setup();
  const second = "test('P-pricing-1 total', () => expect(3 + 4).toBe(7));";
  writeFileSync(suite, tests + '\n' + second);
  expect(verify).toThrow(/not exercised by P-pricing-1/);
  const rows = "test.each([[3, 4], [0, 2]])('P-pricing-1 total', (a, b) => expect(total(a, b)).toBe(a + b));";
  writeFileSync(suite, tests + '\n' + rows);
  expect(verify().comparison[0].promises[0].suites).toEqual([{ path: 'tests/pricing.test.ts', cases: 3 }]);
}, 90000);

test('a case that disappears from a control cannot count as verified', () => {
  const { tests, suite, verify } = setup();
  writeFileSync(suite, tests + `
    let enabled = false;
    try { enabled = total(1, 1) > 0; } catch {}
    if (enabled) test('P-pricing-1 addition', () => expect(total(8, 9)).toBe(17));
  `);
  expect(verify).toThrow(/cases changed.*P-pricing-1/);
}, 60000);

test('error matchers can prove the planned error even when they wrap the skeleton stack', () => {
  const { key, source, tests, suite, verify } = setup();
  writeFileSync(key, source.replace('return a + b;', "if (a < 0) throw new Error('negative'); return a + b;"));
  const error = "test('P-pricing-1 invalid', () => expect(() => total(-1, 1)).toThrow('negative'));";
  writeFileSync(suite, tests + '\n' + error);
  expect(verify().comparison[0].promises[0].suites).toEqual([{ path: 'tests/pricing.test.ts', cases: 2 }]);
  writeFileSync(suite, tests + '\n' + error.replace("'negative'", ''));
  expect(verify).toThrow(/not exercised by P-pricing-1/);
}, 90000);

test('a missing test or implementation fails before the test runner starts', () => {
  const { suite, tests, plan, verify } = setup();
  writeFileSync(suite, tests.replace('P-pricing-1', 'P-other-1'));
  expect(verify).toThrow(/P-pricing-1 needs a test/);
  writeFileSync(suite, tests);
  plan.seams[0].files[0].path = 'src/missing.ts';
  expect(verify).toThrow(/missing.ts is missing/);
});
