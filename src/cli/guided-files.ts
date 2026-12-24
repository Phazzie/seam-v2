// Guided mode is for a separate, trusted project. It has no owner state and never writes a lock.
import { lstatSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Plan } from '../formats/plan.ts';
import { parseProblem, parseSource } from '../lib/codeprint.ts';
import { FROZEN_DIRS, isScriptPath, locate } from '../lib/lockfiles.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { plannedFiles } from '../pipeline/planfiles.ts';
import { skeletonsOf } from '../pipeline/skeleton.ts';

const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });

/** Never treat a subdirectory of an initialized project as an alternate build route. */
export function guidedRoot(cwd: string): string {
  const root = realpathSync.native(cwd);
  for (let dir = root; ; dir = dirname(dir)) {
    if (stat(join(dir, '.seam'))) throw new Error('An initialized Seam project must use seam report and its own approval workflow.');
    if (dirname(dir) === dir) return root;
  }
}

function safePath(path: string): void {
  const parts = path.split('/');
  if (parts.some(part => !part || part.startsWith('.') || /[. ]$|[<>:"\\|?*\x00-\x1f]/.test(part) ||
      /^(?:con|aux|prn|nul|com\d|lpt\d)(?:\.|$)|^node_modules$/i.test(part))) {
    throw new Error('Use a regular, portable relative path without hidden or protected components: ' + path);
  }
}

/** The disposable runner copies only plan inputs. Reject path aliases and unlisted source in the app. */
export function guidedFiles(root: string, plan: Plan) {
  if (plan.appRoot !== 'replacement') throw new Error('Guided projects require appRoot "replacement". Use a separate draft.');
  const names = new Set<string>();
  for (const { file } of plannedFiles(plan)) {
    safePath(file.path);
    if (file.promises.length && (file.kind === 'config' || plan.config.includes(file.path) || plan.generated.includes(file.path))) {
      throw new Error('Only buildable files may claim promises: ' + file.path);
    }
    const key = placePlanPath(root, plan.appRoot, file.path);
    if (!key.startsWith('replacement/')) throw new Error('Outside replacement: ' + key);
    const relative = key.slice('replacement/'.length);
    if (FROZEN_DIRS.some(dir => relative.toLowerCase().startsWith(dir + '/'))) throw new Error('Planned source overlaps protected inputs at ' + key);
    if (file.typeImports?.length && file.path !== relative) throw new Error('Type imports require app-relative file paths.');
    names.add(key.toLowerCase());
  }
  for (const name of [...plan.config, ...plan.generated]) safePath(name);
  const files = skeletonsOf(plan).map(({ path, text }) => {
    const key = placePlanPath(root, plan.appRoot, path);
    if (!isScriptPath(key) || /\.d\.[cm]?ts$/i.test(key)) throw new Error('Expected a source file at ' + key);
    for (let dir = dirname(key); dir !== '.'; dir = dirname(dir)) {
      if (names.has(dir.replace(/\\/g, '/').toLowerCase())) throw new Error('A planned file also names a directory: ' + dir);
    }
    const problem = parseProblem(parseSource(key, text));
    if (problem) throw new Error(key + ': ' + problem);
    return { key, text };
  });
  return files;
}

/** Check the entire target before creating any files. Exclusive writes keep an existing file intact. */
export function createGuided(root: string, files: {key: string; text: string}[]): void {
  const target = join(root, 'replacement');
  const info = stat(target);
  if (!info) mkdirSync(target);
  else if (!info.isDirectory() || readdirSync(target).length) throw new Error('Use an absent or empty, unlinked replacement directory.');
  for (const { key, text } of files) {
    const abs = join(root, key);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text, { flag: 'wx' });
  }
}

/** Inspect each component before the shared runner follows inputs. Dependencies are trusted separately. */
function inspect(root: string, key: string, recurse: boolean, sources?: Set<string>): void {
  const path = join(root, key);
  const info = stat(path);
  if (!info) return;
  if (info.isFile() && info.nlink === 1) {
    if (sources && isScriptPath(key) && !sources.has(key) &&
        !FROZEN_DIRS.some(dir => key.startsWith('replacement/' + dir + '/'))) {
      throw new Error('Unplanned source ' + key);
    }
    return;
  }
  if (!info.isDirectory()) throw new Error('Expected ordinary, unlinked project inputs at ' + key);
  if (recurse) {
    for (const child of readdirSync(path)) {
      if (child === 'node_modules' || child === '.git') continue;
      inspect(root, key + '/' + child, true, sources);
    }
  }
}

export function validateInputs(root: string, plan: Plan): void {
  inspect(root, 'plan/inventory.md', false);
  for (const base of ['', 'replacement/']) {
    for (const name of [...FROZEN_DIRS, ...plan.config]) {
      const parts = (base + name).split('/');
      for (let i = 1; i <= parts.length; ++i) inspect(root, parts.slice(0, i).join('/'), i === parts.length);
    }
  }
  const sources = new Set<string>();
  for (const name of plan.config) {
    const at = locate(root, plan.appRoot, name);
    if (!at || !stat(at.abs)?.isFile()) throw new Error('Expected a config file at ' + name);
    sources.add(at.key);
  }
  for (const { file } of plannedFiles(plan)) sources.add(placePlanPath(root, plan.appRoot, file.path));
  inspect(root, 'replacement', true, sources);
  // locate() in the guarded runner also supports project-root paths. A draft has just one destination.
  for (const { file } of plannedFiles(plan)) {
    const key = placePlanPath(root, plan.appRoot, file.path);
    if (file.path === key && stat(join(root, plan.appRoot, key))) throw new Error('Ambiguous nested replacement path ' + key);
    if (!stat(join(root, key))?.isFile()) throw new Error('Missing ' + key);
    for (const { from } of file.typeImports ?? []) {
      if (!stat(join(root, plan.appRoot, from))?.isFile()) throw new Error('Missing type contract ' + from);
    }
  }
}
