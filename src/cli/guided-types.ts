// Vitest erases types. Verify the actual TypeScript graph even when every runtime promise passes.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import type { Plan } from '../formats/plan.ts';
import { locate } from '../lib/lockfiles.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { buildable } from '../pipeline/planfiles.ts';
import { testFiles } from './promises.ts';

function checkDiagnostics(root: string, diagnostics: readonly ts.Diagnostic[]): void {
  if (!diagnostics.length) return;
  const details = ts.formatDiagnostics(diagnostics.slice(0, 10), {
    getCanonicalFileName: name => name,
    getCurrentDirectory: () => root,
    getNewLine: () => '\n',
  });
  throw new Error('TypeScript verification failed.\n' + details.trimEnd());
}

function optionsFor(root: string, plan: Plan): { options: ts.CompilerOptions; declarations: string[] } {
  const configs = plan.config.filter(path => /(?:^|\/)tsconfig\.json$/.test(path));
  if (configs.length > 1) throw new Error('Choose one tsconfig.json for guided verification.');
  const required = { noEmit: true, noCheck: false, strict: true };
  if (!configs.length) return {
    options: {
      ...required, target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true,
      jsx: ts.JsxEmit.ReactJSX, types: [], allowImportingTsExtensions: true,
    },
    declarations: [],
  };
  const config = locate(root, plan.appRoot, configs[0]);
  if (!config) throw new Error('Missing planned ' + configs[0]);
  const parsed = ts.getParsedCommandLineOfConfigFile(config.abs, required, {
    ...ts.sys, getCurrentDirectory: () => root,
    onUnRecoverableConfigFileDiagnostic: problem => checkDiagnostics(root, [problem]),
  });
  if (!parsed) throw new Error('Could not read ' + config.key);
  checkDiagnostics(root, parsed.errors);
  return {
    options: parsed.options,
    declarations: parsed.fileNames.filter(path => /\.d\.[cm]?ts$/i.test(path)),
  };
}

// Use the same offline suite discovery as the runtime checks. Keep the application
// graph separate so test globals cannot make a broken production import compile.
export function checkTypes(root: string, plan: Plan, phase: 'baseline' | 'verify' = 'verify'): string[] {
  const suites = testFiles({ root, appRoot: resolve(root, plan.appRoot), plan })
    .filter(key => /\.tsx?$/.test(key));
  const names = buildable(plan).filter(({ file }) => /\.(?:[cm]?ts|tsx)$/i.test(file.path))
    .map(({ file }) => join(root, placePlanPath(root, plan.appRoot, file.path)));
  const checkApp = phase === 'verify' && names.length > 0;
  if (!checkApp && !suites.length) return [];
  const { options, declarations } = optionsFor(root, plan);
  // The plugin bundles the compiler, but declaration files belong to the project's installation.
  const lib = [join(root, plan.appRoot), root].map(base => join(base, 'node_modules/typescript/lib'))
    .find(dir => existsSync(join(dir, ts.getDefaultLibFileName(options))));
  if (!lib) throw new Error('Install TypeScript locally in the project or replacement to verify TypeScript sources and tests.');
  const host = ts.createCompilerHost(options);
  host.getCurrentDirectory = () => root;
  host.getDefaultLibLocation = () => lib;
  host.getDefaultLibFileName = opts => join(lib, ts.getDefaultLibFileName(opts));
  if (checkApp) checkDiagnostics(root, ts.getPreEmitDiagnostics(ts.createProgram(names, options, host)));

  if (suites.length) {
    // The project's output and file-list constraints belong to its production build.
    // A suite may live outside that rootDir. Retain resolution, aliases and strictness.
    const testOptions = {
      ...options, rootDir: root, composite: false,
      // Composite projects imply declaration output, which declarationMap depends on.
      declaration: options.declaration ?? options.composite,
    };
    const roots = [...suites.map(key => join(root, key)), ...declarations];
    const program = ts.createProgram(roots, testOptions, host);
    const diagnostics = ts.getPreEmitDiagnostics(program);
    // Generated skeletons deliberately do not use their arguments yet. Their bodies
    // are checked with all application diagnostics once implemented.
    const skeletons = new Set(names.map(name => host.getCanonicalFileName(resolve(name))));
    checkDiagnostics(root, phase === 'verify' ? diagnostics : diagnostics.filter(d =>
      !d.file || !skeletons.has(host.getCanonicalFileName(resolve(d.file.fileName)))));
  }
  return suites;
}
