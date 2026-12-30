// `seam approve`: the owner approves a big step, in the Seam Approve window, never in the chat. `approveRequest` is the window's
// side (the summary and the code shown, three tries at typing the code back; `approve` adds the checks that it is a real keyboard
// and the shortcut's window) and `approveCore` is what decides: is it the code, is it still what was asked for, and then the
// phase move and its records.
import { join } from 'node:path';
import { LOCK_PATH } from '../formats/lock.ts';
import type { ApprovalRecord } from '../formats/state.ts';
import { removeFile } from '../lib/atomic.ts';
import { unticked } from '../pipeline/cutover.ts';
import { flipBlock } from '../pipeline/flip.ts';
import { listFiles, readText } from './pipeio.ts';
import { writeLock } from '../lib/fingerprint.ts';
import { logLine } from '../lib/log.ts';
import { readState, updateStateLocked, withLock } from '../lib/store.ts';
import { buildCtx } from '../guard/context.ts';
import { loadRecord } from '../guard/tamperrecord.ts';
import { takeInFiles } from '../guard/tampertake.ts';
import type { Ctx, Phase } from '../types.ts';
import { acceptLocked } from './accept.ts';
import { acceptEditsLocked, changesIn, editFingerprints, hasNoRecord, listChanges, NO_RECORD_YET } from './changes.ts';
import { legacyIssues, requireRebuildCoverage } from './inventory.ts';
import { requireCaptures, requireLive } from './service-proof.ts';
import { requireCompleted } from './proof.ts';
import { moveFor } from './moves.ts';
import type { Kind } from './moves.ts';
import { THE_WINDOW, refusedOutsideWindow } from './owner.ts';
import type { OwnerIo } from './owner.ts';
import { NEXT_PLAN, fingerprintsFor, loadPending, PENDING_PATH, sameFingerprints } from './pending.ts';
import type { Pending } from './pending.ts';

export const TRIES = 3;
export const NOTHING_WAITING = 'there is nothing waiting for your approval';
const STALE = 'things changed since this was requested; ask for a fresh approval';
const CHANGED_WHILE_DECIDING = 'the files changed while you were deciding; open the window again to see them as they are now';

export type ApproveResult = { ok: true; kind: Kind; phase: Phase } | { ok: false; retry: boolean; reason: string };

const refused = (reason: string, retry = false): ApproveResult => ({ ok: false, retry, reason });

/** Why this request cannot be approved right now: the files are not as they were when it was asked for, or it does not fit the phase. Null if it can. */
export function approveProblem(ctx: Ctx, pending: Pending, phase: Phase = ctx.state.phase): string | null {
  if (pending.kind === 'reopen' && (!pending.fingerprints[NEXT_PLAN] || !pending.fingerprints['plan/plan.json'])) return STALE;
  if (!sameFingerprints(fingerprintsFor(ctx, pending.kind), pending.fingerprints)) return STALE;
  if (pending.kind === 'freeze') {
    try { requireRebuildCoverage(ctx); requireCaptures(ctx); } catch (error) { return error instanceof Error ? error.message : 'Check the freeze evidence.'; }
  }
  if (pending.kind === 'features') {
    const gaps = legacyIssues(ctx);
    if (gaps.length) return gaps.join('\n');
  }
  if (pending.kind === 'flips') {
    if (ctx.plan === null) return 'there is no plan, so there is nothing to flip';
    const block = flipBlock(ctx.plan, ctx.state, listFiles(ctx.root, 'tests/real'));
    if (block !== null) return block;
  }
  if (pending.kind === 'cutover') {
    const text = readText(ctx.root, 'CUTOVER.md');
    if (text === null) return 'CUTOVER.md is missing';
    const left = unticked(text);
    if (left.length > 0) return `still unticked: ${left.join(', ')}`;
  }
  if (pending.kind === 'flips' || pending.kind === 'cutover') {
    try {
      requireCompleted(ctx);
      requireLive(ctx);
    } catch (error) {
      return error instanceof Error ? error.message : 'Cannot confirm the completed files.';
    }
  }
  const move = moveFor(pending.kind, phase);
  return move.ok ? null : move.why;
}

/**
 * Make the approval happen: the lock (for a freeze), the owner's own edits (for an edit), the record of it, the phase, and the
 * guard's own record of the files this changed. The caller holds the project lock for all of it, and the tamper check settles
 * under that lock, so it cannot look at the new lock.json between its being written and its being recorded (R76).
 */
