// Guided evidence is a local comparison. It never creates a lock file, an approval or a review.
import { resolve } from 'node:path';
import type { Plan } from '../formats/plan.ts';
import { fingerprintCode } from '../lib/codeprint.ts';
import { gradeFile } from '../pipeline/grade.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { buildable } from '../pipeline/planfiles.ts';
import { skeletonText } from '../pipeline/skeleton.ts';
import { verifyMockControls } from './pipeexam.ts';
import { readText } from './pipeio.ts';
import { coverageProblems } from './promises.ts';
import { runPromises } from './verify.ts';

/** Caller validates the draft, workspace boundaries and evidence fingerprints before and after. */
export function checkGuided(root: string, plan: Plan): string[] {
  const project = { root, appRoot: resolve(root, plan.appRoot), plan };
  const items = buildable(plan);
  if (!items.length) throw new Error('The draft has no buildable files.');
  const issues = coverageProblems(project);
  if (issues.length) throw new Error(issues.join('\n'));

  const sources = items.map(item => {
    const key = placePlanPath(root, project.appRoot, item.file.path);
    const text = readText(root, key);
    if (text === null) throw new Error(key + ' is missing.');
    const expected = fingerprintCode(key, skeletonText(item.seam.id, item.file));
    return { item, key, text, expected };
  });
  const ids = items.flatMap(({ file }) => file.promises.map(p => p.id));
  const measured = runPromises(project, ids, undefined, true);
  for (const { item, key, text, expected } of sources) {
    const baseline = { version: 1 as const, files: { [key]: expected } };
    const grade = gradeFile(item.file.path, text, baseline, plan, measured, key);
    if (!grade.ok) throw new Error(grade.problems.join('\n'));
  }
  for (const { item } of sources) verifyMockControls(project, item);
  return ids;
}
