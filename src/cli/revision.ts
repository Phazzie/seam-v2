import { parsePlan, PLAN_PATH, type Plan } from '../formats/plan.ts';
import { hash } from '../lib/text.ts';
import { orderProblems } from '../pipeline/order.ts';
import { dependentsOf, plannedFiles } from '../pipeline/planfiles.ts';
import { reviewChanges } from '../pipeline/reopen.ts';
import type { Ctx } from '../types.ts';
import { moveFor } from './moves.ts';
import { fingerprintsFor, NEXT_PLAN, REVISION_REASON, sameFingerprints } from './pending.ts';
import { readText } from './pipeio.ts';

function snapshot(ctx: Ctx, path: string, fingerprints: Record<string,string>) {
  const raw = readText(ctx.root, path);
  if (!raw || hash(raw) !== fingerprints[path]) throw new Error('Missing or changed ' + path);
  return parsePlan(JSON.parse(raw.replace(/^\uFEFF/, '')), path);
}

/** The candidate is a document. Never resolve paths from it or execute project code. */
export function reviewedPlans(ctx: Ctx, fingerprints: Record<string,string>) {
  const before = snapshot(ctx, PLAN_PATH, fingerprints);
  const after = snapshot(ctx, NEXT_PLAN, fingerprints);
  const changes = reviewChanges(before, after);
  const issues = orderProblems(after);
  if (issues.length) throw new Error(issues.join('\n'));
  const raw = readText(ctx.root, REVISION_REASON);
  if ((raw === null ? undefined : hash(raw)) !== fingerprints[REVISION_REASON]) throw new Error('Revision reason changed.');
  const reason = raw?.trim() ?? 'No reason supplied.';
  if (!reason || reason.length > 500 || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(reason)) {
    throw new Error('Use one line of up to 500 characters in ' + REVISION_REASON);
  }
  return { before, after, changes, reason };
}

function index(plan: Plan) {
  const files = new Map<string,string>();
  const promises = new Map<string,string>();
  for (const {seam,file} of plannedFiles(plan)) {
    files.set(file.path, JSON.stringify([seam.id,seam.services,file]));
    for (const p of file.promises) promises.set(p.id, JSON.stringify([file.path,p.text]));
  }
  return {files,promises};
}

function changed(a: Map<string,string>, b: Map<string,string>) {
  return [...new Set([...a.keys(), ...b.keys()])].filter(key => a.get(key) !== b.get(key));
}

export function revisionImpact(before: Plan, after: Plan) {
  const a = index(before);
  const b = index(after);
  const global = (p:Plan) => JSON.stringify([p.appRoot,p.legacyRoot,p.config,p.packages,p.generated,p.behaviorReview]);
  const affected = new Set(global(before) !== global(after) ? [...a.files.keys(), ...b.files.keys()] : changed(a.files,b.files));
  // Visit old and new edges, including consumers of removed providers.
  for (const path of affected) {
    for (const plan of [before,after]) {
      for (const consumer of dependentsOf(plan,path)) affected.add(consumer);
    }
  }
  const order = [...new Set([...after.buildOrder,...before.buildOrder,...affected])];
  return { affected: order.filter(path=>affected.has(path)), changedPromises: changed(a.promises,b.promises) };
}

/** Derive a restart record from an approval. Interrupted exports can be retried without changing a lock. */
export function revisionReport(ctx: Ctx) {
  const move = moveFor('reopen',ctx.state.phase);
  if (!move.ok) throw new Error(move.why);
  const record = ctx.state.approvals.findLast(a=>a.kind === 'reopen');
  if (!record || !sameFingerprints(record.fingerprints,fingerprintsFor(ctx,'reopen'))) {
    throw new Error('No current reopen approval. Review both plans and request a fresh owner decision.');
  }
  const { before, after, reason } = reviewedPlans(ctx,record.fingerprints);
  const impact = revisionImpact(before,after);
  const from = record.fingerprints[PLAN_PATH];
  const to = record.fingerprints[NEXT_PLAN];
  const driftLog = [
    '# Plan revision', '', 'Owner decision ' + record.id + ' at ' + record.at,
    'Reason ' + reason, 'Previous plan ' + from, 'Proposed plan ' + to,
    'Changed promise IDs ' + (impact.changedPromises.join(', ') || 'none'),
    'Declared files to recheck ' + JSON.stringify(impact.affected),
    'No approvals, tests, reviews or service results transfer. Preserve the original project.',
  ].join('\n');
  return { ...impact, from, to, reason, approvalId:record.id, at:record.at, applied:false, transferredProofs:[], driftLog,
    next:'Prepare a separate project from the reviewed candidate. Recheck scope, tests and services and obtain a new freeze.' };
}
