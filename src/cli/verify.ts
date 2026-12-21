// Run local Vitest in a disposable copy. No npx downloads, shell interpolation or live source rewrites.
// This isolates worktree changes, not hostile code. Only use trusted projects and dependencies.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { z } from 'zod';
import { testEnvironment } from '../config/verify.ts';
import { placePlanPath } from '../pipeline/place.ts';
import type { PromiseResult } from '../pipeline/grade.ts';
import type { Ctx } from '../types.ts';
import { fingerprintsOf } from './pending.ts';
import { testFiles, titleId } from './promises.ts';

const Report = z.object({
  success: z.boolean(),
  testResults: z.array(z.object({
    name: z.string(),
    assertionResults: z.array(z.object({
      title: z.string(), status: z.string(), failureMessages: z.array(z.string()),
    })),
  })),
});
type ReportData = z.infer<typeof Report>;

/** A successful file requires every matching assertion to pass. An empty or incomplete run is a failure. */
export function results(report: ReportData, ids: string[], files: string[], cwd: string): PromiseResult[] {
  const assertions = report.testResults.flatMap(suite => {
    const key = relative(cwd, resolve(cwd, suite.name)).replace(/\\/g, '/');
    if (!files.includes(key)) throw new Error('Unexpected test suite ' + key);
    return suite.assertionResults;
  });
  return ids.map(id => {
    const matches = assertions.filter(item => titleId(item.title) === id);
    if (!matches.length) throw new Error('No test ran for ' + id);
    if (matches.some(item => !['passed', 'failed'].includes(item.status))) throw new Error('Skipped or incomplete test for ' + id);
    return { id, passed: matches.every(item => item.status === 'passed'),
      message: matches.flatMap(item => item.failureMessages).join('\n') };
  });
}

function dependencies(ctx: Ctx, cwd: string): string {
  let binary: string | undefined;
  for (const dir of new Set([ctx.root, resolve(ctx.root, ctx.appRoot)])) {
    const modules = join(dir, 'node_modules');
    if (!existsSync(modules)) continue;
    const target = join(cwd, placePlanPathForModules(ctx, dir), 'node_modules');
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(modules, target, 'junction');
    const entry = join(modules, 'vitest/vitest.mjs');
    if (!binary && existsSync(entry)) binary = entry;
  }
  if (!binary) throw new Error('Install Vitest locally in the project before grading.');
  return binary;
}

function placePlanPathForModules(ctx: Ctx, dir: string): string {
  return dirname(placePlanPath(ctx.root, dir, 'package.json'));
}

export function runPromises(ctx: Ctx, ids: string[], replace?: { path: string; text: string }, all = false): PromiseResult[] {
  if (!ids.length) throw new Error('No promises were selected.');
  const files = testFiles(ctx);
  if (!files.length) throw new Error('No mock test files were found.');
  // Vitest reports the canonical path, including the long user name behind RUNNER~1 on Windows.
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'seam-evidence-'));
  try {
    const cwd = join(root, 'project');
    mkdirSync(cwd);
    for (const key of Object.keys(fingerprintsOf(ctx.root, ctx.plan))) {
      const dest = join(cwd, placePlanPath(ctx.root, ctx.root, key));
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(join(ctx.root, key), dest);
    }
    if (replace) {
      const target = join(cwd, placePlanPath(ctx.root, ctx.appRoot, replace.path));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, replace.text);
    }
    const binary = dependencies(ctx, cwd);
    const out = join(root, 'results.json');
    const args = [binary, 'run', '--reporter=json', '--outputFile=' + out, '--maxWorkers=2', '--exclude=**/real/**'];
    if (!all) args.push('--testNamePattern=(?:^|\\s)(?:' + ids.join('|') + ')(?:\\s|$)');
    const child = spawnSync(process.execPath, [...args, ...files], { cwd, env: testEnvironment(), encoding: 'utf8', timeout: 90_000 });
    if (child.error || child.signal || !existsSync(out)) throw new Error('Vitest did not finish with a report. ' + (child.error?.message ?? child.signal ?? child.stderr.slice(-400)));
    const data = Report.parse(JSON.parse(readFileSync(out, 'utf8')));
    const measured = results(data, ids, files, cwd);
    const passed = measured.every(result => result.passed);
    if (child.status !== (passed ? 0 : 1) || data.success !== passed) throw new Error('Vitest had a suite or runner failure outside the selected promises.');
    if (all && data.testResults.some(s => s.assertionResults.some(a => a.status !== 'passed'))) throw new Error('A project test failed or was skipped.');
    return measured;
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}
