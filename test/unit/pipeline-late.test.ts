// Probes, flips, a design pass, cutover, the pull-request check, and the git arguments.
import { loadLock } from '../../src/formats/lock.ts';
import { loadPlan } from '../../src/formats/plan.ts';
import type { Lock } from '../../src/formats/lock.ts';
import type { SeamState } from '../../src/formats/state.ts';
import { ciProblems } from '../../src/pipeline/ci.ts';
import { liftedLock, tick, unticked } from '../../src/pipeline/cutover.ts';
import { fixtureModule, fixtureName } from '../../src/pipeline/fixtures.ts';
import { flipBlock } from '../../src/pipeline/flip.ts';
import { commitArgv } from '../../src/pipeline/git.ts';
import { runProbe } from '../../src/pipeline/probe.ts';
import { weakened } from '../../src/pipeline/reopen.ts';
import { styleProblems } from '../../src/pipeline/style.ts';
import { makeApp } from '../helpers/app.ts';
import { FIXTURE } from '../helpers/code.ts';
import { describe, expect, test } from 'vitest';

const plan = loadPlan(FIXTURE);
if (plan === null) throw new Error('the practice plan did not load');

const state = (over: Partial<SeamState> = {}): SeamState => ({
  version: 1, phase: 'build', turn: { agentId: null, file: null, startedAt: null },
  strikes: {}, parked: [], done: [], approvals: [], blocks: 0, halted: null, ...over,
});

describe('probes and fixtures', () => {
  test('an address off the list is not called, and a mutating call waits', async () => {
    const called: string[] = [];
    const services = [
      { seam: 'pricing', name: 'read', address: 'https://example.test/prices', mutating: false },
      { seam: 'pricing', name: 'pay', address: 'https://example.test/pay', mutating: true },
    ];
    const outcomes = await runProbe(services, new Set(['https://example.test/pay']), new Set(), async (address) => {
      called.push(address);
      return { status: 200, body: '{"ok":true}' };
    });
    expect(called).toEqual([]);
    expect(outcomes[0]).toMatchObject({ called: false, reason: 'not on the approved list' });
    expect(outcomes[1]).toMatchObject({ called: false, reason: expect.stringMatching(/waits for the owner/) });
  });

  test('a saved answer becomes a module', () => {
    expect(fixtureName('https://example.test/v1/prices')).toMatch(/^prices_[a-f0-9]{8}$/);
    expect(fixtureName('https://example.test/users?role=admin')).not.toBe(fixtureName('https://example.test/users?role=customer'));
    expect(fixtureModule('prices', '{"n":1}')).toContain('export const prices =');
  });
});

describe('flips, style, cutover and the pull request', () => {
  test('the flips wait until every file is done, and a seam with a service needs a real test', () => {
    expect(flipBlock(plan, state(), [])).toMatch(/not done or parked/);
    const done = state({ done: ['src/pricing/total.ts', 'src/greeting/Greeting.tsx'] });
    expect(flipBlock(plan, done, [])).toBeNull();
  });

  test('a design pass may change a class name and nothing else', () => {
    expect(styleProblems('src/a.tsx', '<div className="old" />', '<div className="new" />')).toBeNull();
    expect(styleProblems('src/a.css', '.a {}', '.b {}')).toBeNull();
    expect(styleProblems('src/a.tsx', '<div className="old" />', '<div className="new">x</div>')).toMatch(/changed more than/);
  });

  test('weakening drops a promise or its quoted text', () => {
    const after = structuredClone(plan);
    const file = after.seams[0]?.files[0];
    if (file === undefined) throw new Error('no pricing file');
    file.promises = file.promises.slice(1);
    expect(weakened(plan, after).join('\n')).toMatch(/P-pricing-1 would be removed/);
  });

  test('a checklist ticks done seams, and a lifted lock drops the app folder', () => {
    const text = tick('- [ ] pricing\n- [ ] greeting\n', new Set(['pricing']));
    expect(unticked(text)).toEqual(['greeting']);
    const lock: Lock = { version: 1, files: { 'seam-app/src/a.ts': { kind: 'whole', hash: 'abc' }, 'plan/plan.json': { kind: 'whole', hash: 'def' } } };
    expect(liftedLock(lock, 'seam-app').files).toHaveProperty('src/a.ts');
    expect(liftedLock(lock, 'seam-app').files).toHaveProperty('plan/plan.json');
  });

  test('the pull-request check names a planned file that is missing', async () => {
    const app = await makeApp({ phase: 'build', lock: true });
    const lock = loadLock(app.root);
    if (lock === null) throw new Error('the lock was not written');
    const problems = ciProblems({ plan, lock, files: new Map(), tests: [{ path: 'tests/a.test.ts', text: "test.skip('x', () => { expect(1).toBe(1); });" }] });
    expect(problems.join('\n')).toMatch(/missing/);
    expect(problems.join('\n')).toMatch(/\.skip/);
  });

  test('commit arguments stay a plain list', () => {
    expect(commitArgv('Add the total', ['src/pricing/total.ts'])).toEqual(['commit', '-m', 'Add the total', '--', 'src/pricing/total.ts']);
    expect(() => commitArgv('ok', ['../secret'])).toThrow(/plain path/);
    expect(() => commitArgv('$(whoami)', ['src/a.ts'])).toThrow(/plain words/);
  });
});