function apply(ctx: Ctx, pending: Pending, next: Phase, shown?: Record<string, string>): ApproveResult {
  const { kind } = pending;
  if (kind === 'freeze') {
    if (ctx.plan === null) return refused('there is no plan to freeze');
    loadRecord(ctx); // a damaged record throws here, before anything changes: the freeze keeps the record's other entries, so it has to be readable (R83)
    writeLock(ctx.root, ctx.plan); // first: if a planned file is not there it throws, and nothing has changed
  }
  // Cutover does not rewrite lock keys. The files and the plan paths have not moved, and CI looks
  // the lock up by those paths. Stripping the app-folder prefix here makes that lookup miss.

  // An edit takes the owner's own changes to the protected files into the guard's record (and the lock), or its next check would
  // put them back and halt the run again, blaming the main AI (R77).
  let accepted: string[] = [];
  let fresh = false;
  if (kind === 'edit') {
    const changes = changesIn(ctx);
    if (shown !== undefined && !sameFingerprints(editFingerprints(ctx, changes), shown)) return refused(CHANGED_WHILE_DECIDING);
    fresh = hasNoRecord(ctx); // no record (the data folder was lost): accepting takes a fresh one of every protected file (R79)
    accepted = acceptEditsLocked(ctx, changes);
  }
  const clears = kind === 'park' || kind === 'edit';
  updateStateLocked(ctx.root, ctx.dataDir, (s) => {
    const record: ApprovalRecord = { id: `${kind}-${s.approvals.length + 1}`, kind, at: ctx.now.toISOString(), fingerprints: pending.fingerprints, summary: pending.summary };
    return { ...s, phase: next, approvals: [...s.approvals, record], halted: clears ? null : s.halted };
  });
  removeFile(join(ctx.root, PENDING_PATH));
  logLine(ctx.root, `Owner approved ${kind}`);
  if (fresh) logLine(ctx.root, 'Owner took a fresh record of the protected files');
  else if (accepted.length > 0) logLine(ctx.root, `Owner accepted their own edits to: ${accepted.join(', ')}`);
  // The files this changed are protected: take them into the guard's record, or its next check would put them back. A freeze takes in
  // only what it covers, the files that were fingerprinted for the owner, the new lock and the used-up request, and leaves the rest of the
  // record as it was: a protected file outside the freeze (the old app) that changed while the approval waited is still caught (R83).
  if (kind === 'freeze') takeInFiles(buildCtx(ctx.root, ctx.dataDir, ctx.pluginRoot, ctx.now), [...Object.keys(pending.fingerprints), LOCK_PATH, PENDING_PATH]);
  else acceptLocked(ctx, PENDING_PATH);
  return { ok: true, kind, phase: next };
}

/**
 * Check the code and what was asked for, then approve, all in one hold of the project lock. A wrong code records nothing and may be
 * tried again. For an edit, `shown` is what the owner was shown differing (editFingerprints): if the files differ from it by now,
 * nothing is accepted.
 */
export function approveCore(input: { typed: string; shown?: Record<string, string> }, ctx: Ctx): ApproveResult {
  return withLock(ctx.root, () => {
    const pending = loadPending(ctx.root);
    if (pending === null) return refused(NOTHING_WAITING);
    if (input.typed !== pending.code) return refused('that is not the code', true);
    const { phase } = readState(ctx.root); // as it is now, not as it was when the command started
    const problem = approveProblem(ctx, pending, phase);
    if (problem !== null) return refused(problem);
    const move = moveFor(pending.kind, phase);
    return apply(ctx, pending, move.ok ? move.next : phase, input.shown);
  });
}

/**
 * Show what is asked for and the code, and give three tries at typing it back (a space around it and the letter case do not
 * matter). The window has been checked already. Returns the exit code.
 */
export async function approveRequest(io: OwnerIo, ctx: Ctx): Promise<number> {
  const pending = loadPending(ctx.root);
  const problem = pending === null ? NOTHING_WAITING : approveProblem(ctx, pending);
  if (pending === null || problem !== null) {
    io.say(`Nothing was approved: ${problem ?? NOTHING_WAITING}.`);
    return 1;
  }
  // An edit accepts whatever differs when it is approved, so the owner is shown that now, and what is shown is what is accepted.
  const changes = pending.kind === 'edit' ? changesIn(ctx) : [];
  const shown = pending.kind === 'edit' ? editFingerprints(ctx, changes) : undefined;
  let listing = '';
  if (pending.kind === 'edit' && hasNoRecord(ctx)) {
    listing = `\n\n${NO_RECORD_YET}${changes.length === 0 ? '.' : `, and updates the lock for these locked files that differ from it:\n${listChanges(changes)}`}`;
  } else if (pending.kind === 'edit') {
    listing = changes.length === 0
      ? '\n\nNo protected file differs from what the guard has, so approving only lets the run carry on.'
      : `\n\nThese protected files differ from what the guard has. Approving takes them exactly as they are now, and updates the lock for them:\n${listChanges(changes)}`;
  }
  io.say(`${pending.summary}${listing}\n\nCode: ${pending.code}`);
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    const typed = (await io.ask(`Type the code above to approve (try ${attempt} of ${TRIES}): `)).trim().toUpperCase();
    const result = approveCore({ typed, shown }, ctx);
    if (result.ok) {
      io.say(`Approved ${result.kind}. The project is now in the ${result.phase} phase.`);
      return 0;
    }
    if (!result.retry) {
      io.say(`Nothing was approved: ${result.reason}.`);
      return 1;
    }
    io.say('That is not the code.');
  }
  io.say('Three wrong tries, so nothing was approved. Open Seam Approve again to have another go.');
  return 1;
}

/** `seam approve`: refuses unless there is a keyboard and it was opened from the shortcut. `load` reads the project, and is not called until the window has been checked. */
export async function approve(io: OwnerIo, load: () => Ctx): Promise<number> {
  if (refusedOutsideWindow(io, THE_WINDOW)) return 1;
  return approveRequest(io, load());
}
