// The build loop: who goes next, how a file is graded, what a builder is told, and what a checker must cite.
import { loadLock } from '../../src/formats/lock.ts';
import { loadPlan } from '../../src/formats/plan.ts';
import { emptyRun } from '../../src/formats/run.ts';
import type { SeamState } from '../../src/formats/state.ts';
import { gradeFile, resultsFromText, scrub } from '../../src/pipeline/grade.ts';
import { builderPrompt, makeToken } from '../../src/pipeline/prompt.ts';
import { skeletonText } from '../../src/pipeline/skeleton.ts';
import { nextAction, parkSet, triesFor } from '../../src/pipeline/turn.ts';
import { parseVerdict, verdictProblems } from '../../src/pipeline/verdict.ts';
import { makeApp } from '../helpers/app.ts';
import { FIXTURE, planFile, total, TOTAL } from '../helpers/code.ts';
import { describe, expect, test } from 'vitest';

const plan = loadPlan(FIXTURE);
if (plan === null) throw new Error('the practice plan did not load');

const state = (over: Partial<SeamState> = {}): SeamState => ({
  version: 1, phase: 'build', turn: { agentId: null, file: null, startedAt: null },
  strikes: {}, parked: [], done: [], approvals: [], blocks: 0, halted: null, ...over,
});

describe('who goes next', () => {
  test('the first file in the build order is offered to a builder', () => {
    expect(nextAction(plan, state(), emptyRun())).toMatchObject({ kind: 'builder', file: TOTAL, tryNumber: 1, of: 2 });
  });

  test('a tested file is described, then checked, before the next builder', () => {
    const run = emptyRun();
    run.tested = [TOTAL];
    expect(nextAction(plan, state(), run)).toMatchObject({ kind: 'describer', file: TOTAL });
    run.accounts[TOTAL] = 'It adds two numbers.';
    expect(nextAction(plan, state(), run)).toMatchObject({ kind: 'checker', file: TOTAL });
  });

  test('parking a file also parks what imports it', () => {
    expect(triesFor(plan, TOTAL)).toBe(2);
    const linked = structuredClone(plan);
    const greeting = linked.seams[1]?.files[0];
    if (greeting === undefined) throw new Error('the practice plan has no greeting');
    greeting.imports = ['../pricing/total'];
    expect(parkSet(linked, TOTAL)).toContain('src/greeting/Greeting.tsx');
  });

  test('nothing buildable left is an idle reason', () => {
    const done = ['src/pricing/total.ts', 'src/greeting/Greeting.tsx'];
    expect(nextAction(plan, state({ done }), emptyRun())).toMatchObject({ kind: 'idle' });
  });
});

describe('grading', () => {
  test('feedback drops lines that are test source', () => {
    const message = "expected 5\n  expect(total(2, 3)).toBe(5)\n  it('adds', () => {})";
    expect(scrub(message)).toBe('expected 5');
    expect(scrub(message)).not.toMatch(/expect\(/);
  });

  test('a real body with both promises passing is graded ok, and a missing promise is not', async () => {
    const app = await makeApp({ phase: 'build', lock: true, files: { [TOTAL]: total() } });
    const lock = loadLock(app.root);
    if (lock === null) throw new Error('the lock was not written');
    const { seam, file } = planFile(TOTAL);
    const passed = resultsFromText('PASS P-pricing-1\nPASS P-pricing-2\n');
    expect(gradeFile(TOTAL, total(), lock, plan, passed).ok).toBe(true);
    const missing = gradeFile(TOTAL, total(), lock, plan, resultsFromText('PASS P-pricing-1'));
    expect(missing.ok).toBe(false);
    expect(missing.problems.join('\n')).toMatch(/P-pricing-2 has no result/);
    const skeleton = gradeFile(TOTAL, skeletonText(seam, file), lock, plan, passed);
    expect(skeleton.ok).toBe(false);
    expect(skeleton.problems.join(' ')).toContain('skeleton');
  });
});

describe('prompts and verdicts', () => {
  test('a builder is told the promises and is not handed a test', () => {
    const { file } = planFile(TOTAL);
    const prompt = builderPrompt(file, TOTAL, '');
    expect(prompt).toMatch(/P-pricing-1/);
    expect(prompt).not.toMatch(/expect\(/);
    expect(makeToken(() => 0)).toHaveLength(8);
  });

  test('a passing verdict has to cite every step', () => {
    const { file } = planFile(TOTAL);
    expect(verdictProblems(file, parseVerdict('PASS 1:4 2:5 3:6'))).toBeNull();
    expect(verdictProblems(file, parseVerdict('PASS 1:4'))).toMatch(/did not cite step 2/);
    expect(parseVerdict('FAIL P-pricing-1 the sum is wrong')).toMatchObject({ pass: false, promiseId: 'P-pricing-1' });
    expect(parseVerdict('maybe')).toMatchObject({ pass: false });
  });
});
