import type { Plan } from '../formats/plan.ts';
import type { sourceCoverage } from './source-coverage.ts';

type Coverage = ReturnType<typeof sourceCoverage>;

// These are candidates for human review. Do not import or run the reference.
function originalTest(path: string): boolean {
  return /(?:^|\/)(?:tests?|__tests__|e2e|specs?)\/|\.(?:spec|test)\.[^/]+$|(?:^|\/)(?:test_[^/]+\.py|[^/]+_test\.[^/]+)$/i.test(path);
}

/** A recorded decision never establishes that a test ran or that a behavior was preserved. */
export function behaviorReview(plan: Plan, sources: string[], coverage: Coverage | null) {
  const review = plan.behaviorReview;
  const remaining = new Set(sources.filter(originalTest));
  const problems: string[] = [];
  const reviewed = new Set<string>();
  if (review && !coverage) problems.push('Behavior review requires a surveyed reference.');
  if (review && coverage) {
    const links = new Map(coverage.links.map(link => [link.id, link]));
    for (const row of review.tables ?? []) {
      if (!links.get(row.promise)?.sources.includes(row.source)) {
        problems.push('Missing source table inventory link for ' + row.promise);
      }
    }
    for (const item of review.items) {
      const link = links.get(item.promise);
      if (!link) problems.push('Unknown behavior promise ' + item.promise);
      else if (!link.sources.includes(item.source)) {
        problems.push(`Check the inventory link from ${item.source} to ${item.promise}.`);
      } else {
        remaining.delete(item.source);
        reviewed.add(item.promise);
      }
    }
    for (const { id, featureLines } of coverage.links) {
      if (!reviewed.has(id)) problems.push('Missing behavior decision for ' + id);
      if (!featureLines.length) problems.push('Missing feature for ' + id);
    }
    for (const { source } of review.exclusions) {
      if (!remaining.delete(source)) problems.push('Expected one unreviewed source test for exclusion: ' + source);
    }
    for (const path of remaining) problems.push('Review or explicitly exclude original test ' + path);
  }
  return { problems, report: {
    mode: review ? 'strict' : 'absent', reviewedPromises: reviewed.size,
    excludedTests: review?.exclusions.map(e => e.source) ?? [], unreviewedTests: [...remaining],
  } };
}
