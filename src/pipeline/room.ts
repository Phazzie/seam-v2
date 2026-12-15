// Which files a builder is allowed to see. The list is decided here, before anything is copied,
// so a test can prove the room never contains the exam.
import type { Plan } from '../formats/plan.ts';
import { findPlanned, importsPath, plannedFiles } from './planfiles.ts';

/** Paths that must never be handed to a builder, whatever else is true. */
const HIDDEN = /^(?:tests|test|probes)\/|^\.seam\/|(?:^|\/)\.env(?:\.|$)/;

/** Is this path one the builder must not see? */
export const roomLeak = (path: string): boolean => HIDDEN.test(path.replace(/\\/g, '/'));

/**
 * The files copied into the builder's room for `target`: that file, the planned files it imports,
 * and the contract files the caller lists. Anything hidden is refused rather than copied.
 */
export function roomPaths(plan: Plan, target: string, contracts: readonly string[]): string[] {
  const planned = findPlanned(plan, target);
  if (planned === null) throw new Error(`${target} is not in the plan, so it has no room to build in.`);
  const paths = new Set<string>([target, ...contracts]);
  for (const spec of planned.file.imports) {
    const dep = plannedFiles(plan).find((item) => importsPath(target, spec, item.file.path));
    if (dep !== undefined) paths.add(dep.file.path);
  }
  const leaked = [...paths].filter(roomLeak);
  if (leaked.length > 0) throw new Error(`the builder's room would include ${leaked.join(', ')}, which it must not see`);
  return [...paths];
}
