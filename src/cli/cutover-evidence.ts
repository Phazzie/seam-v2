import { z } from 'zod';
import { loadRun } from '../formats/run.ts';
import { withLock } from '../lib/store.ts';
import { locate } from '../lib/lockfiles.ts';
import { testFiles } from './promises.ts';
import { hash } from '../lib/text.ts';
import { buildable } from '../pipeline/planfiles.ts';
import { missingSeams, unticked } from '../pipeline/cutover.ts';
import type { Ctx } from '../types.ts';
import { keepRun } from './pipebuild.ts';
import { readJson, readText } from './pipeio.ts';
import { frozenInputs } from './proof.ts';
import { runPromises } from './verify.ts';

const line = z.string().trim().min(1).max(500).regex(/^[^\p{Cc}\p{Cf}\u2028\u2029]+$/u);
const review = z.strictObject({
  owner: line, schema: line, accounts: line, backup: line, migration: line, rollback: line, newWrites: line,
});
const key = 'plan/cutover.json';
const rebuild = (ctx: Ctx) => Boolean(ctx.legacyRoot ?? ctx.plan?.legacyRoot);

const rollbackSuite = /(?:^|\/)tests\/cutover\/rollback\.(?:test|spec)\.[jt]sx?$/;

export function requireRehearsalPlan(ctx: Ctx) {
  if (!rebuild(ctx)) return;
  if (!testFiles(ctx).some(path => rollbackSuite.test(path))) {
    throw new Error('Before freeze, add tests/cutover/rollback.test.ts. See docs/templates/CUTOVER.md.');
  }
  instructions(ctx, false);
}

function instructions(ctx: Ctx, frozen = true) {
  if (!ctx.plan?.config.includes(key) || locate(ctx.root, ctx.plan.appRoot, key)?.key !== key ||
      (frozen && ctx.lock?.files[key]?.kind !== 'whole')) {
    throw new Error('Freeze plan/cutover.json in plan.config before a rebuild rehearsal. See docs/templates/CUTOVER.md.');
  }
  const parsed = review.safeParse(readJson(ctx.root, key));
  if (!parsed.success) throw new Error('Check the required fields in plan/cutover.json. See docs/templates/CUTOVER.md.');
  return parsed.data;
}

function revision(ctx: Ctx) {
  const run = loadRun(ctx.root);
  return hash(JSON.stringify(['cutover-v1', ctx.lock, frozenInputs(ctx), run.live, run.proofs]));
}

/** Clear old evidence before running code. Only a complete run on the same inputs earns a receipt. */
export function rehearse(ctx: Ctx): void {
  if (!rebuild(ctx)) return;
  if (!ctx.plan || ctx.state.phase !== 'flip') throw new Error('Rehearse a rebuild in the flip phase.');
  const plan = ctx.plan;
  withLock(ctx.root, () => {
    const run = loadRun(ctx.root);
    delete run.rehearsal;
    keepRun(ctx, run, 'Started offline cutover rehearsal.');
  });
  instructions(ctx);
  const before = revision(ctx);
  const ids = buildable(plan).flatMap(({file}) => file.promises.map(p=>p.id));
  const { proofs } = loadRun(ctx.root);
  const expected = new Map(buildable(plan).flatMap(({ file }) =>
    file.promises.map(({id}) => [id, proofs[file.path]?.caseSets?.[id]] as const)));
  let rows: ReturnType<typeof runPromises>;
  try {
    rows = runPromises(ctx, ids, undefined, true);
  } catch (error) {
    throw new Error('Cutover rehearsal failed. ' + (error instanceof Error ? error.message : 'Check the offline suite.'));
  }
  for (const row of rows) {
    if (!row.passed || row.caseSet !== expected.get(row.id)) {
      throw new Error('Cutover rehearsal failed. Recheck the graded cases for ' + row.id);
    }
  }
  const suites = [...new Set(rows.flatMap(row => row.suites.map(s=>s.path)))].filter(path => rollbackSuite.test(path));
  if (!suites.length) throw new Error('Run a named promise in tests/cutover/rollback.test.ts on synthetic data.');
  withLock(ctx.root, () => {
    if (before !== revision(ctx)) throw new Error('Inputs changed during the cutover rehearsal.');
    const run = loadRun(ctx.root);
    run.rehearsal = { revision: before, at: Date.now(), suites };
    keepRun(ctx, run, 'Passed offline cutover rehearsal for ' + before);
  });
}

export function cutoverEvidence(ctx: Ctx): string {
  const text = readText(ctx.root, 'CUTOVER.md');
  if (text === null || !ctx.plan) throw new Error('Run seam cutover first. CUTOVER.md or plan missing.');
  const left = [...unticked(text), ...missingSeams(text, ctx.plan.seams.map(s=>s.id))];
  if (left.length) throw new Error('Missing, duplicated or unticked: ' + left.join(', '));
  if (!rebuild(ctx)) return 'New project. No replacement rehearsal claimed.';
  const proof = loadRun(ctx.root).rehearsal;
  if (!proof || proof.revision !== revision(ctx)) throw new Error('Missing or stale rehearsal. Run seam cutover.');
  return [
    'Offline rehearsal ' + proof.revision, ...proof.suites,
    ...Object.entries(instructions(ctx)).map(([label, value])=>label + ' — ' + value),
    'Inspect the rollback assertions. Passing tests cannot establish production recovery.',
  ].join('\n');
}
