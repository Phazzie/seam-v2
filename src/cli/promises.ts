// Bind each promise to a named Vitest test, then inspect the reporter's data for that exact title.
import ts from 'typescript';
import { relative } from 'node:path';
import { parseSource } from '../lib/codeprint.ts';
import { buildable } from '../pipeline/planfiles.ts';
import { testProblems } from '../pipeline/testscan.ts';
import type { Ctx } from '../types.ts';
import { listFiles, readText } from './pipeio.ts';

export const titleId = (title: string): string | undefined => /^(P-[a-z0-9-]+-\d+)(?:\s|$)/.exec(title)?.[1];

export function testFiles(ctx: Ctx): string[] {
  const app = relative(ctx.root, ctx.appRoot).replace(/\\/g, '/');
  const roots = app && app !== '.' ? ['tests', 'test', app + '/tests', app + '/test'] : ['tests', 'test'];
  return [...new Set(roots.flatMap(dir => listFiles(ctx.root, dir)))]
    .filter(key => !key.includes('/real/') && /\.(test|spec)\.[jt]sx?$/.test(key)).sort();
}

export function coverageProblems(ctx: Ctx): string[] {
  if (!ctx.plan) return ['Missing plan.'];
  const problems: string[] = [];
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
    problems.push(...testProblems(key, text));
    function visit(node: ts.Node): void {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ['test', 'it'].includes(node.expression.text)) {
        const title = node.arguments[0];
        const id = title && ts.isStringLiteralLike(title) ? titleId(title.text) : undefined;
        if (id) present.add(id);
      }
      ts.forEachChild(node, visit);
    }
    visit(parseSource(key, text));
  }
  for (const id of ids) if (!present.has(id)) problems.push(id + ' needs a test named with its promise ID first.');
  return problems;
}
