import type { Plan } from '../formats/plan.ts';
import { buildable } from '../pipeline/planfiles.ts';
import type { sourceCoverage } from '../pipeline/source-coverage.ts';
import type { checkGuided } from './guided-check.ts';

/** Never carry prior passes across a pause. Only the current verification can supply cases. */
export function guidedProgress(plan: Plan, files: { key: string }[], unfinished: string[],
  coverage: ReturnType<typeof sourceCoverage> | null,
  comparison?: ReturnType<typeof checkGuided>['comparison']) {
  const links = new Map(coverage?.links.map(link => [link.id, link]));
  const waiting = new Set(unfinished);
  const measured = new Map(comparison?.flatMap(file => file.promises.map(p => [p.id, p.suites] as const)));
  const decisions = new Set(plan.behaviorReview?.items.map(item => item.promise));
  return buildable(plan).flatMap(({ seam, file }, index) => {
    const path = files[index].key;
    return file.promises.map(({ id }) => {
      const suites = measured.get(id);
      const link = links.get(id);
      const skeleton = waiting.has(path);
      return {
        id, path, seam: seam.id, sources: link?.sources ?? [], featureLines: link?.featureLines ?? [],
        decision: decisions.has(id) ? 'recorded' : 'absent',
        implementation: skeleton ? 'skeleton' : 'changed',
        offline: suites ? 'passed' : 'unverified',
        cases: suites?.reduce((count, suite) => count + suite.cases, 0) ?? null,
        review: 'unverified', live: 'unverified',
        next: skeleton ? 'Implement the planned file.' : !suites ? 'Run guided verify after completing all files.'
          : 'Compare the executed cases with the original behavior and check the user journey.',
      };
    });
  });
}
