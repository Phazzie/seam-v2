// The one-screen freeze page: what will be built, what is risky, and what the exam let through.
import type { behaviorReview } from './behavior-review.ts';
import type { sourceCoverage } from './source-coverage.ts';
import type { Plan } from '../formats/plan.ts';
import { dependentCount, plannedFiles } from './planfiles.ts';

/** The pieces the freeze page is drawn from. Each list is already plain sentences. */
export interface FreezeFacts {
  plan: Plan;
  vague: readonly string[];
  uncovered: readonly string[];
  behaviorReview?: ReturnType<typeof behaviorReview>['report'];
  coverage?: ReturnType<typeof sourceCoverage>;
  exemptions: readonly string[];
  addresses: readonly string[];
}

/** How many other planned files import this one. The three most imported are the risky ones. */
function busiest(plan: Plan): string[] {
  return plannedFiles(plan)
    .map((item) => ({ path: item.file.path, n: dependentCount(plan, item.file.path) }))
    .filter((item) => item.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map((item) => `${item.path} (${item.n} files import it)`);
}

/** The plain-English page the owner reads before approving the freeze. */
export function freezePage(facts: FreezeFacts): string {
  const { plan } = facts;
  const files = plannedFiles(plan);
  const lines = [
    `What will be built: ${plan.seams.length} seams, ${files.length} files.`,
    ...plan.seams.map((seam) => `  ${seam.name}: ${seam.files.map((file) => file.path).join(', ')}`),
  ];
  const busy = busiest(plan);
  lines.push(busy.length === 0 ? 'No file is imported by another, so nothing is a single point of failure.' : `Riskiest files: ${busy.join('; ')}.`);
  lines.push(facts.uncovered.length === 0 ? 'Every feature line has a promise.' : `Features with no promise:\n${facts.uncovered.map((line) => `  ${line}`).join('\n')}`);
  if (facts.coverage) {
    const { links, unmappedSources, unlinkedInventoryLines } = facts.coverage;
    const show = (label: string, items: (string | number)[]) => {
      if (!items.length) return;
      const more = items.length > 5 ? ` and ${items.length - 5} more` : '';
      lines.push(`${label} (${items.length}): ${items.slice(0, 5).join(', ')}${more}`);
    };
    if (plan.behaviorReview) {
      lines.push('Proposed behavior checks (execution still required)');
      for (const row of plan.behaviorReview.tables ?? []) {
        lines.push(`  ${row.promise} checks ${row.source} / ${row.table} column ${row.column} with ${row.handler} (${row.expect})`);
      }
      for (const item of plan.behaviorReview.items) {
        lines.push(`  ${item.promise} from ${item.source}: ${item.action} → ${item.outcome}. Failure: ${item.failure}. Test: ${item.test}`);
      }
      for (const item of plan.behaviorReview.exclusions) lines.push(`  Excluded ${item.source}: ${item.reason}`);
    } else lines.push('No structured behavior review supplied. File links alone cannot establish equivalent behavior.');
    show('Original tests awaiting review', facts.behaviorReview?.unreviewedTests ?? []);
    show('Review unmapped source files', unmappedSources);
    show('Inventory lines without a surveyed path', unlinkedInventoryLines);
    show('Promises without source links', links.filter(l => !l.sources.length).map(l => l.id));
    show('Promises outside the feature list', links.filter(l => !l.featureLines.length).map(l => l.id));
  }
  lines.push(facts.vague.length === 0 ? 'Every step is specific enough to check.' : `Vague steps:\n${facts.vague.map((line) => `  ${line}`).join('\n')}`);
  lines.push(facts.exemptions.length === 0 ? 'No hollow-test exemptions.' : `Hollow-test exemptions (honest empty cases): ${facts.exemptions.join(', ')}.`);
  lines.push(facts.addresses.length === 0 ? 'The probe called no addresses.' : `Addresses the probe called: ${facts.addresses.join(', ')}.`);
  return lines.join('\n');
}
