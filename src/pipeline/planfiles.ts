// Looking up the plan's files without either side knowing about phases or the disk.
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

const EXT = /\.(tsx|ts|jsx|js|mjs|cjs)$/;

/** Does the import specifier `spec` point at the planned file `path`? A relative import matches on the last two segments. */
export function importsPath(spec: string, path: string): boolean {
  const bare = path.replace(EXT, '');
  const specBare = spec.replace(EXT, '');
  const lastTwo = bare.split('/').slice(-2).join('/');
  return specBare === bare || specBare.endsWith(`/${bare}`) || specBare === lastTwo || specBare.endsWith(`/${lastTwo}`);
}

/** Planned files that import `path`, directly. */
export function dependentsOf(plan: Plan, path: string): string[] {
  return plannedFiles(plan).filter((item) => item.file.imports.some((spec) => importsPath(spec, path))).map((item) => item.file.path);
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
