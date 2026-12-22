import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { surveyGaps } from '../pipeline/survey.ts';
import type { Ctx } from '../types.ts';
import { readText } from './pipeio.ts';

const ignored = new Set(['node_modules', '.git', '.seam', '.next', '.svelte-kit', 'dist', 'build', 'coverage']);

/** Do not descend into the replacement app, generated trees or directory links. */
function sourceFiles(root: string, replacement: string, prefix = ''): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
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
  const legacy = ctx.plan?.legacyRoot ?? ctx.legacyRoot;
  if (!legacy) return [];
  const inventory = readText(ctx.root, 'plan/inventory.md') ?? '';
  if (!inventory.trim()) return ['An existing app needs plan/inventory.md before feature approval.'];
  const files = sourceFiles(resolve(ctx.root, legacy), ctx.appRoot);
  return surveyGaps(inventory, files).map(path => 'The inventory does not mention ' + path);
}
