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

// A throwing function declaration infers void. Until its implementation exists,
// leave only an unannotated result open in the compiler's view of the skeleton.
// Keep the actual skeleton, parameter types and explicit return contracts intact.
function baselineHost(host: ts.CompilerHost, skeletons: Set<string>): ts.CompilerHost {
  return {
    ...host,
    getSourceFile(path, target, ...rest) {
      const source = host.getSourceFile(path, target, ...rest);
      if (!source || !skeletons.has(host.getCanonicalFileName(resolve(path)))) return source;
      let text = source.text;
      for (const node of [...source.statements].reverse()) {
        if (!ts.isFunctionDeclaration(node) || node.type || !node.body) continue;
        const start = node.body.getStart(source);
        text = text.slice(0, start) + ': any ' + text.slice(start);
      }
      return text === source.text ? source : ts.createSourceFile(path, text, target, true);
    },
  };
}

function compilerHost(root: string, plan: Plan, options: ts.CompilerOptions) {
  // The plugin bundles the compiler, but declaration files belong to the project's installation.
  const lib = [join(root, plan.appRoot), root].map(base => join(base, 'node_modules/typescript/lib'))
    .find(dir => existsSync(join(dir, ts.getDefaultLibFileName(options))));
  if (!lib) throw new Error('Install TypeScript locally in the project or replacement to verify TypeScript sources and tests.');
  const host = ts.createCompilerHost(options);
  host.getCurrentDirectory = () => root;
  host.getDefaultLibLocation = () => lib;
  host.getDefaultLibFileName = opts => join(lib, ts.getDefaultLibFileName(opts));
  return host;
}

/** Validate fixture values against the declared returns without writing a candidate to disk. */
export function checkMockTypes(root: string, plan: Plan, files: {key: string; text: string}[]) {
  const { options, declarations } = optionsFor(root, plan);
  const host = compilerHost(root, plan, options);
  const names = files.map(file => join(root, file.key));
  const key = (path: string) => host.getCanonicalFileName(resolve(path));
  const replacements = new Map(files.map((file,i) => [key(names[i]), file.text]));
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (path, target, ...rest) => {
    const text = replacements.get(key(path));
    return text === undefined ? read(path, target, ...rest) : ts.createSourceFile(path, text, target, true);
  };
  const program = ts.createProgram([...names, ...declarations], options, host);
  for (const name of names) if (!program.getSourceFile(name)) throw new Error('Expected TypeScript mock ' + name);
  checkDiagnostics(root, ts.getPreEmitDiagnostics(program));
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
  const host = compilerHost(root, plan, options);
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
    const skeletons = new Set(names.map(name => host.getCanonicalFileName(resolve(name))));
    const compiler = phase === 'baseline' ? baselineHost(host, skeletons) : host;
    const program = ts.createProgram(roots, testOptions, compiler);
    const diagnostics = ts.getPreEmitDiagnostics(program);
    // Skeleton arguments are deliberately unused. Verify checks all application diagnostics.
    checkDiagnostics(root, phase === 'verify' ? diagnostics : diagnostics.filter(d =>
      !d.file || !skeletons.has(host.getCanonicalFileName(resolve(d.file.fileName)))));
  }
  return suites;
}
