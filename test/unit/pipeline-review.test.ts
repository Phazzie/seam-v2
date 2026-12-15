// The review findings on the pipeline: app-root placement, escaped paths, per-file exam results,
// relative imports, stripped describer copies, and a rejected file losing its old account.
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeSkeletons } from '../../src/cli/pipeplan.ts';
import { vitestRunner } from '../../src/cli/pipeexam.ts';
import { recordVerdict } from '../../src/cli/pipegrade.ts';
import { loadPlan } from '../../src/formats/plan.ts';
import { loadRun, writeRun, emptyRun } from '../../src/formats/run.ts';
import { loadState } from '../../src/formats/state.ts';
import type { SeamState } from '../../src/formats/state.ts';
import { importsPath } from '../../src/pipeline/planfiles.ts';
import { placePlanPath } from '../../src/pipeline/place.ts';
import { reviewPath, withoutComments } from '../../src/pipeline/strip.ts';
import { nextAction } from '../../src/pipeline/turn.ts';
import type { Ctx } from '../../src/types.ts';
import { makeApp } from '../helpers/app.ts';
import { FIXTURE, TOTAL, total } from '../helpers/code.ts';
import { scratchDir } from '../helpers/scratch.ts';
import { ctxOf } from '../helpers/tamper.ts';
import { describe, expect, test } from 'vitest';

const plan = loadPlan(FIXTURE);
if (plan === null) throw new Error('the practice plan did not load');

const state = (phase: SeamState['phase']): SeamState => ({
  version: 1, phase, turn: { agentId: null, file: null, startedAt: null },
  strikes: {}, parked: [], done: [], approvals: [], blocks: 0, halted: null,
});

describe('where a plan path is written', () => {
  test('an app-relative path lands under the app folder, and a path that leaves it is refused', () => {
    const root = scratchDir('place-');
    const app = join(root, 'seam-app');
    mkdirSync(app);
    expect(placePlanPath(root, app, 'src/pricing/total.ts')).toBe('seam-app/src/pricing/total.ts');
    expect(placePlanPath(root, app, 'seam-app/src/pricing/total.ts')).toBe('seam-app/src/pricing/total.ts');
    expect(() => placePlanPath(root, app, '../plugin/dist/hook.mjs')).toThrow(/not a path inside the app/);
    expect(() => placePlanPath(root, app, '/etc/passwd')).toThrow(/not a path inside the app/);
  });

  test('skeletons are written under the app folder, not the repo root', () => {
    const root = scratchDir('skel-');
    mkdirSync(join(root, '.seam'));
    const app = join(root, 'seam-app');
    mkdirSync(app);
    const ctx: Ctx = {
      root, appRoot: app, dataDir: scratchDir('data-'), pluginRoot: scratchDir('plug-'),
      state: state('skeleton'), plan: { ...plan, appRoot: 'seam-app' }, lock: null, now: new Date(),
    };
    expect(writeSkeletons(ctx)).toMatch(/Wrote/);
    expect(existsSync(join(app, TOTAL))).toBe(true);
    expect(existsSync(join(root, TOTAL))).toBe(false);
  });

  test('a symlink out of the app folder is refused', () => {
    const root = scratchDir('link-');
    mkdirSync(join(root, '.seam'));
    const outside = scratchDir('outside-');
    writeFileSync(join(outside, 'hook.mjs'), 'export {}\n');
    symlinkSync(outside, join(root, 'escape'));
    const ctx: Ctx = {
      root, appRoot: root, dataDir: scratchDir('data-'), pluginRoot: outside,
      state: state('skeleton'), plan, lock: null, now: new Date(),
    };
    const evil = structuredClone(plan);
    const file = evil.seams[0]?.files[0];
    if (file === undefined) throw new Error('no file');
    file.path = 'escape/hook.mjs';
    expect(() => writeSkeletons({ ...ctx, plan: evil })).toThrow(/leaves the app folder/);
  });
});

describe('imports and the describer copy', () => {
  test('a same-folder import is resolved from the file that wrote it', () => {
    expect(importsPath('src/pricing/view.ts', './total', 'src/pricing/total.ts')).toBe(true);
    expect(importsPath('src/greeting/Greeting.tsx', '../pricing/total', 'src/pricing/total.ts')).toBe(true);
    expect(importsPath('src/pricing/view.ts', './total', 'src/other/total.ts')).toBe(false);
  });

  test('the describer is sent to a comment-stripped copy', () => {
    const stripped = withoutComments(TOTAL, 'export function total(a: number, b: number): number {\n  // Step 1: add them\n  return a + b;\n}\n');
    expect(stripped).not.toMatch(/Step 1/);
    expect(stripped).toMatch(/return a \+ b/);
    expect(reviewPath(TOTAL)).toBe(`.seam/review/${TOTAL}`);
  });
});

describe('the exam attributes each file', () => {
  test('one file failing does not mark the other file failed', async () => {
    const root = scratchDir('exam-');
    mkdirSync(join(root, '.seam'));
    const ctx: Ctx = {
      root, appRoot: root, dataDir: scratchDir('data-'), pluginRoot: scratchDir('plug-'),
      state: state('tests'), plan, lock: null, now: new Date(),
    };
    const spawn = (_command: string, _args: readonly string[], opts: { cwd: string }) => {
      const failed = [TOTAL, 'src/greeting/Greeting.tsx'].some((rel) => {
        try {
          return readFileSync(join(opts.cwd, rel), 'utf8').includes('FAILME');
        } catch {
          return false;
        }
      });
      return { status: failed ? 1 : 0, stdout: failed ? 'FAILME' : 'ok', stderr: '' };
    };
    const runs = await vitestRunner(ctx, spawn as never)([
      { path: TOTAL, text: 'export const n = 1;\n' },
      { path: 'src/greeting/Greeting.tsx', text: 'export const n = "FAILME";\n' },
    ]);
    expect(runs.find((run) => run.path === TOTAL)).toMatchObject({ failed: false });
    expect(runs.find((run) => run.path === 'src/greeting/Greeting.tsx')).toMatchObject({ failed: true });
  });
});

describe('a rejected file', () => {
  test('loses the describer account, so the next pass asks for a new one', async () => {
    const app = await makeApp({ phase: 'build', lock: true, files: { [TOTAL]: total() } });
    const run = emptyRun();
    run.tested = [TOTAL];
    run.accounts[TOTAL] = 'It adds two numbers.';
    writeRun(app.root, run);
    const said = recordVerdict(ctxOf(app), TOTAL, ['FAIL P-pricing-1 the sum is wrong']);
    expect(said).toMatch(/not accepted/);
    const after = loadRun(app.root);
    expect(after.accounts[TOTAL]).toBeUndefined();
    after.tested = [TOTAL];
    writeRun(app.root, after);
    const now = loadState(app.root);
    if (now === null) throw new Error('no state');
    expect(nextAction(plan, now, loadRun(app.root))).toMatchObject({ kind: 'describer', file: TOTAL });
  });
});
