// The files tested, reviewed and released must agree. Never trust a caller's PASS line.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadRun } from '../formats/run.ts';
import { hash, hashFile } from '../lib/text.ts';
import { buildable } from '../pipeline/planfiles.ts';
import { placePlanPath } from '../pipeline/place.ts';
import type { Ctx } from '../types.ts';
import { fingerprintsOf } from './pending.ts';

/** Check the entire frozen input set, including added/removed test files. */
export function frozenInputs(ctx: Ctx): Record<string, string> {
  if (!ctx.lock || !ctx.plan) throw new Error('The project needs a frozen plan.');
  const current = fingerprintsOf(ctx.root, ctx.plan);
  for (const [key, entry] of Object.entries(ctx.lock.files)) {
    if (entry.kind === 'whole' && current[key] !== entry.hash) throw new Error(key + ' no longer matches the freeze.');
  }
  for (const key of Object.keys(current)) {
    if (!Object.hasOwn(ctx.lock.files, key)) throw new Error(key + ' appeared after the freeze.');
  }
  return current;
}

export function sourceDigest(ctx: Ctx, file: string): string {
  const key = placePlanPath(ctx.root, ctx.appRoot, file);
  return hashFile(readFileSync(join(ctx.root, key)));
}

export function proofKey(ctx: Ctx, file: string): string {
  return hash(JSON.stringify([sourceDigest(ctx, file), ctx.lock]));
}

/** Fail closed for old runs, approved edits and stale reviews. */
export function requireCompleted(ctx: Ctx): void {
  if (!ctx.plan) throw new Error('No plan to verify.');
  frozenInputs(ctx);
  const run = loadRun(ctx.root);
  for (const { file: { path } } of buildable(ctx.plan)) {
    const proof = run.proofs[path];
    if (!ctx.state.done.includes(path) || ctx.state.parked.includes(path) || !proof?.review || proof.key !== proofKey(ctx, path)) {
      const action = ctx.state.phase === 'flip' && !run.tested.includes(path) ? 'recheck ' + path : 'next';
      throw new Error(path + ' has no current passing test and review record. Run seam ' + action + '.');
    }
  }
}
