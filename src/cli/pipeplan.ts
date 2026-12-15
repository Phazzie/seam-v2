// Planning commands: check the plan, write skeletons, move the phase, check the tests, show the freeze page.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { rel, resolveReal } from '../lib/paths.ts';
import type { Plan } from '../formats/plan.ts';
import { loadRun } from '../formats/run.ts';
import { atomicWrite } from '../lib/atomic.ts';
import { logLine } from '../lib/log.ts';
import { contractProblems } from '../lib/rules.ts';
import { updateStateLocked, withLock } from '../lib/store.ts';
import { advance } from '../pipeline/advance.ts';
import type { ExamRunner } from '../pipeline/exam.ts';
import { examProblems } from '../pipeline/exam.ts';
import { freezePage } from '../pipeline/page.ts';
import { orderProblems } from '../pipeline/order.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { plannedFiles } from '../pipeline/planfiles.ts';
import { servicesOf } from '../pipeline/probe.ts';
import { skeletonsOf } from '../pipeline/skeleton.ts';
import { surveyGaps } from '../pipeline/survey.ts';
import { testProblems } from '../pipeline/testscan.ts';
import { parseTrace, uncovered } from '../pipeline/trace.ts';
import { vagueSteps } from '../pipeline/vague.ts';
import type { Ctx } from '../types.ts';
import { acceptLocked } from './accept.ts';
import { listFiles, readJson, readText } from './pipeio.ts';

/** The plan, or a refusal when there is none. */
function planOf(ctx: Ctx): Plan {
  if (ctx.plan === null) throw new Error('There is no plan (plan/plan.json), so there is nothing to check.');
  return ctx.plan;
}

/** Problems in every contract file. A contract that holds code is named. */
function contractIssues(ctx: Ctx): string[] {
  return listFiles(ctx.root, 'contracts').filter((path) => path.endsWith('.ts')).flatMap((path) => {
    const text = readText(ctx.root, path) ?? '';
    return contractProblems(text).map((problem) => `${path}: ${problem}`);
  });
}

/** Feature lines nothing covers, when a features list exists. */
function featureIssues(ctx: Ctx, plan: Plan): string[] {
  const features = readText(ctx.root, 'plan/FEATURES.md');
  if (features === null) return ['plan/FEATURES.md is missing, so no feature can be traced to a promise'];
  const raw = readJson(ctx.root, 'plan/trace.json');
  const trace = raw === null ? [] : parseTrace(raw);
  return uncovered(plan, features, trace);
}

/** Routes of the old app that the inventory never mentions. */
function legacyIssues(ctx: Ctx): string[] {
  const legacy = ctx.plan?.legacyRoot ?? ctx.legacyRoot;
  if (legacy === null || legacy === undefined) return [];
  const inventory = readText(ctx.root, 'plan/inventory.md') ?? '';
  return surveyGaps(inventory, listFiles(ctx.root, legacy)).map((path) => `the inventory does not mention ${path}`);
}

/** Plan paths that would be written outside the app folder, or into a protected place. */
function placementIssues(ctx: Ctx, plan: Plan): string[] {
  const problems: string[] = [];
  for (const { file } of plannedFiles(plan)) {
    try {
      placePlanPath(ctx.root, ctx.appRoot, file.path);
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
    }
  }
  return problems;
}

/**
 * The repo-relative path a plan file is written to, after the real path is checked.
 * A symlink that leaves the app folder, or that lands in the seam data folder, is refused.
 */
export function destination(ctx: Ctx, planPath: string): string {
  const key = placePlanPath(ctx.root, ctx.appRoot, planPath);
  const real = resolveReal(ctx.root, key);
  if (rel(resolveReal(ctx.root, ctx.appRoot || '.'), real) === null) throw new Error(`${planPath} leaves the app folder, so it cannot be written.`);
  if (rel(resolveReal(ctx.root, ctx.dataDir), real) !== null) throw new Error(`${planPath} is in the seam data folder, so it cannot be written.`);
  return key;
}

/** The plan's problems, or a sentence that it checks out. */
export function checkPlan(ctx: Ctx): string {
  const plan = planOf(ctx);
  const problems = [...vagueSteps(plan), ...orderProblems(plan), ...placementIssues(ctx, plan), ...contractIssues(ctx), ...featureIssues(ctx, plan), ...legacyIssues(ctx)];
  return problems.length === 0 ? 'The plan checks out.' : `The plan has problems:\n${problems.map((problem) => `  ${problem}`).join('\n')}`;
}

/** Write every skeleton. Only in the skeleton phase, and only the files the plan says a builder will fill. */
export function writeSkeletons(ctx: Ctx): string {
  if (ctx.state.phase !== 'skeleton') throw new Error(`Skeletons are written in the skeleton phase (this project is in the ${ctx.state.phase} phase).`);
  const files = skeletonsOf(planOf(ctx));
  withLock(ctx.root, () => {
    for (const file of files) {
      const key = destination(ctx, file.path);
      const abs = join(ctx.root, key);
      mkdirSync(dirname(abs), { recursive: true });
      atomicWrite(abs, file.text);
      acceptLocked(ctx, key);
    }
    logLine(ctx.root, `Wrote ${files.length} skeletons.`);
  });
  return `Wrote ${files.length} skeletons.`;
}

/** Move to the next phase when the script's checks pass. Freeze, flips and cutover stay with the owner. */
export function advancePhase(ctx: Ctx): string {
  const plan = ctx.plan;
  const move = advance({
    phase: ctx.state.phase,
    hasServices: plan !== null && servicesOf(plan).length > 0,
    probesDone: plan === null || servicesOf(plan).filter((service) => !service.mutating).every((service) => loadRun(ctx.root).probes.some((probe) => probe.address === service.address)),
    planOk: plan !== null && checkPlan(ctx) === 'The plan checks out.',
    skeletonsWritten: plan !== null && skeletonsOf(plan).every((file) => readText(ctx.root, placePlanPath(ctx.root, ctx.appRoot, file.path)) !== null),
  });
  if (!move.ok) throw new Error(move.said);
  withLock(ctx.root, () => {
    updateStateLocked(ctx.root, ctx.dataDir, (state) => ({ ...state, phase: move.next }));
    logLine(ctx.root, move.said);
  });
  return move.said;
}

/** The static test check, plus the skeleton and hollow runs when a runner is given. */
export async function checkTests(ctx: Ctx, run?: ExamRunner): Promise<string> {
  const plan = planOf(ctx);
  const problems = listFiles(ctx.root, 'tests').filter((path) => /\.(?:tsx|ts|jsx|js)$/.test(path)).flatMap((path) => testProblems(path, readText(ctx.root, path) ?? ''));
  if (run !== undefined) problems.push(...await examProblems(plan, loadRun(ctx.root).exemptions, run));
  return problems.length === 0 ? 'The tests check out.' : `The tests have problems:\n${problems.map((problem) => `  ${problem}`).join('\n')}`;
}

/** The plain-English freeze page. */
export function showFreezePage(ctx: Ctx): string {
  const plan = planOf(ctx);
  const run = loadRun(ctx.root);
  const features = readText(ctx.root, 'plan/FEATURES.md') ?? '';
  const raw = readJson(ctx.root, 'plan/trace.json');
  return freezePage({
    plan,
    vague: vagueSteps(plan),
    uncovered: features === '' ? ['plan/FEATURES.md is missing'] : uncovered(plan, features, raw === null ? [] : parseTrace(raw)),
    exemptions: run.exemptions,
    addresses: run.probes.map((probe) => probe.address),
  });
}
