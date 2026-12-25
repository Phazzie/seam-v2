// The describer's paragraph and the checker's verdict. Both are recorded by the script, from the
// words the main session passes back. Neither one can mark a file done on its own.
import type { FilePlan } from '../formats/plan.ts';
import { loadRun } from '../formats/run.ts';
import { loadState } from '../formats/state.ts';
import { measureFile } from './measure.ts';
import { sameFingerprints } from './pending.ts';
import { updateStateLocked, withLock } from '../lib/store.ts';
import { checkCitations } from '../pipeline/citations.ts';
import { reviewPath, withoutComments } from '../pipeline/strip.ts';
import { frozenInputs, proofKey } from './proof.ts';
import { hash } from '../lib/text.ts';
import { findPlanned } from '../pipeline/planfiles.ts';
import { parseVerdict, verdictProblems } from '../pipeline/verdict.ts';
import type { Ctx } from '../types.ts';
import { triesFor } from '../pipeline/turn.ts';
import { readText } from './pipeio.ts';
import { destination } from './pipeplan.ts';
import { keepRun, parkFile } from './pipebuild.ts';

/** Save what the describer said, so the checker can compare it with the file. */
export function recordNote(ctx: Ctx, file: string | undefined, words: readonly string[]): string {
  if (file === undefined || words.length === 0) throw new Error('seam note needs a file and the describer\'s paragraph.');
  const account = words.join(' ').trim();
  if (!account) throw new Error('The review cannot be blank.');
  if (account.length > 2000) throw new Error('The describer\'s paragraph is over 2000 characters. Ask for a shorter one.');
  withLock(ctx.root, () => {
    const run = loadRun(ctx.root);
    if (!run.tested.includes(file)) throw new Error(`${file} has not passed its tests, so there is nothing for the describer to account for.`);
    frozenInputs(ctx);
    const text = readText(ctx.root, destination(ctx, file));
    if (text === null || run.proofs[file]?.key !== proofKey(ctx, file)) throw new Error('Tests are missing or stale. Run seam next.');
    if (readText(ctx.root, reviewPath(file)) !== withoutComments(file, text)) throw new Error('Get a fresh describer copy with seam next.');
    run.accounts[file] = account;
    keepRun(ctx, run, `Recorded the describer's account of ${file}.`);
  });
  return `Recorded the account of ${file}. Next: seam next, for the checker.`;
}

/** The file the verdict is about, or a refusal. */
function fileOf(ctx: Ctx, file: string): FilePlan {
  const planned = ctx.plan === null ? null : findPlanned(ctx.plan, file);
  if (planned === null) throw new Error(`${file} is not in the plan.`);
  return planned.file;
}

/** Accept a checker's PASS (and mark the file done) or FAIL (and count a strike). */
export function recordVerdict(ctx: Ctx, file: string | undefined, words: readonly string[]): string {
  if (file === undefined) throw new Error('seam verdict needs the file, then PASS with step:line cites, or FAIL and a reason.');
  if (ctx.plan === null) throw new Error('There is no plan.');
  const planned = fileOf(ctx, file);
  const text = readText(ctx.root, destination(ctx, file));
  if (text === null) throw new Error(`${file} is not on disk, so it cannot be checked.`);
  const verdict = parseVerdict(words.join(' '));
  const problems = verdictProblems(planned, verdict);
  let said = '';
  withLock(ctx.root, () => {
    const run = loadRun(ctx.root);
    if (!run.tested.includes(file)) throw new Error(`${file} is not waiting on a checker.`);
    if (verdict.pass && problems === null) {
      frozenInputs(ctx);
      const proof = run.proofs[file];
      if (!proof || proof.key !== proofKey(ctx, file) || readText(ctx.root, destination(ctx, file)) !== text)
        throw new Error('This version of the file has no passing grade. Run seam next.');
      if (!run.accounts[file]?.trim()) throw new Error('The independent description is missing. Run seam next.');
      checkCitations(planned, text, verdict);
      proof.review = words.join(' ');
      proof.account = run.accounts[file];
      run.tested = run.tested.filter((tested) => tested !== file);
      delete run.accounts[file];
      updateStateLocked(ctx.root, ctx.dataDir, (state) => ({
        ...state,
        done: state.done.includes(file) ? state.done : [...state.done, file],
        strikes: { ...state.strikes, [file]: 0 },
      }));
      said = `${file} is done (${hash(text).slice(0, 12)}).`;
      keepRun(ctx, run, said);
      return;
    }
    delete run.proofs[file];
    const reason = problems ?? (verdict.pass ? 'the checker did not cite every step' : verdict.reason);
    delete run.accounts[file];
    updateStateLocked(ctx.root, ctx.dataDir, (state) => {
      const strikes = (state.strikes[file] ?? 0) + 1;
      run.notes[file] = [...(run.notes[file] ?? []), reason];
      if (state.phase === 'build' && ctx.plan !== null && strikes >= triesFor(ctx.plan, file)) parkFile(ctx, state, run, file);
      else run.tested = run.tested.filter((tested) => tested !== file);
      state.strikes[file] = strikes;
      return state;
    });
    said = `${file} was not accepted: ${reason}`;
    keepRun(ctx, run, said);
  });
  if (!verdict.pass || problems) throw new Error(said);
  return said;
}

/** Reopen only the requested file for review. Never grant a builder turn or roll back the phase. */
export function recheck(ctx: Ctx, file: string | undefined): string {
  if (!file || ctx.state.phase !== 'flip') throw new Error('Use seam recheck <file> during the flip phase.');
  if (ctx.state.parked.includes(file)) throw new Error('Cannot recheck a parked file.');
  const prior = loadRun(ctx.root);
  if (prior.tested.some(path => path !== file)) throw new Error('Finish the pending review with seam next first.');
  const { before, ids, grade, caseSets } = measureFile(ctx, file);
  if (!grade.ok) throw new Error(grade.problems.join('\n'));
  withLock(ctx.root, () => {
    const state = loadState(ctx.root);
    const run = loadRun(ctx.root);
    if (state?.phase !== 'flip' || state.parked.includes(file) || JSON.stringify(run) !== JSON.stringify(prior)
      || !sameFingerprints(before, frozenInputs(ctx))) throw new Error('The project changed during verification. Discarded the results.');
    run.proofs[file] = { key: proofKey(ctx, file), ids, caseSets };
    delete run.accounts[file];
    run.tested = [file];
    updateStateLocked(ctx.root, ctx.dataDir, current => ({ ...current, done: current.done.filter(path => path !== file) }));
    keepRun(ctx, run, file + ' passed its tests again. A new review is required.');
  });
  return file + ' passed. Run seam next for a fresh description and review.';
}
