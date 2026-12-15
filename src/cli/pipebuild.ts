// The build loop's commands. They record what happened. A file is done only after the grade and
// the checker both pass, and only the script writes that down.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Run } from '../formats/run.ts';
import { loadRun, writeRun } from '../formats/run.ts';
import type { SeamState } from '../formats/state.ts';
import { atomicWrite } from '../lib/atomic.ts';
import { LOG_PATH, logLine } from '../lib/log.ts';
import { updateStateLocked, withLock } from '../lib/store.ts';
import { gradeFile, resultsFromText } from '../pipeline/grade.ts';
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
  acceptLocked(ctx, LOG_PATH);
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
  const action = nextAction(ctx.plan, ctx.state, loadRun(ctx.root));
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
    acceptLocked(ctx, LOG_PATH);
  });
  return said;
}

/** Grade the offered file from `PASS P-id` / `FAIL P-id message` lines. */
export function gradeOffered(ctx: Ctx, resultLines: readonly string[]): string {
  if (ctx.plan === null || ctx.lock === null) throw new Error('There is nothing to grade until the plan is frozen.');
  const offered = ctx.state.turn.file ?? loadRun(ctx.root).offered;
  if (offered === null) throw new Error('No file is being built. Run seam next first.');
  const key = destination(ctx, offered);
  const text = readText(ctx.root, key);
  if (text === null) throw new Error(`${offered} is not on disk, so it cannot be graded.`);
  const grade = gradeFile(offered, text, ctx.lock, ctx.plan, resultsFromText(resultLines.join('\n')), key);
  withLock(ctx.root, () => {
    const run = loadRun(ctx.root);
    if (grade.ok) {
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
  return grade.ok ? `${offered} passed. Next: seam next, for the describer.` : grade.problems.join('\n');
}
