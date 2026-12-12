// The practice app, driven the way a session would drive it: the script moves the phase, writes
// the skeletons, grades what it is handed, and the owner's approval is the same function the
// window calls. No model is started.
import { approveCore } from '../../src/cli/approve.ts';
import { loadPending } from '../../src/cli/pending.ts';
import { loadState } from '../../src/formats/state.ts';
import { makeApp } from '../helpers/app.ts';
import type { App } from '../helpers/app.ts';
import { total, TOTAL } from '../helpers/code.ts';
import { ctxOf } from '../helpers/tamper.ts';
import { describe, expect, test } from 'vitest';

const GREETING = 'src/greeting/Greeting.tsx';
const FEATURES = '# Features\n- prices are covered by P-pricing-1 and P-pricing-2\n- the greeting is covered by P-greeting-1\n';

async function ran(app: App, args: string[]): Promise<string> {
  const result = await app.cli(args);
  expect(result.exitCode, `${args.join(' ')} failed: ${result.stderr}`).toBe(0);
  return result.stdout;
}

async function ownerApproves(app: App): Promise<void> {
  const pending = loadPending(app.root);
  if (pending === null) throw new Error('nothing is waiting to approve');
  const result = approveCore({ typed: pending.code }, ctxOf(app));
  expect(result.ok, JSON.stringify(result)).toBe(true);
}

describe('the practice app goes from the plan to cutover', () => {
  test('check, freeze, build both files, flip, and cut over', async () => {
    const app = await makeApp({
      phase: 'plan2',
      snapshot: true,
      files: { 'plan/FEATURES.md': FEATURES },
    });
    expect(await ran(app, ['check-plan'])).toMatch(/checks out/);
    expect(await ran(app, ['advance'])).toMatch(/skeleton/);
    expect(loadState(app.root)?.phase).toBe('skeleton');
    expect(await ran(app, ['skeleton'])).toMatch(/Wrote 2 skeletons/);
    expect(app.read(TOTAL)).toContain('SKELETON');
    expect(await ran(app, ['advance'])).toMatch(/tests/);
    expect(loadState(app.root)?.phase).toBe('tests');
    app.writeRaw('tests/pricing.test.ts', "import { test, expect } from 'vitest';\ntest('adds', () => { expect(1).toBe(1); });\n");
    expect(await ran(app, ['check-tests'])).toMatch(/check out/);
    expect(await ran(app, ['freeze-page'])).toMatch(/Pricing/);
    await ran(app, ['request', 'freeze']);
    await ownerApproves(app);
    expect(loadState(app.root)?.phase).toBe('build');

    expect(await ran(app, ['next'])).toMatch(/Token:/);
    app.writeRaw(TOTAL, total());
    expect(await ran(app, ['claim', 'builder-1'])).toMatch(/Claimed/);
    expect(await ran(app, ['grade', 'PASS P-pricing-1', 'PASS P-pricing-2'])).toMatch(/passed/);
    expect(await ran(app, ['next'])).toMatch(/Read/);
    expect(await ran(app, ['note', TOTAL, 'It adds the two numbers it is given.'])).toMatch(/Recorded/);
    expect(await ran(app, ['next'])).toMatch(/Compare/);
    expect(await ran(app, ['verdict', TOTAL, 'PASS', '1:4', '2:5', '3:6'])).toMatch(/is done/);

    expect(await ran(app, ['next'])).toContain(GREETING);
    expect(await ran(app, ['grade', 'PASS P-greeting-1'])).toMatch(/passed/);
    expect(await ran(app, ['note', GREETING, 'It shows a heading.'])).toMatch(/Recorded/);
    expect(await ran(app, ['next'])).toMatch(/Compare/);
    expect(await ran(app, ['verdict', GREETING, 'PASS', '1:4', '2:5', '3:6'])).toMatch(/is done/);

    expect(await ran(app, ['flip-check'])).toMatch(/can be asked/);
    await ran(app, ['request', 'flips']);
    await ownerApproves(app);
    expect(loadState(app.root)?.phase).toBe('flip');
    expect(await ran(app, ['cutover'])).toMatch(/ticked/);
    await ran(app, ['request', 'cutover']);
    await ownerApproves(app);
    expect(loadState(app.root)?.phase).toBe('cutover');
    app.writeRaw('package.json', '{"name":"practice","dependencies":{}}\n');
    expect(await ran(app, ['add', 'react'])).toMatch(/Added react/);
    expect(await ran(app, ['pr'])).toMatch(/not sent/);
    expect(app.read('.seam/pr.md')).toMatch(/pricing/);
  });

  test('a design check allows a class name and refuses a logic change', async () => {
    const app = await makeApp({ phase: 'flip', snapshot: true, files: { 'src/view.tsx': '<div className="old" />\n' } });
    expect(await ran(app, ['design-check', 'start', 'src/view.tsx'])).toMatch(/Saved/);
    app.writeRaw('src/view.tsx', '<div className="new" />\n');
    expect(await ran(app, ['design-check', 'src/view.tsx'])).toMatch(/only in styling/);
    app.writeRaw('src/view.tsx', '<div className="new">nope</div>\n');
    const refused = await app.cli(['design-check', 'src/view.tsx']);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toMatch(/changed more than/);
  });
});
