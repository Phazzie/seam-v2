import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

/** Report every old route missing from the document the owner sees. */
export function legacyIssues(ctx: Ctx): string[] {
  const legacy = ctx.legacyRoot ?? ctx.plan?.legacyRoot;
  if (!legacy) return [];
  const inventory = readText(ctx.root, 'plan/inventory.md') ?? '';
  if (!inventory.trim()) return ['An existing app needs plan/inventory.md before feature approval.'];
  const files = sourceFiles(resolve(ctx.root, legacy), ctx.appRoot);
  return surveyGaps(inventory, files).map(path => 'The inventory does not mention ' + path);
}

/** At freeze and release every old entry must trace to at least one executable promise.
 * A prose mention only gets through the initial inventory discussion. */
export function rebuildIssues(ctx: Ctx): string[] {
  const legacy = ctx.legacyRoot ?? ctx.plan?.legacyRoot;
  if (!legacy) return [];
  if (!ctx.plan) return ['A rebuild requires a plan.'];
  const inventory = readText(ctx.root, 'plan/inventory.md') ?? '';
  const features = readText(ctx.root, 'plan/FEATURES.md') ?? '';
  const lines = featureLines(inventory);
  const paths = routeFiles(sourceFiles(resolve(ctx.root, legacy), ctx.appRoot));
  if (!lines.length) return ['A rebuild needs inventory bullets in plan/inventory.md.'];
  const problems = paths.filter(path => !lines.some(line => mentionsPath(line, path)))
    .map(path => 'Add an inventory bullet with a promise for ' + path);
  if (!featureLines(features).length) problems.push('A rebuild needs feature bullets in plan/FEATURES.md.');
  const trace = parseTrace(readJson(ctx.root, 'plan/trace.json') ?? []);
  return [...problems, ...uncovered(ctx.plan, inventory + '\n' + features, trace)];
}

export function requireRebuildCoverage(ctx: Ctx): void {
  const issues = rebuildIssues(ctx);
  if (issues.length) throw new Error(issues.join('\n'));
}
