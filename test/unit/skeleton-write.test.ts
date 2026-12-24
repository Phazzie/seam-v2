import { existsSync, linkSync, mkdirSync, readdirSync, statSync, symlinkSync, utimesSync } from 'node:fs';
import { expect, test } from 'vitest';
import { checkPlan, skeletonIssues, writeSkeletons } from '../../src/cli/pipeplan.ts';
import { atomicCreate } from '../../src/lib/atomic.ts';
import { makeApp } from '../helpers/app.ts';
import { GREETING, skeletons } from '../helpers/approving.ts';
import { PLAN_TEXT, TOTAL, total } from '../helpers/code.ts';
import { ctxOf, recordOf } from '../helpers/tamper.ts';

const first = 'replacement/' + TOTAL;
const second = 'replacement/' + GREETING;

function fixture(files: Record<string, string> = {}) {
  const plan = { ...JSON.parse(PLAN_TEXT), appRoot: 'replacement', legacyRoot: 'legacy' };
  return makeApp({ phase: 'skeleton', snapshot: true, files: {
    'plan/plan.json': JSON.stringify(plan), 'legacy/src/App.tsx': 'original app', ...files,
  } });
}

test('a later conflict stops the guarded CLI before it writes or accepts any skeleton', async () => {
  const app = await fixture({ [second]: total(), 'replacement/package.json': '{}' });
  const before = recordOf(app);
  const result = await app.cli(['skeleton']);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(second);
  expect(app.read(second)).toBe(total());
  expect(existsSync(app.abs(first))).toBe(false);
  expect(recordOf(app)).toEqual(before);
  expect(app.read('legacy/src/App.tsx')).toBe('original app');
});

test('a file created after preflight wins and no temporary file stays behind', async () => {
  const app = await fixture({ [first]: 'concurrent edit' });
  expect(() => atomicCreate(app.abs(first), 'new skeleton')).toThrow();
  expect(app.read(first)).toBe('concurrent edit');
  expect(readdirSync(app.abs('replacement/src/pricing'))).toEqual(['total.ts']);
});

test('fresh writes and repeats leave unrelated inputs and matching skeletons untouched', async () => {
  const app = await fixture({ 'replacement/package.json': '{}' });
  expect((await app.cli(['skeleton'])).stdout).toContain('Wrote 2 skeletons');
  const stamp = new Date('2020-01-01T00:00:00Z');
  utimesSync(app.abs(first), stamp, stamp);
  const again = await app.cli(['skeleton']);
  expect(again.exitCode).toBe(0);
  expect(again.stdout).toContain('Wrote 0 skeletons');
  expect(statSync(app.abs(first)).mtimeMs).toBe(stamp.getTime());
  expect(app.read('replacement/package.json')).toBe('{}');
  expect(app.read(second)).toContain('SKELETON');
  expect((await app.cli(['advance'])).exitCode).toBe(0);
});

test('older legitimate placeholders survive a partial rerun byte for byte', async () => {
  const original = '\uFEFF' + skeletons()[TOTAL].replaceAll('\n', '\r\n');
  const app = await fixture({ [first]: original });
  const ctx = ctxOf(app);
  expect(writeSkeletons(ctx)).toContain('Wrote 1 skeleton');
  expect(app.read(first)).toBe(original);
  expect(app.read(second)).toContain('SKELETON');
  expect(skeletonIssues(ctx, ctx.plan!)).toEqual([]);
});

test.each(['replacement', 'replacement/src/greeting'])('a junction at %s is not a skeleton destination', async path => {
  const app = await fixture();
  const target = path === 'replacement' ? 'legacy' : 'replacement/other';
  mkdirSync(app.abs(target), { recursive: true });
  if (path !== 'replacement') mkdirSync(app.abs('replacement/src'), { recursive: true });
  symlinkSync(app.abs(target), app.abs(path), 'junction');
  expect(() => writeSkeletons(ctxOf(app))).toThrow(/link|directory/);
  expect(existsSync(app.abs(first))).toBe(false);
  expect(existsSync(app.abs(second))).toBe(false);
});

test('a hard-linked skeleton and a file blocking a parent directory are refused', async () => {
  const app = await fixture({ [second]: skeletons()[GREETING] });
  linkSync(app.abs(second), app.abs('legacy/old.tsx'));
  expect(() => writeSkeletons(ctxOf(app))).toThrow(/link/);
  expect(existsSync(app.abs(first))).toBe(false);
  const blocked = await fixture({ 'replacement/src/greeting': 'existing notes' });
  expect(() => writeSkeletons(ctxOf(blocked))).toThrow(/directory/);
  expect(existsSync(blocked.abs(first))).toBe(false);
});

test.each([first, TOTAL + '/child.ts'])('conflicting plan destinations fail before writes (%s)', async path => {
  const app = await fixture();
  const ctx = ctxOf(app);
  ctx.plan!.seams[1].files[0].path = path;
  expect(() => writeSkeletons(ctx)).toThrow(/conflict/i);
  expect(existsSync(app.abs(first))).toBe(false);
});

test('the guarded planner checks contracts in the replacement as well as the repository', async () => {
  const app = await fixture({ 'replacement/contracts/money.ts': 'export const total = () => 5;' });
  expect(() => checkPlan(ctxOf(app))).toThrow(/replacement\/contracts\/money.ts: contracts may not contain code/);
});

test('an existing linked skeleton cannot be approved by skipping the write command', async () => {
  const app = await fixture({ [first]: skeletons()[TOTAL], [second]: skeletons()[GREETING] });
  linkSync(app.abs(first), app.abs('legacy/linked.ts'));
  const ctx = ctxOf(app);
  expect(skeletonIssues(ctx, ctx.plan!).join(' ')).toContain('unlinked');
  expect((await app.cli(['advance'])).exitCode).toBe(1);
});
