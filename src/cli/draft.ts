import { discoverTables, tableChecks } from './source-tables.ts';
// Portable, read-only planning. No initialization, project imports, network or approval records.
import { existsSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { parsePlan } from '../formats/plan.ts';
import { hash, normalize } from '../lib/text.ts';
import { orderProblems } from '../pipeline/order.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { buildable, plannedFiles } from '../pipeline/planfiles.ts';
import { skeletonsOf } from '../pipeline/skeleton.ts';
import { behaviorReview } from '../pipeline/behavior-review.ts';
import { sourceCoverage } from '../pipeline/source-coverage.ts';
import { routeFiles } from '../pipeline/survey.ts';
import { featureLines, parseTrace, uncovered } from '../pipeline/trace.ts';
import { vagueSteps } from '../pipeline/vague.ts';
import { missingReference, surveyedSources, sourceIssues } from './inventory.ts';
import { readJson, readText } from './pipeio.ts';

const evidence = 'Draft only. No hooks, approvals, implementation or tests verified.';

function check(root: string, path: string, directory = false): void {
  const info = lstatSync(join(root, path));
  if (directory ? !info.isDirectory() : !info.isFile()) throw new Error('Expected an ordinary ' + (directory ? 'directory' : 'file') + ' at ' + path);
}

function survey(root: string) {
  const sources = surveyedSources(root);
  const required = new Set(routeFiles(sources));
  return {
    evidence, entryPoints: [...required],
    reviewManually: sources.filter(path => !required.has(path)),
    next: 'Read the actual journeys, service calls, storage rules and tests. Record changes before drafting the blueprint.',
  };
}

/** Only inspect known inputs. Never follow an application path supplied in the plan to read files. */
export function draftReport(root: string, command: string) {
  if (existsSync(join(root, '.seam'))) throw new Error('Use seam report in initialized projects. Keep drafts in a separate workspace.');
  if (command === 'survey') return survey(root);
  return previewInputs(root).draft;
}

/** Keep the parsed plan and its preview from the same read. Only the draft is printed. */
export function previewInputs(root: string) {
  check(root, 'plan', true);
  check(root, 'plan/plan.json');
  check(root, 'plan/FEATURES.md');
  const plan = parsePlan(readJson(root, 'plan/plan.json'));
  const features = normalize(readText(root, 'plan/FEATURES.md')!);
  const problems = [...orderProblems(plan), ...vagueSteps(plan)];
  if (!featureLines(features).length) problems.push('Add feature bullets with observable promises.');
  let inventory = '';
  let sources: string[] = [];
  if (plan.legacyRoot === null) problems.push(...missingReference(root));
  if (plan.legacyRoot !== null) {
    if (plan.legacyRoot !== 'legacy' || plan.appRoot !== 'replacement') {
      throw new Error('Portable rebuild drafts use legacy and replacement as separate roots.');
    }
    check(root, 'legacy', true);
    check(root, 'plan/inventory.md');
    inventory = normalize(readText(root, 'plan/inventory.md')!);
    const lines = featureLines(inventory);
    if (!lines.length) problems.push('Add inventory bullets.');
    sources = surveyedSources(join(root, 'legacy'));
    problems.push(...sourceIssues(sources, lines));
  }
  const hasTrace = existsSync(join(root, 'plan/trace.json'));
  if (hasTrace) check(root, 'plan/trace.json');
  const trace = hasTrace ? parseTrace(readJson(root, 'plan/trace.json')) : [];
  problems.push(...uncovered(plan, inventory + '\n' + features, trace));
  const paths = new Set<string>();
  for (const { file } of plannedFiles(plan)) {
    const path = placePlanPath(root, plan.appRoot, file.path).toLowerCase();
    if (paths.has(path)) problems.push('Duplicate destination ' + path);
    paths.add(path);
  }
  const ids = new Set<string>();
  const files = buildable(plan);
  if (!files.length) problems.push('The draft has no buildable files.');
  for (const { file } of files) {
    if (!file.exports.length || !file.promises.length) problems.push(file.path + ' needs exports and promises.');
    for (const { id } of file.promises) {
      if (ids.has(id)) problems.push('Duplicate promise ' + id);
      ids.add(id);
    }
  }
  if (problems.length) throw new Error(problems.join('\n'));
  const coverage = plan.legacyRoot === null ? null : sourceCoverage(plan, sources, features, inventory, trace);
  const review = behaviorReview(plan, sources, coverage);
  if (review.problems.length) throw new Error(review.problems.join('\n'));
  const tableRows = tableChecks({root,appRoot:join(root,plan.appRoot),plan});
  const tableCandidates = plan.legacyRoot ? discoverTables(join(root,plan.legacyRoot),sources)
    .filter(t=>!tableRows.some(r=>r.table===t.table && r.source===t.source)) : [];
  const draft = {
    ...(tableCandidates.length ? { tableCandidates } : {}),
    ...(tableRows.length ? { tableChecks: tableRows } : {}),
    evidence, draftId: hash(JSON.stringify({ plan, inventory, features, trace })),
    buildOrder: plan.buildOrder,
    services: plan.seams.map(s => ({ seam: s.id, declared: s.services.map(service => service.name) })),
    skeletons: skeletonsOf(plan),
    sourceCoverage: coverage, behaviorReview: review.report,
    next: 'Review unmapped sources and promises without source links. Compare declared services with actual dependencies. For separate offline work use guided scaffold with this draft ID. For enforcement use the guarded workflow from the start.',
  };
  return { plan, draft };
}
