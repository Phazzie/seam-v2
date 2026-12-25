import { rel, resolveReal } from '../lib/paths.ts';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { loadRun } from '../formats/run.ts';
import { atomicWrite } from '../lib/atomic.ts';
import { hash } from '../lib/text.ts';
import { withLock } from '../lib/store.ts';
import { captures, capture } from '../pipeline/captures.ts';
import { flipBlock } from '../pipeline/flip.ts';
import type { Ctx } from '../types.ts';
import { acceptLocked } from './accept.ts';
import { keepRun } from './pipebuild.ts';
import { listFiles, readText } from './pipeio.ts';
import { frozenInputs, requireCompleted } from './proof.ts';
import { runLive } from './verify.ts';

function authorize(cases: ReturnType<typeof captures>, args: readonly string[]): void {
  const mutating = cases.some(c => c.mutating);
  if (cases.some(c => c.bearer) && (!args.includes('--auth') || process.stdin.isTTY !== true)) {
    throw new Error('Authenticated services require --auth from the owner’s terminal.');
  }
  if (mutating && (!args.includes('--mutating') || process.stdin.isTTY !== true)) {
    throw new Error('Mutating services require --mutating from the owner’s terminal.');
  }
}

/** Discard previous proof before I/O. Never let a failed retry fall back to a green result. */
export async function probeServices(ctx: Ctx, args: readonly string[]): Promise<string> {
  if (!ctx.plan || ctx.state.phase !== 'probe') throw new Error('Run the probe during the probe phase with a plan.');
  const cases = captures(ctx.plan);
  authorize(cases, args);
  withLock(ctx.root, () => {
    const run = loadRun(ctx.root);
    run.probes = [];
    delete run.live;
    keepRun(ctx, run, 'Started a new probe.');
  });
  const answers: { c: typeof cases[number]; text: string }[] = [];
  for (const c of cases) answers.push({ c, text: await capture(c) });
  const lines = answers.map(({ c }) => c.seam + ' HTTP ' + c.status + ' saved ' + c.path);
  withLock(ctx.root, () => {
    const run = loadRun(ctx.root);
    run.probes = answers.map(({ c, text }) => {
      const dest = join(ctx.root, c.path);
      if (rel(resolveReal(ctx.root, '.'), resolveReal(ctx.root, c.path)) !== c.path) {
        throw new Error('Probe fixtures must be inside the project without links.');
      }
      mkdirSync(join(ctx.root, 'fixtures', c.seam), { recursive: true });
      atomicWrite(dest, text);
      acceptLocked(ctx, c.path);
      return { address: c.address, status: c.status, saved: c.path, id: c.id, digest: hash(text), captured: Date.now() };
    });
    keepRun(ctx, run, lines.join(' '));
  });
  return lines.join('\n');
}

export function requireCaptures(ctx: Ctx): void {
  if (!ctx.plan) throw new Error('No plan.');
  const { probes } = loadRun(ctx.root);
  for (const c of captures(ctx.plan)) {
    const record = probes.find(p => p.id === c.id);
    const text = readText(ctx.root, c.path);
    if (!record?.captured || record.status !== c.status || record.saved !== c.path ||
        !text || hash(text) !== record.digest) throw new Error('Missing or changed probe evidence for ' + c.path);
  }
}

// Header-only proof created by earlier releases cannot certify the JSON response.
const revision = (ctx: Ctx) => hash(JSON.stringify(['live-json-v1', ctx.lock, frozenInputs(ctx)]));

export function requireLive(ctx: Ctx): void {
  if (!ctx.plan?.seams.some(s => s.services.length)) return;
  requireCaptures(ctx);
  const proof = loadRun(ctx.root).live;
  const age = proof ? Date.now() - proof.at : Infinity;
  if (!proof || age < 0 || age > 3600000 || proof.phase !== ctx.state.phase || proof.revision !== revision(ctx)) {
    throw new Error('Run seam flip-check --real on this revision in this phase. Evidence expires after one hour.');
  }
}

export function flipCheck(ctx: Ctx, args: readonly string[] = []): string {
  if (!ctx.plan) throw new Error('There is no plan.');
  const files = listFiles(ctx.root, 'tests/real').filter(p => /\.(test|spec)\.[jt]sx?$/.test(p));
  const block = flipBlock(ctx.plan, ctx.state, files);
  if (block) throw new Error(block);
  requireCompleted(ctx);
  const cases = captures(ctx.plan);
  if (cases.length && args.includes('--real')) {
    if (!['build', 'flip'].includes(ctx.state.phase)) throw new Error('Live tests require the build or flip phase.');
    authorize(cases, args);
    requireCaptures(ctx);
    const before = revision(ctx);
    withLock(ctx.root, () => {
      const run = loadRun(ctx.root);
      delete run.live;
      keepRun(ctx, run, 'Started live verification.');
    });
    for (const id of new Set(cases.map(c => c.seam))) {
      runLive(ctx, files.filter(f => f.split('/').pop()!.startsWith(id + '.')), cases.filter(c => c.seam === id));
    }
    withLock(ctx.root, () => {
      if (revision(ctx) !== before) throw new Error('Inputs changed during live tests.');
      const run = loadRun(ctx.root);
      run.live = { revision: before, at: Date.now(), phase: ctx.state.phase };
      keepRun(ctx, run, 'Live tests passed for ' + before);
    });
  }
  requireLive(ctx);
  return ctx.state.phase === 'flip' ? 'Verified for cutover.' : 'The flips can be asked for. Run seam request flips.';
}
