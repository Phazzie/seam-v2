import { requireTableTests, tablePath } from './source-tables.ts';
// Run local Vitest in a disposable copy. No npx downloads, shell interpolation or live source rewrites.
// This isolates worktree changes, not hostile code. Only use trusted projects and dependencies.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { z } from 'zod';
import { networkEnvironment } from '../config/network.ts';
import { hash } from '../lib/text.ts';
import type { Capture } from '../pipeline/captures.ts';
import { placePlanPath } from '../pipeline/place.ts';
import type { PromiseResult } from '../pipeline/grade.ts';
import type { Ctx } from '../types.ts';
import { fingerprintsOf } from './pending.ts';
import { testFiles, titleId } from './promises.ts';

/** The mock runner needs only filesystem roots and a plan. No owner, agent or approval state. */
export type VerificationProject = Pick<Ctx, 'root' | 'appRoot' | 'plan'>;

const Report = z.object({
  success: z.boolean(),
  testResults: z.array(z.object({
    name: z.string(),
    assertionResults: z.array(z.object({
      title: z.string(), ancestorTitles: z.array(z.string()).optional(), status: z.string(), failureMessages: z.array(z.string()),
    })),
  })),
});
type ReportData = z.infer<typeof Report>;

/** Only suites may be exported. Titles and assertion failures can contain private example data. */
export type MeasuredPromise = PromiseResult & {
  suites: { path: string; cases: number }[];
  caseSet: string;
  caseFailures: string[][];
};

/** A successful file requires every matching assertion to pass. An empty or incomplete run is a failure. */
export function results(report: ReportData, ids: string[], files: string[], cwd: string, all = false): MeasuredPromise[] {
  // Vitest still applies configured include/exclude patterns to explicit CLI paths.
  // Only a full run must account for every suite. Per-file controls filter by test name.
  const missing = new Set(files);
  const assertions = report.testResults.flatMap(suite => {
    const key = relative(cwd, resolve(cwd, suite.name)).replace(/\\/g, '/');
    if (!files.includes(key)) throw new Error('Unexpected test suite ' + key);
    if (all && !suite.assertionResults.length) throw new Error('Empty test suite ' + key);
    missing.delete(key);
    return suite.assertionResults.map(assertion => ({ ...assertion, path: key }));
  });
  if (all && missing.size) throw new Error('Vitest did not run these suites: ' + [...missing].join(', '));
  return ids.map(id => {
    const matches = assertions.filter(item => titleId(item.title) === id);
    if (!matches.length) throw new Error('No test ran for ' + id);
    if (matches.some(item => !['passed', 'failed'].includes(item.status))) throw new Error('Skipped or incomplete test for ' + id);
    const bySuite = new Map<string, number>();
    for (const { path } of matches) bySuite.set(path, (bySuite.get(path) ?? 0) + 1);
    const suites = [...bySuite.keys()].sort().map(path => ({ path, cases: bySuite.get(path)! }));
    // Runner order can vary. Keep duplicate and parameterized cases, even with identical titles.
    const names = matches.map(a => JSON.stringify([a.path, a.ancestorTitles, a.title])).sort();
    return { id, passed: matches.every(item => item.status === 'passed'), suites,
      caseSet: hash(JSON.stringify(names)),
      caseFailures: matches.map(a => a.status === 'failed' ? a.failureMessages : []),
      message: matches.flatMap(item => item.failureMessages).join('\n') };
  });
}

function dependencies(ctx: VerificationProject, cwd: string): string {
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

function placePlanPathForModules(ctx: VerificationProject, dir: string): string {
  return dirname(placePlanPath(ctx.root, dir, 'package.json'));
}

export function runPromises(ctx: VerificationProject, ids: string[], replace?: { path: string; text: string }, all = false): MeasuredPromise[] {
  const tables = requireTableTests(ctx);
  if (!ids.length) throw new Error('No promises were selected.');
  const files = testFiles(ctx);
  if (!files.length) throw new Error('No mock test files were found.');
  const args = ['--exclude=**/real/**'];
  if (!all) args.push('--testNamePattern=(?:^|\\s)(?:' + ids.join('|') + ')(?:\\s|$)');
  return execute(ctx, files, args, replace, undefined, (data, cwd, status) => {
    const measured = results(data, ids, files, cwd, all);
    if (tables.length) {
      const destination = tablePath(ctx);
      const titles = data.testResults.filter(s=>relative(cwd,resolve(cwd,s.name)).replaceAll('\\','/') === destination)
        .flatMap(s=>s.assertionResults.map(a=>a.title));
      const seen = new Set(titles);
      tables.forEach(({promise,rows},i)=>{
        if (!ids.includes(promise)) return;
        for (let j=1;j<=rows;j++) {
          if (!seen.has(promise+' table '+(i+1)+' row '+j)) throw new Error('Missing executed table row for '+promise);
        }
      });
    }
    const passed = measured.every(result => result.passed);
    if (status !== (passed ? 0 : 1) || data.success !== passed) throw new Error('Vitest had a suite or runner failure outside the selected promises.');
    if (all && data.testResults.some(s => s.assertionResults.some(a => a.status !== 'passed'))) throw new Error('A project test failed or was skipped.');
    return measured;
  });
}

export function runLive(ctx: Ctx, files: string[], targets: Capture[]): void {
  if (!files.length || !targets.length) throw new Error('No live suite or target.');
  execute(ctx, files, [], undefined, targets, (data, cwd, status) => {
    const missing = new Set(files);
    for (const suite of data.testResults) {
      const key = relative(cwd, resolve(cwd, suite.name)).replace(/\\/g, '/');
      if (!missing.delete(key) || !suite.assertionResults.length ||
          suite.assertionResults.some(a => a.status !== 'passed')) throw new Error('Empty, skipped, failed or unexpected live tests.');
    }
    if (missing.size || status !== 0 || !data.success) throw new Error('The live suite did not pass in full.');
  });
}

function execute<T>(ctx: VerificationProject, files: string[], args: string[], replace: {path: string; text: string} | undefined,
  targets: Capture[] | undefined, check: (data: ReportData, cwd: string, status: number | null) => T): T {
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
    const env = networkEnvironment(root, targets);
    const flags = ['run', '--reporter=json', '--outputFile=' + out, '--maxWorkers=2'];
    const child = spawnSync(process.execPath, [binary, ...flags, ...args, ...files], {
      cwd, env, encoding: 'utf8', timeout: 90_000, windowsHide: true,
    });
    const log = env.SEAM_NETWORK_LOG!;
    if (!targets && existsSync(log)) throw new Error('Seam blocked network access in mock mode.');
    if (child.error || child.signal || !existsSync(out)) throw new Error('Vitest did not finish with a report.');
    const parsed = Report.safeParse(JSON.parse(readFileSync(out, 'utf8')));
    if (!parsed.success) throw new Error('Invalid Vitest report.');
    const checked = check(parsed.data, cwd, child.status);
    if (targets) {
      const hits = new Set(existsSync(log) ? readFileSync(log, 'utf8').split('\n') : []);
      for (const [i, t] of targets.entries()) {
        if (hits.has('invalid:' + i)) throw new Error('Live response did not return the required JSON fields for ' + t.path);
        if (!hits.has('headers:' + i) || !hits.has('valid:' + i)) {
          throw new Error('No live fetch response observed for ' + t.path + '. Use direct Node fetch with the planned method and status.');
        }
      }
    }
    return checked;
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}
