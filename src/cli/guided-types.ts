// Vitest erases types. Verify the actual TypeScript graph even when every runtime promise passes.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import type { Plan } from '../formats/plan.ts';
import { locate } from '../lib/lockfiles.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { buildable } from '../pipeline/planfiles.ts';

function checkDiagnostics(root: string, diagnostics: readonly ts.Diagnostic[]): void {
  if (!diagnostics.length) return;
  const details = ts.formatDiagnostics(diagnostics.slice(0, 10), {
    getCanonicalFileName: name => name,
    getCurrentDirectory: () => root,
    getNewLine: () => '\n',
  });
  throw new Error('TypeScript verification failed.\n' + details.trimEnd());
}

function optionsFor(root: string, plan: Plan): ts.CompilerOptions {
  const configs = plan.config.filter(path => /(?:^|\/)tsconfig\.json$/.test(path));
  if (configs.length > 1) throw new Error('Choose one tsconfig.json for guided verification.');
  const required = { noEmit: true, noCheck: false, strict: true };
  if (!configs.length) return {
    ...required, target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true,
    jsx: ts.JsxEmit.ReactJSX, types: [], allowImportingTsExtensions: true,
  };
  const config = locate(root, plan.appRoot, configs[0]);
  if (!config) throw new Error('Missing planned ' + configs[0]);
  const parsed = ts.getParsedCommandLineOfConfigFile(config.abs, required, {
    ...ts.sys, getCurrentDirectory: () => root,
    onUnRecoverableConfigFileDiagnostic: problem => checkDiagnostics(root, [problem]),
  });
  if (!parsed) throw new Error('Could not read ' + config.key);
  checkDiagnostics(root, parsed.errors);
  return parsed.options;
}

/** Type-check all planned TypeScript sources, even those excluded by the app's config. Never emit. */
export function checkTypes(root: string, plan: Plan): void {
  const names = buildable(plan).filter(({ file }) => /\.(?:[cm]?ts|tsx)$/i.test(file.path))
    .map(({ file }) => join(root, placePlanPath(root, plan.appRoot, file.path)));
  if (!names.length) return;
  const options = optionsFor(root, plan);
  // The plugin bundles the compiler, but declaration files belong to the project's installation.
  const lib = [join(root, plan.appRoot), root].map(base => join(base, 'node_modules/typescript/lib'))
    .find(dir => existsSync(join(dir, ts.getDefaultLibFileName(options))));
  if (!lib) throw new Error('Install TypeScript locally in the project or replacement to verify the planned sources.');
  const host = ts.createCompilerHost(options);
  host.getCurrentDirectory = () => root;
  host.getDefaultLibLocation = () => lib;
  host.getDefaultLibFileName = opts => join(lib, ts.getDefaultLibFileName(opts));
  const program = ts.createProgram(names, options, host);
  checkDiagnostics(root, ts.getPreEmitDiagnostics(program));
}
