// The planning half of the pipeline: vague steps, order, the feature trace, skeletons, the hollow
// copy, the static test scan, the exam, the freeze page, and what a builder is allowed to see.
import { loadPlan } from '../../src/formats/plan.ts';
import type { Plan } from '../../src/formats/plan.ts';
import { formatHeader } from '../../src/formats/header.ts';
import { advance } from '../../src/pipeline/advance.ts';
import { examProblems } from '../../src/pipeline/exam.ts';
import { hollowText } from '../../src/pipeline/hollow.ts';
import { orderProblems } from '../../src/pipeline/order.ts';
import { freezePage } from '../../src/pipeline/page.ts';
import { roomLeak, roomPaths } from '../../src/pipeline/room.ts';
import { skeletonText } from '../../src/pipeline/skeleton.ts';
import { surveyGaps } from '../../src/pipeline/survey.ts';
import { testProblems } from '../../src/pipeline/testscan.ts';
import { uncovered } from '../../src/pipeline/trace.ts';
import { vagueStep, vagueSteps } from '../../src/pipeline/vague.ts';
import { FIXTURE, planFile, TOTAL } from '../helpers/code.ts';
import { describe, expect, test } from 'vitest';

const plan = loadPlan(FIXTURE);
if (plan === null) throw new Error('the practice plan did not load');

const base = (over: Partial<Parameters<typeof advance>[0]> = {}) => advance({
  phase: 'plan2', hasServices: false, probesDone: false, planOk: true, skeletonsWritten: false, ...over,
});

describe('the plan checks', () => {
  test('the practice steps are specific enough', () => {
    expect(vagueSteps(plan)).toEqual([]);
    expect(vagueStep('handle data')).toMatch(/too general|shorter/);
    expect(vagueStep('Add')).toMatch(/shorter than 4/);
  });

  test('a file built before what it imports is named', () => {
    expect(orderProblems(plan)).toEqual([]);
    const swapped: Plan = { ...plan, buildOrder: [...plan.buildOrder].reverse(), seams: plan.seams.map((seam) => ({
      ...seam,
      files: seam.files.map((file) => file.path === 'src/greeting/Greeting.tsx' ? { ...file, imports: ['../pricing/total'] } : file),
    })) };
    expect(orderProblems(swapped).join('\n')).toMatch(/built before/);
  });

  test('a feature line with no promise is uncovered, and an inline id covers it', () => {
    expect(uncovered(plan, '- Add two prices\n', [])).toEqual(['no promise covers: - Add two prices']);
    expect(uncovered(plan, '- Add two prices (P-pricing-1)\n', [])).toEqual([]);
    expect(uncovered(plan, '- Add two prices (P-missing-1)\n', [])).toMatchObject([expect.stringMatching(/no such promise/)]);
  });

  test('a route the inventory never mentions is a gap', () => {
    expect(surveyGaps('the orders screen', ['app/orders/page.tsx', 'app/billing/page.tsx'])).toEqual(['app/billing/page.tsx']);
  });
});

describe('skeletons and the exam', () => {
  test('a skeleton carries the approved header and the SKELETON throw', () => {
    const { seam, file } = planFile(TOTAL);
    const text = skeletonText(seam, file);
    expect(text.startsWith(formatHeader(seam, file))).toBe(true);
    expect(text).toContain("throw new Error('SKELETON: not built yet')");
    expect(text).toContain('export function total(a: number, b: number): number');
  });

  test('a hollow copy returns the empty value for the type', () => {
    const { seam, file } = planFile(TOTAL);
    expect(hollowText(seam, file)).toContain('return 0;');
    expect(hollowText(seam, file)).not.toContain('SKELETON');
  });

  test('a skipped test and a test with no assertion are both named', () => {
    const text = [
      "import { test, expect } from 'vitest';",
      "test('ok', () => { expect(1).toBe(1); });",
      "test.skip('later', () => { expect(1).toBe(1); });",
      "test('empty', () => { const n = 1; return n; });",
    ].join('\n');
    const problems = testProblems('tests/total.test.ts', text);
    expect(problems.join('\n')).toMatch(/\.skip/);
    expect(problems.join('\n')).toMatch(/no assertion/);
    const suite = "import { describe, test, expect } from 'vitest';\ndescribe.skip('later', () => { test('x', () => { expect(1).toBe(1); }); });\n";
    expect(testProblems('tests/total.test.ts', suite).join('\n')).toMatch(/describe\.skip/);
    const focused = "import { describe, test, expect } from 'vitest';\ndescribe.only('now', () => { test('x', () => { expect(1).toBe(1); }); });\n";
    expect(testProblems('tests/total.test.ts', focused).join('\n')).toMatch(/describe\.only/);
  });

  test('the exam accepts a run that fails on the skeleton and on the hollow copy', async () => {
    const problems = await examProblems(plan, [], async (files) => files.map((file) => ({
      path: file.path,
      failed: true,
      output: file.text.includes('SKELETON') ? 'SKELETON: not built yet' : 'expected 5, got 0',
    })));
    expect(problems).toEqual([]);
  });

  test('the exam names a file whose skeleton did not fail', async () => {
    const problems = await examProblems(plan, [], async (files) => files.map((file) => ({ path: file.path, failed: false, output: 'passed' })));
    expect(problems.join('\n')).toMatch(/must fail on its skeleton/);
    expect(problems.join('\n')).toMatch(/empty body/);
  });
});

describe('the freeze page and the room', () => {
  test('the page names the seams', () => {
    const page = freezePage({ plan, vague: [], uncovered: [], exemptions: [], addresses: [] });
    expect(page).toMatch(/Pricing/);
    expect(page).toMatch(/Greeting/);
  });

  test('the room keeps the exam out', () => {
    expect(roomLeak('tests/total.test.ts')).toBe(true);
    expect(roomLeak('.env')).toBe(true);
    expect(roomPaths(plan, TOTAL, [])).toEqual([TOTAL]);
    expect(() => roomPaths(plan, TOTAL, ['tests/total.test.ts'])).toThrow(/must not see/);
    expect(() => roomPaths(plan, 'src/missing.ts', [])).toThrow(/not in the plan/);
  });

  test('advance moves plan2 to skeleton only when the plan checks out', () => {
    expect(base()).toMatchObject({ ok: true, next: 'skeleton' });
    expect(base({ planOk: false })).toMatchObject({ ok: false });
    expect(base({ phase: 'plan1', hasServices: true })).toMatchObject({ ok: true, next: 'probe' });
    expect(base({ phase: 'plan1', hasServices: false })).toMatchObject({ ok: true, next: 'plan2' });
    expect(base({ phase: 'tests' })).toMatchObject({ ok: false });
    expect(base({ phase: 'build' })).toMatchObject({ ok: false });
  });
});
