// The later commands: probe, mocks, flips, the design pass, cutover, the pull-request check, and
// the git steps the main AI is not allowed to run itself.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadLock } from '../formats/lock.ts';
import { atomicWrite } from '../lib/atomic.ts';
import { loadRun } from '../formats/run.ts';
import { withLock } from '../lib/store.ts';
import { requireCompleted } from './proof.ts';
import { runPromises } from './verify.ts';
import { ciProblems } from '../pipeline/ci.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { checklist, tick, unticked } from '../pipeline/cutover.ts';
import { flipBlock } from '../pipeline/flip.ts';
import { asJson, fixtureModule, fixtureName, fixturePath } from '../pipeline/fixtures.ts';
import { commitArgv } from '../pipeline/git.ts';
import { mockText } from '../pipeline/mocks.ts';
import { buildable, plannedFiles } from '../pipeline/planfiles.ts';
import { runProbe, servicesOf } from '../pipeline/probe.ts';
import { SKELETON_THROW } from '../pipeline/skeleton.ts';
import { styleProblems } from '../pipeline/style.ts';
import type { Ctx } from '../types.ts';
import { acceptLocked } from './accept.ts';
import { keepRun } from './pipebuild.ts';
import { destination } from './pipeplan.ts';
import { listFiles, readJson, readText } from './pipeio.ts';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Save a file and accept it into the guard's record. The caller holds the project lock. */
function save(ctx: Ctx, rel: string, text: string): void {
  const abs = join(ctx.root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  atomicWrite(abs, text);
  acceptLocked(ctx, rel);
}

/** Call every read-only service on the plan. A mutating call runs only with `--mutating` from a real terminal. */
export async function probeServices(ctx: Ctx, args: readonly string[]): Promise<string> {
  if (ctx.state.phase !== 'probe') throw new Error(`The probe runs in the probe phase (this project is in the ${ctx.state.phase} phase).`);
  if (ctx.plan === null) throw new Error('There is no plan, so there is nothing to probe.');
  const services = servicesOf(ctx.plan);
  const mutating = args.includes('--mutating');
  if (mutating && process.stdin.isTTY !== true) throw new Error('A mutating probe changes something, so it only runs from a real terminal.');
  const allowMutating = new Set(mutating ? services.filter((service) => service.mutating).map((service) => service.address) : []);
  const outcomes = await runProbe(services, new Set(services.map((service) => service.address)), allowMutating, async (address) => {
    const response = await fetch(address);
    return { status: response.status, body: await response.text() };
  });
  const lines: string[] = [];
  withLock(ctx.root, () => {
    const run = loadRun(ctx.root);
    for (const outcome of outcomes) {
      const service = services.find((item) => item.address === outcome.address);
      let saved = '';
      if (outcome.called && outcome.status >= 200 && outcome.status < 300 && service !== undefined && asJson(outcome.body) !== null) {
        const name = fixtureName(outcome.address);
        saved = fixturePath(service.seam, name);
        save(ctx, saved, fixtureModule(name, outcome.body));
      }
      run.probes = [...run.probes.filter((probe) => probe.address !== outcome.address), { address: outcome.address, status: outcome.called ? outcome.status : 0, saved }];
      lines.push(outcome.called ? `Called ${outcome.address} (${outcome.status}).` : `Skipped ${outcome.address}: ${outcome.reason}.`);
    }
    keepRun(ctx, run, lines.join(' '));
  });
  return lines.join('\n');
}

/** Write a starting mock for each mock file that is still a skeleton, from the first saved fixture of its seam. */
export function writeMocks(ctx: Ctx): string {
  if (ctx.plan === null) throw new Error('There is no plan.');
  const mocks = plannedFiles(ctx.plan).filter((item) => item.file.kind === 'mock');
  if (mocks.length === 0) return 'The plan has no mock files.';
  const wrote: string[] = [];
  withLock(ctx.root, () => {
    for (const item of mocks) {
      const key = placePlanPath(ctx.root, ctx.appRoot, item.file.path);
      const current = readText(ctx.root, key);
      if (current !== null && !current.includes(SKELETON_THROW)) continue;
      const saved = listFiles(ctx.root, `fixtures/${item.seam.id}`).find((path) => path.endsWith('.ts'));
      if (saved === undefined) continue;
      const name = saved.split('/').pop()?.replace(/\.ts$/, '') ?? 'answer';
      const specifier = `../${saved.replace(/\.ts$/, '')}`;
      save(ctx, key, mockText(item.seam.id, item.file, name, specifier));
      wrote.push(item.file.path);
    }
  });
  return wrote.length === 0 ? 'No mock was still a skeleton with a saved fixture.' : `Wrote ${wrote.join(', ')}.`;
}

/** Whether the flips can be asked for. */
export function flipCheck(ctx: Ctx): string {
  if (ctx.plan === null) throw new Error('There is no plan.');
  const block = flipBlock(ctx.plan, ctx.state, listFiles(ctx.root, 'tests/real'));
  return block === null ? 'The flips can be asked for. Run seam request flips.' : `${block}.`;
}

/** Save a copy, or compare the current file with that copy. Only class names and style values may differ. */
export function designCheck(ctx: Ctx, args: readonly string[]): string {
  const start = args[0] === 'start';
  const file = start ? args[1] : args[0];
  if (file === undefined) throw new Error('seam design-check needs a file, or "start" and a file.');
  const key = destination(ctx, file);
  const rel = `.seam/style-before/${key}`;
  if (start) {
    const text = readText(ctx.root, key);
    if (text === null) throw new Error(`${file} is not on disk.`);
    withLock(ctx.root, () => save(ctx, rel, text));
    return `Saved a copy of ${file}. Change only class names and style values, then run seam design-check ${file}.`;
  }
  const before = readText(ctx.root, rel);
  const after = readText(ctx.root, key);
  if (before === null || after === null) throw new Error(`Run seam design-check start ${file} before comparing.`);
  const problem = styleProblems(file, before, after);
  if (problem !== null) throw new Error(problem);
  return `${file} changed only in styling.`;
}

/** Tick the cutover checklist for seams whose files are all done, and say what is left. */
export function writeCutover(ctx: Ctx): string {
  if (ctx.plan === null) throw new Error('There is no plan.');
  const plan = ctx.plan;
  const ids = plan.seams.map((seam) => seam.id);
  requireCompleted(ctx);
  const done = new Set(ids.filter((id) => {
    const files = plannedFiles(plan).filter((item) => item.seam.id === id && item.file.kind !== 'config').map((item) => item.file.path);
    return files.every((path) => ctx.state.done.includes(path));
  }));
  const text = tick(readText(ctx.root, 'CUTOVER.md') ?? checklist(ids), done);
  withLock(ctx.root, () => save(ctx, 'CUTOVER.md', text));
  const left = unticked(text);
  return left.length === 0 ? 'Every cutover item is ticked. The owner can be asked: seam request cutover.' : `Still unticked: ${left.join(', ')}.`;
}

/** The pull-request check. Throws, so the command exits 1, when anything fails. */
export function runCi(ctx: Ctx): string {
  if (ctx.plan === null) throw new Error('There is no plan.');
  const lock = ctx.lock ?? loadLock(ctx.root);
  if (lock === null) throw new Error('There is no lock, so the check has nothing to compare against.');
  const keys = new Map(plannedFiles(ctx.plan).map((item) => [item.file.path, placePlanPath(ctx.root, ctx.appRoot, item.file.path)]));
  const files = new Map(plannedFiles(ctx.plan).map((item) => [item.file.path, readText(ctx.root, keys.get(item.file.path) ?? item.file.path)]));
  const tests = listFiles(ctx.root, 'tests').filter((path) => path.endsWith('.ts') || path.endsWith('.tsx')).map((path) => ({ path, text: readText(ctx.root, path) ?? '' }));
  const problems = ciProblems({ plan: ctx.plan, lock, files, keys, tests });
  if (problems.length > 0) throw new Error(`The pull-request check failed:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
  requireCompleted(ctx);
  const ids = buildable(ctx.plan).flatMap(({ file }) => file.promises.map(p => p.id));
  runPromises(ctx, ids, undefined, true);
  requireCompleted(ctx);
  return 'The pull-request check passed.';
}

/** Add a package the plan already names. */
export function addPackage(ctx: Ctx, name: string | undefined): string {
  if (name === undefined || !ctx.plan?.packages.includes(name)) throw new Error(`${name ?? '(nothing)'} is not in the plan's packages, so it cannot be added.`);
  const raw = readJson(ctx.root, 'package.json');
  if (!isRecord(raw)) throw new Error('package.json is missing or not an object.');
  const deps = isRecord(raw.dependencies) ? { ...raw.dependencies } : {};
  if (typeof deps[name] === 'string') return `${name} is already a dependency.`;
  deps[name] = '*';
  raw.dependencies = deps;
  withLock(ctx.root, () => save(ctx, 'package.json', `${JSON.stringify(raw, null, 2)}\n`));
  return `Added ${name}.`;
}

/** Commit named paths. The message and the paths are checked before git sees them. */
export function commitPaths(ctx: Ctx, args: readonly string[]): string {
  const [message, ...paths] = args;
  const argv = commitArgv(message ?? '', paths);
  const result = spawnSync('git', argv, { cwd: ctx.root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || 'git commit failed.').trim());
  return (result.stdout || 'Committed.').trim();
}

/** Write a pull-request page. It is not sent anywhere. */
export function writePr(ctx: Ctx): string {
  const seams = ctx.plan?.seams.map((seam) => seam.id).join(', ') || 'none';
  const body = `# Pull request\n\nSeams: ${seams}\nDone: ${ctx.state.done.join(', ') || 'nothing yet'}\n`;
  withLock(ctx.root, () => save(ctx, '.seam/pr.md', body));
  return 'Wrote .seam/pr.md. It was not sent anywhere.';
}
