// `seam request <kind>`: ask the owner to approve something. It writes `.seam/pending.json`; it approves nothing. The
// main AI may run it, because only `seam approve` (in the owner's window) acts on what it writes. The code is not printed:
// the AI sees what a command prints, and the owner reads the code in the window.
import { join } from 'node:path';
import { atomicWrite } from '../lib/atomic.ts';
import { logLine } from '../lib/log.ts';
import { withLock } from '../lib/store.ts';
import type { Ctx } from '../types.ts';
import { acceptLocked } from './accept.ts';
import { isKind, KINDS, moveFor } from './moves.ts';
import { flipBlock } from '../pipeline/flip.ts';
import { unticked } from '../pipeline/cutover.ts';
import { listFiles, readText } from './pipeio.ts';
import { fingerprintsFor, missingPlanned, newCode, PENDING_PATH } from './pending.ts';
import type { Pending } from './pending.ts';
import { skeletonIssues } from './pipeplan.ts';
import { coverageProblems } from './promises.ts';
import { legacyIssues, requireRebuildCoverage } from './inventory.ts';
import { requireCaptures, requireLive } from './service-proof.ts';
import { requireCompleted } from './proof.ts';
import { summaryOf } from './summary.ts';

/** Write the request, replacing any that is waiting. Returns what to tell whoever asked. Throws, in plain words, if it cannot be asked for now. */
export function requestApproval(ctx: Ctx, kind: string): string {
  if (!isKind(kind)) throw new Error(`"${kind}" is not something the owner can be asked to approve; the kinds are ${KINDS.join(', ')}.`);
  const move = moveFor(kind, ctx.state.phase);
  if (!move.ok) throw new Error(`${move.why}.`);
  if (kind === 'features') {
    const gaps = legacyIssues(ctx);
    if (gaps.length) throw new Error(gaps.join('\n'));
  }
  if (kind === 'freeze') {
    if (ctx.plan === null) throw new Error('There is no plan (plan/plan.json), so there is nothing to freeze yet.');
    requireCaptures(ctx);
    const missing = missingPlanned(ctx.root, ctx.plan);
    if (missing.length > 0) throw new Error(`${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} in the plan but not on disk, so the plan cannot be frozen yet.`);
    requireRebuildCoverage(ctx);
    const issues = [...skeletonIssues(ctx, ctx.plan), ...coverageProblems(ctx)];
    if (issues.length) throw new Error('Cannot freeze. ' + issues.join(' '));
  }
  if (kind === 'flips') {
    if (ctx.plan === null) throw new Error('There is no plan, so there is nothing to flip.');
    const block = flipBlock(ctx.plan, ctx.state, listFiles(ctx.root, 'tests/real'));
    if (block !== null) throw new Error(`${block}.`);
  }
  if (kind === 'cutover') {
    const text = readText(ctx.root, 'CUTOVER.md');
    if (text === null) throw new Error('CUTOVER.md is missing. Run seam cutover first.');
    const left = unticked(text);
    if (left.length > 0) throw new Error(`Still unticked: ${left.join(', ')}.`);
  }
  if (kind === 'flips' || kind === 'cutover') { requireCompleted(ctx); requireLive(ctx); }
  // One hold of the lock for all of it (R76): until the request is in the guard's record, a hook's check would move it aside as a stranger.
  withLock(ctx.root, () => {
    const fingerprints = fingerprintsFor(ctx, kind);
    const pending: Pending = { kind, code: newCode(), summary: summaryOf(ctx, kind, fingerprints), fingerprints };
    atomicWrite(join(ctx.root, PENDING_PATH), `${JSON.stringify(pending, null, 2)}\n`);
    acceptLocked(ctx, PENDING_PATH);
    logLine(ctx.root, `Asked the owner to approve ${kind}`);
  });
  return `Asked the owner to approve ${kind}. Nothing is approved until they open Seam Approve on their desktop and type the code it shows.`;
}
