import { requireRebuildCoverage } from './inventory.ts';
// The files tested, reviewed and released must agree. Never trust a caller's PASS line.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadRun } from '../formats/run.ts';
import { hash, hashFile } from '../lib/text.ts';
import { moduleSpecifiers, parseSource } from '../lib/codeprint.ts';
import { buildable, importsPath, plannedFiles } from '../pipeline/planfiles.ts';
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

interface Source {
  digest: string;
  dependencies: string[];
}

/**
 * Scope the cache to one check. Follow declared edges and actual imports, including
 * re-exports a builder added. A structural lock omits implementation bodies.
 */
export function proofKeys(ctx: Ctx): (path: string) => string {
  const files = new Map(ctx.plan ? plannedFiles(ctx.plan).map(({ file }) => [file.path, file]) : []);
  const paths = [...files.keys()];
  // A grade earned before every named case had to reach this file needs a fresh review.
  const lock = hash(JSON.stringify(['per-case-v1', ctx.lock]));
  const sources = new Map<string, Source>();
  function source(path: string): Source {
    const cached = sources.get(path);
    if (cached) return cached;
    const key = placePlanPath(ctx.root, ctx.appRoot, path);
    const bytes = readFileSync(join(ctx.root, key));
    const imports = moduleSpecifiers(parseSource(path, bytes.toString('utf8')));
    const specs = [...new Set([...(files.get(path)?.imports ?? []), ...imports])];
    const dependencies = paths.filter(target => specs.some(spec => importsPath(path, spec, target)));
    const node = { digest: hashFile(bytes), dependencies };
    sources.set(path, node);
    return node;
  }

  return file => {
    // Iterating a Set visits newly added entries once, even if two modules import each other.
    const reachable = new Set([file]);
    for (const path of reachable) {
      for (const dep of source(path).dependencies) reachable.add(dep);
    }
    const inputs = [...reachable].sort().map(path => [path, source(path).digest]);
    return hash(JSON.stringify([lock, file, inputs]));
  };
}

export function proofKey(ctx: Ctx, file: string): string {
  return proofKeys(ctx)(file);
}

/** Fail closed for old runs, approved edits and stale reviews. */
export function requireCompleted(ctx: Ctx): void {
  if (!ctx.plan) throw new Error('No plan to verify.');
  requireRebuildCoverage(ctx);
  frozenInputs(ctx);
  const run = loadRun(ctx.root);
  const currentKey = proofKeys(ctx);
  for (const { file: { path } } of buildable(ctx.plan)) {
    const proof = run.proofs[path];
    if (!ctx.state.done.includes(path) || ctx.state.parked.includes(path) || !proof?.review || proof.key !== currentKey(path)) {
      if (ctx.state.phase === 'cutover') {
        throw new Error(path + ' has no current review after cutover. Keep the existing release intact. Re-freeze the approved blueprint in a separate copy and repeat the checks.');
      }
      const action = ctx.state.phase === 'flip' && !run.tested.includes(path) ? 'recheck ' + path : 'next';
      throw new Error(path + ' has no current passing test and review record. Run seam ' + action + '.');
    }
  }
}
