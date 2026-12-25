import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { checkTypes } from '../../src/cli/guided-types.ts';
import { parsePlan } from '../../src/formats/plan.ts';
import { skeletonText, SKELETON_THROW } from '../../src/pipeline/skeleton.ts';
import { PLAN_TEXT } from '../helpers/code.ts';
import { scratchDir } from '../helpers/scratch.ts';

function project(install: 'root' | 'app' | 'none') {
  const root = scratchDir('guided-types-');
  const app = join(root, 'replacement');
  mkdirSync(join(app, 'src'), { recursive: true });
  mkdirSync(join(app, 'contracts'));
  if (install !== 'none') {
    const modules = join(install === 'root' ? root : app, 'node_modules');
    symlinkSync(resolve(import.meta.dirname, '../../node_modules'), modules, 'junction');
  }
  const plan = parsePlan(JSON.parse(PLAN_TEXT));
  plan.appRoot = 'replacement';
  plan.config = [];
  plan.seams.length = 1;
  const file = plan.seams[0].files[0];
  file.path = 'src/summary.ts';
  file.typeImports = [{ from: 'contracts/solution.ts', names: ['Summary'] }];
  file.exports = [{ name: 'summary', signature: 'summary(ok: boolean): Summary' }];
  const source = join(app, file.path);
  const contract = join(app, 'contracts/solution.ts');
  const config = join(app, 'tsconfig.json');
  const text = skeletonText('pricing', file).replace(SKELETON_THROW, 'return { ok };');
  writeFileSync(source, text);
  writeFileSync(contract, 'export interface Summary { ok: boolean }');
  return { root, app, plan, source, contract, config, file, text, check: () => checkTypes(root, plan) };
}

test('a renamed export fails even when the runtime erases the import', () => {
  const { check, contract, source } = project('root');
  expect(check).not.toThrow();
  expect(existsSync(source.replace(/\.ts$/, '.js'))).toBe(false);
  writeFileSync(contract, 'export interface SummaryView { ok: boolean }');
  expect(check).toThrow(/TS2305.*Summary/);
});

test('use only the planned config, including its paths, and check every typed file even with noCheck', () => {
  const { check, plan, source, text, config } = project('app');
  writeFileSync(source, text.replace('../contracts/solution', '@solution'));
  writeFileSync(config, JSON.stringify({
    compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler',
      paths: { '@solution': ['./contracts/solution.ts'] }, noCheck: true, skipLibCheck: true },
    files: ['contracts/solution.ts'],
  }));
  expect(check).toThrow(/TS2307.*@solution/);
  plan.config.push('tsconfig.json');
  expect(check).not.toThrow();
  writeFileSync(source, text.replace('return { ok };', "return { ok: 'no' };"));
  expect(check).toThrow(/TS2322/);
});

test('strict defaults reject missing types and malformed planned config is reported', () => {
  const { check, plan, source, text, config } = project('root');
  writeFileSync(source, text.replace('ok: boolean', 'ok'));
  expect(check).toThrow(/TS7006/);
  plan.config.push('tsconfig.json');
  expect(check).toThrow(/Missing planned tsconfig/);
  writeFileSync(config, '{"compilerOptions": { "unknownOption": true }}');
  expect(check).toThrow(/TS5023/);
});

test('local TypeScript declarations are required only for typed projects', () => {
  const { check, file } = project('none');
  expect(check).toThrow(/Install TypeScript locally/);
  file.path = 'src/summary.js';
  expect(check).not.toThrow();
});

test('check app-relative TS tests and their helpers with a composite app config', () => {
  const { plan, config, app, check, source } = project('app');
  writeFileSync(source, 'export const summary = (ok: boolean) => ({ ok });');
  plan.config.push('tsconfig.json');
  writeFileSync(config, JSON.stringify({
    compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler',
      rootDir: './src', composite: true, declarationMap: true, skipLibCheck: true, noCheck: true },
    include: ['src', 'contracts'],
  }));
  mkdirSync(join(app, 'test'));
  const helper = join(app, 'test', 'helper.ts');
  writeFileSync(helper, 'export const flag: boolean = 1;');
  writeFileSync(join(app, 'test', 'check.spec.tsx'), [
    "import { test, expect } from 'vitest';",
    "import { flag } from './helper';",
    "import { summary } from '../src/summary';",
    "test('summary', () => expect(summary(flag).ok).toBe(true));",
  ].join('\n'));
  expect(check).toThrow(/TS2322/);
  writeFileSync(helper, 'export const flag: boolean = true;');
  expect(check()).toEqual(['replacement/test/check.spec.tsx']);
}, 30000);

test('configured ambient test declarations must reach the offline suite but not the app graph', () => {
  const { root, config, source, plan, check, text } = project('root');
  plan.config.push('tsconfig.json');
  writeFileSync(config, JSON.stringify({
    compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler', skipLibCheck: true },
    include: ['src', 'contracts', '../tests/**/*.d.ts'],
  }));
  mkdirSync(join(root, 'tests'));
  writeFileSync(join(root, 'tests/globals.d.ts'), 'declare const fixtureFlag: boolean;');
  writeFileSync(join(root, 'tests/offline.test.ts'), [
    "import { test, expect } from 'vitest';",
    "import { summary } from '../replacement/src/summary';",
    "test('summary', () => expect(summary(fixtureFlag).ok).toBe(true));",
  ].join('\n'));
  expect(check()).toEqual(['tests/offline.test.ts']);
  writeFileSync(source, text.replace('return { ok };', 'return { ok: fixtureFlag };'));
  expect(check).toThrow(/TS2304.*fixtureFlag/);
}, 30000);
