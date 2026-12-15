// The build order has to name every planned file once, and a file cannot come before a file it imports.
import type { Plan } from '../formats/plan.ts';
import { importsPath, plannedFiles } from './planfiles.ts';

/** What is wrong with `plan.buildOrder`, in plain sentences. Empty when it is usable. */
export function orderProblems(plan: Plan): string[] {
  const paths = plannedFiles(plan).map((item) => item.file.path);
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const path of plan.buildOrder) {
    if (seen.has(path)) problems.push(`${path} is listed twice in the build order`);
    seen.add(path);
    if (!paths.includes(path)) problems.push(`${path} is in the build order but not in the plan`);
  }
  for (const path of paths) if (!seen.has(path)) problems.push(`${path} is in the plan but missing from the build order`);
  const at = new Map(plan.buildOrder.map((path, index) => [path, index]));
  for (const { file } of plannedFiles(plan)) {
    const own = at.get(file.path);
    if (own === undefined) continue;
    for (const spec of file.imports) {
      const dep = paths.find((path) => importsPath(file.path, spec, path));
      const depAt = dep === undefined ? undefined : at.get(dep);
      if (dep !== undefined && depAt !== undefined && depAt >= own) {
        problems.push(`${file.path} is built before ${dep}, which it imports`);
      }
    }
  }
  return problems;
}
