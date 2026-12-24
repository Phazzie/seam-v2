// Planning commands: check the plan, write skeletons, move the phase, check the tests, show the freeze page.
import { lstatSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { rel, resolveReal } from '../lib/paths.ts';
import type { Plan } from '../formats/plan.ts';
import { loadRun } from '../formats/run.ts';
import { atomicCreate } from '../lib/atomic.ts';
import { normalize } from '../lib/text.ts';
import { logLine } from '../lib/log.ts';
import { contractIssues } from './contract-issues.ts';
import { updateStateLocked, withLock } from '../lib/store.ts';
import { advance } from '../pipeline/advance.ts';
import type { ExamRunner } from '../pipeline/exam.ts';
import { examProblems } from '../pipeline/exam.ts';
import { freezePage } from '../pipeline/page.ts';
import { orderProblems } from '../pipeline/order.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { plannedFiles } from '../pipeline/planfiles.ts';
import { requireCaptures } from './service-proof.ts';
import { skeletonsOf, SKELETON_THROW } from '../pipeline/skeleton.ts';
import { legacyIssues, rebuildIssues } from './inventory.ts';
import { coverageProblems } from './promises.ts';
import { parseTrace, uncovered } from '../pipeline/trace.ts';
import { vagueSteps } from '../pipeline/vague.ts';
import type { Ctx } from '../types.ts';
import { acceptLocked } from './accept.ts';
import { readJson, readText } from './pipeio.ts';

/** The plan, or a refusal when there is none. */
function planOf(ctx: Ctx): Plan {
  if (ctx.plan === null) throw new Error('There is no plan (plan/plan.json), so there is nothing to check.');
  return ctx.plan;
}

/** Feature lines nothing covers, when a features list exists. */
function featureIssues(ctx: Ctx, plan: Plan): string[] {
  const features = readText(ctx.root, 'plan/FEATURES.md');
  if (features === null) return ['plan/FEATURES.md is missing, so no feature can be traced to a promise'];
  const raw = readJson(ctx.root, 'plan/trace.json');
  const trace = raw === null ? [] : parseTrace(raw);
  return uncovered(plan, features, trace);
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

function planIssues(ctx: Ctx, plan: Plan): string[] {
  return [...vagueSteps(plan), ...orderProblems(plan), ...placementIssues(ctx, plan),
    ...contractIssues(ctx.root, ctx.appRoot), ...featureIssues(ctx, plan), ...legacyIssues(ctx), ...rebuildIssues(ctx)];
}

/** Earlier templates used the shorter placeholder. Never rewrite a valid project to update it. */
function matchesSkeleton(source: string, expected: string): boolean {
  return normalize(source).replaceAll("throw new Error('Not built yet');", SKELETON_THROW).trimEnd() === expected.trimEnd();
}

/** Refuse a substituted header, changed promise or prefilled body before locking the plan. */
export function skeletonIssues(ctx: Ctx, plan: Plan): string[] {
  try {
    return missingSkeletons(ctx, plan).map(({ key }) => key + ' is missing its planned skeleton.');
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
}

export function checkPlan(ctx: Ctx): string {
  const issues = planIssues(ctx, planOf(ctx));
  if (issues.length) throw new Error('The plan has problems. ' + issues.join(' '));
  return 'The plan checks out.';
}

/** Check every destination before the first write. A linked app folder can point back to the original app. */
function missingSkeletons(ctx: Ctx, plan: Plan) {
  const files = skeletonsOf(plan).map(({ path, text }) => ({ key: destination(ctx, path), text }));
  const names = new Set(files.map(file => file.key.toLowerCase()));
  if (names.size !== files.length) throw new Error('Conflicting skeleton paths name the same file.');
  return files.filter(({ key, text }) => {
    const parts = key.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/');
      if (names.has(dir.toLowerCase())) throw new Error('Conflicting skeleton paths: ' + dir + ' is also a directory.');
      const info = lstatSync(join(ctx.root, dir), { throwIfNoEntry: false });
      if (info && !info.isDirectory()) throw new Error('Expected an unlinked directory at ' + dir);
    }
    const info = lstatSync(join(ctx.root, key), { throwIfNoEntry: false });
    if (!info) return true;
    if (!info.isFile() || info.nlink !== 1) throw new Error('Expected an unlinked file at ' + key);
    if (!matchesSkeleton(readText(ctx.root, key) ?? '', text)) {
      throw new Error('Refusing to overwrite ' + key + '. Use a separate replacement folder or reconcile the existing file first.');
    }
    return false;
  });
}

/** Only create missing skeletons. Matching skeletons stay intact, including on interrupted reruns. */
export function writeSkeletons(ctx: Ctx): string {
  if (ctx.state.phase !== 'skeleton') throw new Error(`Skeletons are written in the skeleton phase (this project is in the ${ctx.state.phase} phase).`);
  return withLock(ctx.root, () => {
    const files = missingSkeletons(ctx, planOf(ctx));
    for (const { key, text } of files) {
      const abs = join(ctx.root, key);
      mkdirSync(dirname(abs), { recursive: true });
      atomicCreate(abs, text);
      acceptLocked(ctx, key);
    }
    const message = `Wrote ${files.length} skeleton${files.length === 1 ? '' : 's'}.`;
    logLine(ctx.root, message);
    return message;
  });
}

/** Move to the next phase when the script's checks pass. Freeze, flips and cutover stay with the owner. */
export function advancePhase(ctx: Ctx): string {
  const plan = ctx.plan;
  if (['probe', 'plan2', 'skeleton'].includes(ctx.state.phase)) requireCaptures(ctx);
  const move = advance({
    phase: ctx.state.phase,
    hasServices: !!plan?.seams.some(s => s.services.length),
    probesDone: true,
    planOk: plan !== null && (ctx.state.phase !== 'plan2' || !planIssues(ctx, plan).length),
    skeletonsWritten: plan !== null && (ctx.state.phase !== 'skeleton' || !skeletonIssues(ctx, plan).length),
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
  const problems = coverageProblems(ctx);
  if (!problems.length && run !== undefined) problems.push(...await examProblems(plan, loadRun(ctx.root).exemptions, run));
  if (problems.length) throw new Error('The tests have problems. ' + problems.join(' '));
  return 'The tests check out.';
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
    addresses: run.probes.map((probe) => probe.address + ' (HTTP ' + probe.status + ')'),
  });
}
