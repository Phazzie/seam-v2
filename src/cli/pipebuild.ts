// The build loop's commands. They record what happened. A file is done only after the grade and
// the checker both pass, and only the script writes that down.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Run } from '../formats/run.ts';
import { loadRun, writeRun } from '../formats/run.ts';
import type { SeamState } from '../formats/state.ts';
import { atomicWrite } from '../lib/atomic.ts';
import { logLine } from '../lib/log.ts';
import { updateStateLocked, withLock } from '../lib/store.ts';
import { gradeFile } from '../pipeline/grade.ts';
import { frozenInputs, proofKey } from './proof.ts';
import { runPromises } from './verify.ts';
import { verifyControls } from './pipeexam.ts';
import { sameFingerprints } from './pending.ts';
import { loadState } from '../formats/state.ts';
import { findPlanned } from '../pipeline/planfiles.ts';
import { builderPrompt, checkerPrompt, describerPrompt, makeToken } from '../pipeline/prompt.ts';
import { reviewPath, withoutComments } from '../pipeline/strip.ts';
import { skeletonText } from '../pipeline/skeleton.ts';
import { nextAction, parkSet, triesFor } from '../pipeline/turn.ts';
import type { Ctx } from '../types.ts';
import { acceptLocked } from './accept.ts';
import { destination } from './pipeplan.ts';
import { readText } from './pipeio.ts';

const RUN_PATH = '.seam/run.json';

/** Remember the run record and the log line. The caller holds the project lock. */
export function keepRun(ctx: Ctx, run: Run, said: string): void {
  writeRun(ctx.root, run);
  acceptLocked(ctx, RUN_PATH);
  logLine(ctx.root, said);
}

/** Put `path` back to its skeleton. The caller holds the project lock. */
export function resetToSkeleton(ctx: Ctx, path: string): void {
  const planned = ctx.plan === null ? null : findPlanned(ctx.plan, path);
  if (planned === null) return;
  const abs = join(ctx.root, destination(ctx, path));
  mkdirSync(dirname(abs), { recursive: true });
  atomicWrite(abs, skeletonText(planned.seam.id, planned.file));
  acceptLocked(ctx, destination(ctx, path));
}

/** Park `path` and everything that imports it, and reset `path` itself. Mutates `state` and `run`. */
export function parkFile(ctx: Ctx, state: SeamState, run: Run, path: string): void {
  if (ctx.plan === null) return;
  for (const file of parkSet(ctx.plan, path)) {
    if (!state.parked.includes(file)) state.parked.push(file);
    state.done = state.done.filter((done) => done !== file);
    run.tested = run.tested.filter((tested) => tested !== file);
    delete run.accounts[file];
    delete run.proofs[file];
    const note = file === path ? 'parked after its tries were used' : `waiting on ${path}`;
    run.notes[file] = [...(run.notes[file] ?? []), note];
  }
  resetToSkeleton(ctx, path);
  run.offered = null;
}

/** What to do next, and the instructions for that role. `seam resume` uses this same door. */
export function offerNext(ctx: Ctx): string {
  if (ctx.state.phase !== 'build') throw new Error(`The build loop runs in the build phase (this project is in the ${ctx.state.phase} phase).`);
  if (ctx.plan === null || ctx.lock === null) throw new Error('The build has no plan or no lock.');
  frozenInputs(ctx);
  // A file edited after review must go through the complete build loop again.
  const prior = loadRun(ctx.root);
  if (ctx.state.turn.agentId && ctx.state.turn.file) {
    return ctx.state.turn.file + ' is already assigned to ' + ctx.state.turn.agentId + '. Run seam grade when the file is ready.';
  }
  const stale = [...ctx.state.done, ...prior.tested].filter(path => prior.proofs[path]?.key !== proofKey(ctx, path));
  let state = ctx.state;
  if (stale.length) {
    withLock(ctx.root, () => {
      for (const path of stale) {
        delete prior.proofs[path];
        delete prior.accounts[path];
      }
      prior.tested = prior.tested.filter(file => !stale.includes(file));
      updateStateLocked(ctx.root, ctx.dataDir, s => (state = { ...s, done: s.done.filter(file => !stale.includes(file)) }));
      keepRun(ctx, prior, 'Review expired for ' + stale.join(', '));
    });
  }
  const action = nextAction(ctx.plan, state, prior);
  if (action.kind === 'idle') return action.reason;
  if (action.kind === 'describer') {
    const key = destination(ctx, action.file);
    const text = readText(ctx.root, key);
    if (text === null) throw new Error(`${action.file} is not on disk, so there is nothing to describe.`);
    const review = reviewPath(action.file);
    withLock(ctx.root, () => {
      const abs = join(ctx.root, review);
      mkdirSync(dirname(abs), { recursive: true });
      atomicWrite(abs, withoutComments(action.file, text));
      acceptLocked(ctx, review);
    });
    return `${describerPrompt(action.file, review)}\nWhen it answers, run: seam note ${action.file} <what it said>`;
  }
  if (action.kind === 'checker') {
    const planned = findPlanned(ctx.plan, action.file);
    if (planned === null) throw new Error(`${action.file} is not in the plan.`);
    return `${checkerPrompt(action.file, planned.file, action.account)}\nThen run: seam verdict ${action.file} <PASS or FAIL ...>`;
  }
  const token = makeToken();
  withLock(ctx.root, () => {
    const run = loadRun(ctx.root);
    run.offered = action.file;
    updateStateLocked(ctx.root, ctx.dataDir, (state) => ({ ...state, turn: { agentId: null, file: action.file, startedAt: ctx.now.toISOString() } }));
    keepRun(ctx, run, `Offered ${action.file} to a builder (try ${action.tryNumber} of ${action.of}).`);
  });
  const planned = findPlanned(ctx.plan, action.file);
  if (planned === null) throw new Error(`${action.file} is not in the plan.`);
  return [`Token: ${token}`, builderPrompt(planned.file, action.file, action.note), 'After the builder starts, run seam claim <its agent id> before it writes.'].join('\n');
}

