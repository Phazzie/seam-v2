import { mockBindings } from '../pipeline/mock-bindings.ts';
// Which imports a code file may have: a package the plan lists, a file the plan lists, or something
// its own plan entry names. Anything else is a way to pull in code nobody approved.
import { posix } from 'node:path';
import type { Plan } from '../formats/plan.ts';

const EXTENSION = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const withoutExtension = (path: string): string => path.replace(EXTENSION, '');

/** `lodash/fp` is the package `lodash`; `@scope/pkg/sub` is `@scope/pkg`; `node:fs/promises` is `node:fs`. */
export function packageName(spec: string): string {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

/** A path the plan lists, from the repo root. The plan's paths are from the app folder, so this is the one place they can be: with `seam-app` as the app folder, `src/helper.ts` is `seam-app/src/helper.ts` and never a `src/helper.ts` at the repo root. */
const fromRepoRoot = (plan: Plan, path: string): string => posix.join(plan.appRoot.replace(/\\/g, '/'), path);

/** The planned files, and the paths named in this file's own plan entry, spelled from the repo root, without extension (a folder stands for its index file). */
function knownFiles(plan: Plan, named: readonly string[]): Set<string> {
  const found = new Set<string>();
  const paths = [...plan.seams.flatMap((s) => s.files.map((f) => f.path)), ...named];
  for (const path of paths) {
    const bare = withoutExtension(fromRepoRoot(plan, path));
    found.add(bare);
    if (posix.basename(bare) === 'index') found.add(posix.dirname(bare));
  }
  return found;
}

/** `./x`, `../x`, `.` and `..`: a path from the importing file. Anything else is a package. */
const RELATIVE = /^\.\.?(?:\/|$)/;

/**
 * Is `spec`, imported by the file at `path` (from the repo root), something the plan allows? A backslash
 * is refused everywhere (the loader may read it as a slash), and so is a package path with an empty, `.`
 * or `..` part, a `node_modules` part or an escape (`react/../lodash` names a package other than `react`),
 * so no path can walk out of the package the plan allows.
 */
export function importAllowed(spec: string, path: string, plan: Plan): boolean {
  if (spec.includes('\\')) return false;
  const own = plan.seams.flatMap((s) => s.files).find((f) => fromRepoRoot(plan, f.path) === path);
  const named = own?.imports ?? [];
  if (RELATIVE.test(spec)) {
    const target = posix.join(posix.dirname(path), spec);
    if (knownFiles(plan, named).has(withoutExtension(target))) return true;
    if (own?.kind !== 'mock' || !own.mockBindings) return false;
    const seam = plan.seams.find(s => s.files.includes(own));
    if (!seam) return false;
    try {
      return mockBindings(plan, { seam, file: own }).some(({capture}) =>
        target === capture.path || target === withoutExtension(capture.path));
    } catch (error) {
      if (error instanceof Error) return false;
      throw error;
    }
  }
  if (spec.split('/').some((part) => part === '' || part === '.' || part === '..' || part === 'node_modules' || part.includes('%'))) return false;
  return named.includes(spec) || plan.packages.includes(spec) || plan.packages.includes(packageName(spec));
}
