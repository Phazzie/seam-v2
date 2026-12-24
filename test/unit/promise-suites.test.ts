import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { coverageProblems } from '../../src/cli/promises.ts';
import { runPromises } from '../../src/cli/verify.ts';
import { parsePlan } from '../../src/formats/plan.ts';
import { PLAN_TEXT, TOTAL, total } from '../helpers/code.ts';
import { scratchDir } from '../helpers/scratch.ts';

const ids = ['P-pricing-1', 'P-pricing-2'];
const suite = 'tests/unit/add.test.ts';
const tests = [
  "import { it, test, expect } from 'vitest';",
  "import { total } from '../../replacement/src/pricing/total';",
  "test.each<[number, number, number]>([[2,3,5], [1,3,4]])('P-pricing-1 add %i and %i', (a,b,c) => expect(total(a,b)).toBe(c));",
  "it.each`a | b\n${0} | ${0}`('P-pricing-2 zero', ({a,b}) => expect(total(a,b)).toBe(0));",
].join('\n');

function project() {
  const root = scratchDir('promise-suites-');
  function write(path: string, text: string) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const plan = parsePlan(JSON.parse(PLAN_TEXT));
  plan.appRoot = 'replacement';
  plan.seams.length = 1;
  plan.buildOrder = [TOTAL];
  plan.config = ['vitest.config.ts'];
  write('plan/plan.json', JSON.stringify(plan));
  write('replacement/' + TOTAL, total());
  write('vitest.config.ts', "export default { test: { include: ['tests/unit/**/*.test.ts'] } };");
  write(suite, tests);
  symlinkSync(resolve(import.meta.dirname, '../../node_modules'), join(root, 'node_modules'), 'junction');
  return { ctx: { root, appRoot: join(root, 'replacement'), plan }, write };
}

test('each tables register their literal promise titles and all rows must pass', () => {
  const { ctx, write } = project();
  expect(coverageProblems(ctx)).toEqual([]);
  const measured = runPromises(ctx, ids, undefined, true);
  expect(measured.map(row => row.passed)).toEqual([true, true]);
  expect(measured.map(row => row.suites)).toEqual([[{ path: suite, cases: 2 }], [{ path: suite, cases: 1 }]]);
  write(suite, tests.replace('[1,3,4]', '[1,3,9]'));
  expect(runPromises(ctx, ids).map(row => row.passed)).toEqual([false, true]);
});

test('an unused table, a skipped table or an assertion-free callback cannot earn coverage', () => {
  const { ctx, write } = project();
  write(suite, "test.each([['P-pricing-1']]);");
  expect(coverageProblems(ctx).join(' ')).toContain('P-pricing-1 needs a test');
  write(suite, tests.replace('it.each', 'it.skip.each'));
  expect(coverageProblems(ctx).join(' ')).toContain('.skip');
  write(suite, tests.replace('expect(total(a,b)).toBe(c)', 'total(a,b)'));
  expect(coverageProblems(ctx).join(' ')).toContain('no assertion');
});

test('full offline verification refuses a discovered suite hidden by the Vitest include setting', () => {
  const { ctx, write } = project();
  write('tests/regression.test.ts', "import { test, expect } from 'vitest'; test('regression', () => expect(42).toBe(0));");
  expect(() => runPromises(ctx, ids, undefined, true)).toThrow(/tests\/regression\.test\.ts/);
});
