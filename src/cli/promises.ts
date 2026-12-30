import { requireTableTests } from './source-tables.ts';
// Bind each promise to a named Vitest test, then inspect the reporter's data for that exact title.
import { relative } from 'node:path';
import { buildable } from '../pipeline/planfiles.ts';
import { scanTests } from '../pipeline/testscan.ts';
import type { VerificationProject } from './verify.ts';
import { listFiles, readText } from './pipeio.ts';

export const titleId = (title: string): string | undefined => /^(P-[a-z0-9-]+-\d+)(?:\s|$)/.exec(title)?.[1];

export function testFiles(ctx: VerificationProject): string[] {
  const app = relative(ctx.root, ctx.appRoot).replace(/\\/g, '/');
  const roots = app && app !== '.' ? ['tests', 'test', app + '/tests', app + '/test'] : ['tests', 'test'];
  return [...new Set(roots.flatMap(dir => listFiles(ctx.root, dir)))]
    .filter(key => !key.includes('/real/') && /\.(test|spec)\.[jt]sx?$/.test(key)).sort();
}

export function coverageProblems(ctx: VerificationProject): string[] {
  if (!ctx.plan) return ['Missing plan.'];
  const problems: string[] = [];
  try { requireTableTests(ctx); }
  catch (error) { problems.push(error instanceof Error ? error.message : 'Invalid source table tests.'); }
  const ids = new Set<string>();
  for (const { file } of buildable(ctx.plan)) {
    if (!file.promises.length) problems.push(file.path + ' needs at least one promise.');
    for (const { id } of file.promises) {
      if (ids.has(id)) problems.push('Duplicate promise ' + id);
      ids.add(id);
    }
  }
  const present = new Set<string>();
  for (const key of testFiles(ctx)) {
    const text = readText(ctx.root, key) ?? '';
    const scan = scanTests(key, text);
    problems.push(...scan.problems);
    for (const title of scan.titles) {
      const id = titleId(title);
      if (id) present.add(id);
    }
  }
  for (const id of ids) if (!present.has(id)) problems.push(id + ' needs a test named with its promise ID first.');
  return problems;
}
