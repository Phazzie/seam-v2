import { symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PRACTICE_TESTS } from '../helpers/code.ts';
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
    app.writeRaw('tests/plan.test.ts', PRACTICE_TESTS);
    symlinkSync(resolve(import.meta.dirname, '../../node_modules'), join(app.root, 'node_modules'), 'junction');
    expect(await ran(app, ['check-tests'])).toMatch(/check out/);
    expect(await ran(app, ['freeze-page'])).toMatch(/Pricing/);
    await ran(app, ['request', 'freeze']);
    await ownerApproves(app);
    expect(loadState(app.root)?.phase).toBe('build');

    expect(await ran(app, ['next'])).toMatch(/Token:/);
    expect(await ran(app, ['claim', 'builder-1'])).toMatch(/Claimed/);
    // A claimed file still containing the throw must fail despite fabricated results.
    const failed = await app.cli(['grade', 'PASS P-pricing-1', 'PASS P-pricing-2']);
    expect(failed.stderr).toContain('P-pricing-1 failed');
    expect(failed.exitCode).toBe(1);
    expect((await app.cli(['recheck', TOTAL])).exitCode).toBe(1);
    expect((await app.cli(['ci'])).exitCode).toBe(1);
    await ran(app, ['next']);
    await ran(app, ['claim', 'builder-2']);
    app.writeRaw(TOTAL, total());
    expect(await ran(app, ['grade'])).toMatch(/passed/);
    const cites = (src: string) => [1,2,3].map(step => step + ':' + (src.split('\n').findIndex(line => line.includes('return ')) + 1));
    expect((await app.cli(['verdict', TOTAL, 'PASS', ...cites(total())])).exitCode).toBe(1);
    expect(await ran(app, ['next'])).toMatch(/Read/);
    expect(await ran(app, ['note', TOTAL, 'It adds the two numbers it is given.'])).toMatch(/Recorded/);
    expect(await ran(app, ['next'])).toMatch(/Compare/);
    expect((await app.cli(['verdict', TOTAL, 'PASS', '1:99', '2:100', '3:101'])).exitCode).toBe(1);
    expect(await ran(app, ['verdict', TOTAL, 'PASS', ...cites(total())])).toMatch(/is done/);

    expect(await ran(app, ['next'])).toContain(GREETING);
    await ran(app, ['claim', 'builder-3']);
    const greeting = app.read(GREETING).replace("throw new Error('SKELETON: not built yet');",
      "const className = 'old';\n  return {type:'h1', props:{className, children:'Hello, ' + props.name + '!'}};");
    app.writeRaw(GREETING, greeting);
    expect(await ran(app, ['grade'])).toMatch(/passed/);
    await ran(app, ['next']);
    expect(await ran(app, ['note', GREETING, 'It shows a heading.'])).toMatch(/Recorded/);
    expect(await ran(app, ['next'])).toMatch(/Compare/);
    expect(await ran(app, ['verdict', GREETING, 'PASS', ...cites(greeting)])).toMatch(/is done/);

    expect(await ran(app, ['ci'])).toMatch(/passed/);
    app.writeRaw(TOTAL, total().replace('a + b', 'a - b'));
    expect(await ran(app, ['report'])).toMatch(/Review required again/);
    expect((await app.cli(['ci'])).exitCode).toBe(1);
    expect((await app.cli(['request', 'flips'])).exitCode).toBe(1);
    app.writeRaw(TOTAL, total());
    expect(await ran(app, ['flip-check'])).toMatch(/can be asked/);
    await ran(app, ['request', 'flips']);
    await ownerApproves(app);
    expect(loadState(app.root)?.phase).toBe('flip');
    await ran(app, ['design-check', 'start', GREETING]);
    const styled = greeting.replace("className = 'old'", "className = 'new'");
    expect(styled).not.toBe(greeting);
    app.writeRaw(GREETING, styled);
    expect(await ran(app, ['design-check', GREETING])).toMatch(/only in styling/);
    expect((await app.cli(['cutover'])).stderr).toContain('seam recheck');
    expect((await app.cli(['request', 'cutover'])).exitCode).toBe(1);
    expect(await ran(app, ['next'])).toContain('recheck');
    expect((await app.cli(['claim', 'builder-4'])).exitCode).toBe(1);
    expect((await app.cli(['recheck', 'src/unknown.ts'])).exitCode).toBe(1);
    app.writeRaw(GREETING, styled.replace("children:'Hello, '", "children:'Bye, '"));
    expect((await app.cli(['recheck', GREETING])).stderr).toContain('P-greeting-1 failed');
    app.writeRaw(GREETING, styled);
    expect(await ran(app, ['recheck', GREETING])).toMatch(/passed/);
    expect(loadState(app.root)?.done).toEqual([TOTAL]);
    expect((await app.cli(['cutover'])).exitCode).toBe(1);
    expect((await app.cli(['verdict', GREETING, 'PASS', ...cites(styled)])).exitCode).toBe(1);
    expect(await ran(app, ['next'])).toMatch(/Read/);
    await ran(app, ['note', GREETING, 'It renders the greeting in a styled heading.']);
    expect(await ran(app, ['next'])).toMatch(/Compare/);
    await ran(app, ['verdict', GREETING, 'PASS', ...cites(styled)]);
    expect(await ran(app, ['ci'])).toMatch(/passed/);
    expect(await ran(app, ['cutover'])).toMatch(/ticked/);
    await ran(app, ['request', 'cutover']);
    await ownerApproves(app);
    expect(loadState(app.root)?.phase).toBe('cutover');
    app.writeRaw('package.json', '{"name":"practice","dependencies":{}}\n');
    expect(await ran(app, ['add', 'react'])).toMatch(/Added react/);
    expect(await ran(app, ['pr'])).toMatch(/not sent/);
    expect(app.read('.seam/pr.md')).toMatch(/pricing/);
  }, 180_000);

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

test('the final suite must run the same promise cases that earned each grade', async () => {
  const { loadRun, writeRun } = await import('../../src/formats/run.ts');
  const { proofKey } = await import('../../src/cli/proof.ts');
  const { runCi } = await import('../../src/cli/pipelate.ts');
  const { measureFile } = await import('../../src/cli/measure.ts');
  const { skeletons } = await import('../helpers/approving.ts');
  // A later module changes test registration without editing any test file.
  const files = skeletons();
  files['tests/plan.test.ts'] += `
    let ready = false;
    try { ready = !!Greeting({ name: 'Alex' }); } catch {}
    if (ready) test('P-pricing-1 additional case', () => expect(3 + 5).toBe(8));
  `;
  const app = await makeApp({ phase: 'build', files, lock: true });
  symlinkSync(resolve(import.meta.dirname, '../../node_modules'), join(app.root, 'node_modules'), 'junction');
  const ctx = ctxOf(app);
  const run = loadRun(app.root);
  const reviewed = (path: string) => {
    const result = measureFile(ctx, path);
    expect(result.grade.ok).toBe(true);
    run.proofs[path] = { key: proofKey(ctx, path), ids: result.ids, caseSets: result.caseSets, review: 'Test fixture' };
    ctx.state.done.push(path);
  };
  app.writeRaw(TOTAL, total());
  reviewed(TOTAL);
  app.writeRaw(GREETING, files[GREETING].replace("throw new Error('Not built yet');",
    "return {type:'h1', props:{children:'Hello, ' + props.name + '!'}};"));
  reviewed(GREETING);
  writeRun(app.root, run);
  expect(() => runCi(ctx)).toThrow(/P-pricing-1.*changed since grading/);
}, 90000);
