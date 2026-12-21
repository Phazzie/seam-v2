// Looking up the plan's files without either side knowing about phases or the disk.
import { posix } from 'node:path';
import type { FilePlan, Plan, SeamPlan } from '../formats/plan.ts';

/** One planned file and the seam it belongs to. */
export interface Planned {
  seam: SeamPlan;
  file: FilePlan;
}

/** Every file the plan names, seams in order, files in the order the seam lists them. */
export function plannedFiles(plan: Plan): Planned[] {
  return plan.seams.flatMap((seam) => seam.files.map((file) => ({ seam, file })));
}

/** The planned file at `path`, or null when the plan does not name it. */
export function findPlanned(plan: Plan, path: string): Planned | null {
  return plannedFiles(plan).find((item) => item.file.path === path) ?? null;
}

const EXT = /\.(?:[cm]?[jt]s|[jt]sx)$/i;

/**
 * Does `spec`, written in `from`, point at the planned file `target`?
 * A relative specifier is resolved from the importing file's directory. A bare specifier matches
 * only when it is the target path itself.
 */
export function importsPath(from: string, spec: string, target: string): boolean {
  const targetBare = target.replace(/\\/g, '/').replace(EXT, '');
  const specNorm = spec.replace(/\\/g, '/').replace(EXT, '');
  if (specNorm.startsWith('.')) {
    const resolved = posix.normalize(posix.join(posix.dirname(from.replace(/\\/g, '/')), specNorm));
    return resolved === targetBare || `${resolved}/index` === targetBare;
  }
  return specNorm === targetBare || `${specNorm}/index` === targetBare;
}

/** Planned files that import `path`, directly. */
export function dependentsOf(plan: Plan, path: string): string[] {
  return plannedFiles(plan).filter((item) => item.file.imports.some((spec) => importsPath(item.file.path, spec, path))).map((item) => item.file.path);
}

/** How many planned files import `path`. A file many others need gets more tries before it is parked. */
export function dependentCount(plan: Plan, path: string): number {
  return dependentsOf(plan, path).length;
}

/** Files a builder fills. Config and generated files are written by scripts, not by a builder. */
export function buildable(plan: Plan): Planned[] {
  const skip = new Set([...plan.config, ...plan.generated]);
  return plannedFiles(plan).filter((item) => item.file.kind !== 'config' && !skip.has(item.file.path));
}
