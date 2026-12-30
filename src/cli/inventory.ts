import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { behaviorReview } from '../pipeline/behavior-review.ts';
import { sourceCoverage } from '../pipeline/source-coverage.ts';
import { mentionsPath, routeFiles, surveyGaps } from '../pipeline/survey.ts';
import { featureLines, parseTrace, uncovered } from '../pipeline/trace.ts';
import type { Ctx } from '../types.ts';
import { readJson, readText } from './pipeio.ts';

const ignored = new Set(['node_modules', '.git', '.seam', '.next', '.svelte-kit', 'dist', 'build', 'coverage']);

/** Do not descend into the replacement app, generated trees or directory links. */
export function sourceFiles(root: string, replacement: string | null, prefix = ''): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    // Match portable survey and preview. Do not inventory editor history as a second app.
    if (entry.name.startsWith('.')) continue;
    const path = prefix + entry.name;
    if (entry.isFile()) files.push(path);
    if (entry.isDirectory() && !ignored.has(entry.name) && join(root, path) !== replacement) {
      files.push(...sourceFiles(root, replacement, path + '/'));
    }
  }
  return files;
}

export function surveyedSources(root: string, replacement: string | null = null): string[] {
  return sourceFiles(root, replacement).filter(path =>
    /\.(?:[cm]?[jt]sx?|svelte|vue|sql|prisma|graphql|py|go|rs|rb|java|kt|swift|html)$/i.test(path)).sort();
}

/** Even when automatic route detection finds nothing, a rebuild needs a real reference. */
export function sourceIssues(sources: string[], lines: string[]): string[] {
  if (!sources.length) return ['No surveyed source files. Check the original checkout and the supported source types.'];
  const mentioned = (path: string) => lines.some(line => mentionsPath(line, path));
  const routes = routeFiles(sources);
  if (!routes.length && !sources.some(mentioned)) return ['No inventory bullet names a surveyed source file. Check the reference paths.'];
  return routes.filter(path => !mentioned(path)).map(path => 'Missing inventory entry for ' + path);
}

/** An inventory cannot silently fall out of the checks when a rebuild is misconfigured. */
export function missingReference(root: string): string[] {
  if (!existsSync(join(root, 'legacy')) && !existsSync(join(root, 'plan/inventory.md'))) return [];
  return ['Found a reference or inventory but no legacyRoot. Identify the original in the plan or use a separate new-app workspace.'];
}

/** Report every old route missing from the document the owner sees. */
export function legacyIssues(ctx: Ctx): string[] {
  const legacy = ctx.legacyRoot ?? ctx.plan?.legacyRoot;
  if (!legacy) return missingReference(ctx.root);
  const inventory = readText(ctx.root, 'plan/inventory.md') ?? '';
  if (!inventory.trim()) return ['An existing app needs plan/inventory.md before feature approval.'];
  const files = sourceFiles(resolve(ctx.root, legacy), ctx.appRoot);
  return surveyGaps(inventory, files).map(path => 'The inventory does not mention ' + path);
}

/** Read both documents together. A mapping may describe a feature, an inventory line, or both. */
export function reviewCoverage(ctx: Ctx, includeReport = false) {
  if (!ctx.plan) return { problems: ['A project requires a plan.'] };
  const legacy = ctx.legacyRoot ?? ctx.plan.legacyRoot;
  const features = readText(ctx.root, 'plan/FEATURES.md');
  if (features === null) return { problems: ['plan/FEATURES.md is missing, so no feature can be traced to a promise'] };
  const problems = legacy ? [] : missingReference(ctx.root);
  if (!featureLines(features).length) problems.push('Add feature bullets in plan/FEATURES.md.');
  const inventory = legacy ? readText(ctx.root, 'plan/inventory.md') ?? '' : '';
  let sources: string[] = [];
  if (legacy) {
    const lines = featureLines(inventory);
    if (!lines.length) return { problems: [...problems, 'A rebuild needs inventory bullets in plan/inventory.md.'] };
    sources = surveyedSources(resolve(ctx.root, legacy), ctx.appRoot);
    problems.push(...sourceIssues(sources, lines));
  }
  const trace = parseTrace(readJson(ctx.root, 'plan/trace.json') ?? []);
  problems.push(...uncovered(ctx.plan, inventory + '\n' + features, trace));
  const coverage = (includeReport || ctx.plan.behaviorReview) && legacy && !problems.length
    ? sourceCoverage(ctx.plan, sources, features, inventory, trace) : undefined;
  if (!problems.length && (includeReport || ctx.plan.behaviorReview)) {
    const review = behaviorReview(ctx.plan, sources, coverage ?? null);
    problems.push(...review.problems);
    return { problems, coverage, behaviorReview: review.report };
  }
  return { problems, coverage };
}

/** Use the same feature and inventory obligations at plan review, freeze and release. */
export function rebuildIssues(ctx: Ctx): string[] {
  return reviewCoverage(ctx).problems;
}

export function requireRebuildCoverage(ctx: Ctx): void {
  const issues = rebuildIssues(ctx);
  if (issues.length) throw new Error(issues.join('\n'));
}