/** Bind the builder's agent id to the file `seam next` offered. Until this, the guard lets it write nothing. */
export function claimTurn(ctx: Ctx, agentId: string | undefined): string {
  if (agentId === undefined || !/^[\w-]{1,80}$/.test(agentId)) throw new Error('seam claim needs the builder\'s agent id (letters, numbers and dashes).');
  let said = '';
  withLock(ctx.root, () => {
    updateStateLocked(ctx.root, ctx.dataDir, (state) => {
      if (state.turn.file === null) throw new Error('No file has been offered. Run seam next first.');
      if (state.turn.agentId !== null) throw new Error(`${state.turn.file} is already claimed by ${state.turn.agentId}.`);
      said = `Claimed ${state.turn.file} for ${agentId}.`;
      return { ...state, turn: { ...state.turn, agentId } };
    });
    logLine(ctx.root, said);
  });
  return said;
}

/**
 * Accept old command lines for compatibility, but never use their words as test evidence.
 * Run outside the project lock. Check both the inputs and the assignment again before committing.
 */
export function gradeOffered(ctx: Ctx): string {
  if (!ctx.plan || !ctx.lock || ctx.state.phase !== 'build') throw new Error('There is nothing to grade until the plan is frozen.');
  const { file: offered, agentId, startedAt } = ctx.state.turn;
  if (!offered || !agentId) throw new Error('A builder must claim the file before grading.');
  const planned = findPlanned(ctx.plan, offered);
  if (!planned) throw new Error('The offered file is missing from the plan.');
  const before = frozenInputs(ctx);
  const key = destination(ctx, offered);
  const text = readText(ctx.root, key);
  if (text === null) throw new Error(offered + ' is missing.');
  const ids = planned.file.promises.map(p => p.id);
  const measured = runPromises(ctx, ids);
  const grade = gradeFile(offered, text, ctx.lock, ctx.plan, measured, key);
  if (grade.ok) verifyControls(ctx, planned);
  withLock(ctx.root, () => {
    const current = loadState(ctx.root);
    if (current?.phase !== 'build' || current.turn.file !== offered || current.turn.agentId !== agentId ||
        current.turn.startedAt !== startedAt || !sameFingerprints(before, frozenInputs(ctx))) {
      throw new Error('The build changed during grading. Discarded the results.');
    }
    const run = loadRun(ctx.root);
    if (grade.ok) {
      run.proofs[offered] = { key: proofKey(ctx, offered), ids };
      delete run.accounts[offered];
      if (!run.tested.includes(offered)) run.tested.push(offered);
      run.offered = null;
      updateStateLocked(ctx.root, ctx.dataDir, (state) => ({ ...state, turn: { agentId: null, file: null, startedAt: null } }));
      keepRun(ctx, run, `${offered} passed its tests.`);
      return;
    }
    updateStateLocked(ctx.root, ctx.dataDir, (state) => {
      const strikes = (state.strikes[offered] ?? 0) + 1;
      run.notes[offered] = [...(run.notes[offered] ?? []), grade.feedback || grade.problems.join('; ')];
      if (ctx.plan !== null && strikes >= triesFor(ctx.plan, offered)) parkFile(ctx, state, run, offered);
      state.strikes[offered] = strikes;
      state.turn = { agentId: null, file: null, startedAt: null };
      return state;
    });
    keepRun(ctx, run, grade.problems.join('; '));
  });
  if (!grade.ok) throw new Error(grade.problems.join('\n'));
  return `${offered} passed. Next: seam next, for the describer.`;
}
