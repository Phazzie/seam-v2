import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { previewInputs } from '../../src/cli/draft.ts';
import { guided } from '../../src/cli/guided.ts';
import { hash } from '../../src/lib/text.ts';
import { sourceFiles } from '../../src/cli/inventory.ts';
import { SKELETON_THROW } from '../../src/pipeline/skeleton.ts';
import { PLAN_TEXT, TOTAL } from '../helpers/code.ts';
import { scratchDir } from '../helpers/scratch.ts';

function project() {
  const root = scratchDir('guided-');
  function write(path: string, text: string) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const plan = JSON.parse(PLAN_TEXT);
  Object.assign(plan, { appRoot: 'replacement', legacyRoot: 'legacy', buildOrder: [TOTAL], config: [] });
  plan.seams.length = 1;
  write('legacy/src/App.tsx', 'export const total = (a, b) => a + b');
  write('legacy/.history/src/Old.tsx', 'text');
  write('plan/plan.json', JSON.stringify(plan));
  write('plan/FEATURES.md', '- P-pricing-1 Add prices\n- P-pricing-2 Zero prices');
  write('plan/inventory.md', '- src/App.tsx shows total P-pricing-1');
  const tests = [
    "import { expect, test } from 'vitest';",
    "import { total } from '../replacement/src/pricing/total';",
    "test('P-pricing-1 add', () => expect(total(4, 1)).toBe(5));",
    "test('P-pricing-2 zero', () => expect(total(0, 0)).toBe(0));",
  ].join('\n');
  const { draft } = previewInputs(root);
  const key = 'replacement/' + TOTAL;
  const run = (step: string, id = draft.draftId) => guided(root, [step, id]);
  return { root, plan, write, tests, draft, run, key };
}

test('a changed proposal, a nonempty target and an initialized ancestor all prevent scaffolding', () => {
  const { root, write, run } = project();
  expect(sourceFiles(join(root, 'legacy'), null)).toEqual(['src/App.tsx']);
  expect(() => run('scaffold', 'a'.repeat(64))).toThrow(/Draft changed/);
  expect(existsSync(join(root, 'replacement'))).toBe(false);
  write('replacement/keep', 'original');
  expect(() => run('scaffold')).toThrow(/empty/);
  expect(readFileSync(join(root, 'replacement/keep'), 'utf8')).toBe('original');
  write('.seam/state', '{}');
  expect(() => guided(join(root, 'replacement'), ['scaffold', 'a'.repeat(64)])).toThrow(/initialized/);
});

test('linked targets and test directories are never used as project inputs', () => {
  const a = project();
  symlinkSync(join(a.root, 'legacy'), join(a.root, 'replacement'), 'junction');
  expect(() => a.run('scaffold')).toThrow(/unlinked/);
  const b = project();
  b.run('scaffold');
  symlinkSync(join(b.root, 'legacy'), join(b.root, 'tests'), 'junction');
  expect(() => b.run('baseline')).toThrow(/unlinked/);
});

test('baseline requires contracts, coverage and unmodified bodies, and rejects unplanned code', () => {
  const { root, write, plan, key, tests } = project();
  plan.seams[0].files[0].typeImports = [{ from: 'contracts/money.ts', names: ['Money'] }];
  write('plan/plan.json', JSON.stringify(plan));
  const { draft } = previewInputs(root);
  guided(root, ['scaffold', draft.draftId]);
  const baseline = () => guided(root, ['baseline', draft.draftId]);
  expect(baseline).toThrow(/Missing type contract/);
  write('replacement/contracts/money.ts', 'export type Money = number; export const total = () => 5;');
  expect(baseline).toThrow(/contracts may not contain code/);
  write('replacement/contracts/money.ts', 'export type Money = number;');
  expect(baseline).toThrow(/needs a test/);
  symlinkSync(resolve(import.meta.dirname, '../../node_modules'), join(root, 'node_modules'), 'junction');
  write('tests/add.test.ts', tests);
  expect(baseline()).toHaveProperty('baselineId');
  write(key, 'export const total = () => 1;');
  expect(baseline).toThrow(/original unmodified/);
  write('replacement/src/extra.ts', 'export const hidden = 2;');
  expect(baseline).toThrow(/Unplanned source/);
});

test('bundled CLI carries a fresh rebuild through offline proof and reports the limits of that evidence', () => {
  const { root, write, key, tests, run, draft } = project();
  const cli = (...args: string[]) => JSON.parse(execFileSync(process.execPath,
    [resolve(import.meta.dirname, '../../dist/seam.mjs'), ...args], { cwd: root, encoding: 'utf8' }));
  symlinkSync(resolve(import.meta.dirname, '../../node_modules'), join(root, 'node_modules'), 'junction');
  const id = cli('preview').draftId;
  expect(cli('guided', 'scaffold', id).created).toEqual([key]);
  const skeleton = readFileSync(join(root, key), 'utf8');
  expect(skeleton).toBe(draft.skeletons[0].text);
  write('tests/add.test.ts', tests);
  const { baselineId } = cli('guided', 'baseline', id);
  const verify = () => run('verify', baselineId);
  const status = () => run('status', baselineId);
  expect(status()).toMatchObject({ unfinished: [key], readyForCutover: false, requirements: [
    { id: 'P-pricing-1', sources: ['src/App.tsx'], implementation: 'skeleton', offline: 'unverified' },
    { id: 'P-pricing-2', sources: [], implementation: 'skeleton', offline: 'unverified' },
  ] });
  expect(verify).toThrow(/Unfinished/);
  write(key, skeleton.replace(SKELETON_THROW, 'return a + b;'));
  const resumed = cli('guided', 'status', baselineId);
  expect(resumed.unfinished).toEqual([]);
  expect(resumed.requirements[0]).toMatchObject({ implementation: 'changed', offline: 'unverified' });
  expect(resumed.passed).toBeUndefined();
  const report = cli('guided', 'verify', baselineId);
  expect(report.revision).toBe(resumed.revision);
  expect(report.requirements[0]).toMatchObject({ id: 'P-pricing-1', path: key, cases: 1,
    offline: 'passed', review: 'unverified', live: 'unverified', decision: 'absent' });
  expect(report).toMatchObject({ baselineId, draftId: id, guarded: false, ownerApproval: false,
    independentReview: false, typeChecked: [key], liveServicesVerified: false, readyForCutover: false, passed: ['P-pricing-1', 'P-pricing-2'] });
  expect(report.testTypesChecked).toEqual(['tests/add.test.ts']);
  expect(report.sourceCoverage).toEqual(draft.sourceCoverage);
  expect(report.sourceCoverage.links[0]).toEqual({
    id: 'P-pricing-1', sources: ['src/App.tsx'], inventoryLines: [1], featureLines: [1],
  });
  const suites = [{ path: 'tests/add.test.ts', cases: 1 }];
  expect(report.comparison).toEqual([{
    path: key, seam: 'pricing', skeletonHash: hash(skeleton), implementationHash: hash(readFileSync(join(root, key), 'utf8')),
    promises: [{ id: 'P-pricing-1', suites }, { id: 'P-pricing-2', suites }],
  }]);
  expect(existsSync(join(root, '.seam'))).toBe(false);
  write('tests/add.test.ts', tests.replace('toBe(5)', 'toBeDefined()'));
  expect(verify).toThrow(/Baseline mismatch/);
  expect(status).toThrow(/Baseline mismatch/);
  write('tests/add.test.ts', tests);
  write('legacy/src/App.tsx', 'export const total = () => 0');
  expect(verify).toThrow(/Baseline mismatch/);
  expect(status).toThrow(/Baseline mismatch/);
}, 90000);

test('a JavaScript module cannot bypass contract rules in an app-relative contracts directory', () => {
  const { write, run, tests } = project();
  run('scaffold');
  write('tests/add.test.ts', tests);
  write('replacement/contracts/helper.js', 'export const sum = (a, b) => a + b;');
  expect(() => run('baseline')).toThrow(/contract scripts must be .ts/);
});

test('reject a test that Vitest can run but TypeScript cannot compile before freezing it', () => {
  const { root, run, tests, write } = project();
  run('scaffold');
  symlinkSync(resolve(import.meta.dirname, '../../node_modules'), join(root, 'node_modules'), 'junction');
  write('tests/add.test.ts', tests.replace('total(4, 1)', 'total(...[4, 1].map(Number))'));
  expect(() => run('baseline')).toThrow(/TS2556/);
  write('tests/add.test.ts', tests);
  write('tests/real/service.test.ts', 'const unrelated: never = true;');
  expect(run('baseline')).toMatchObject({ testTypesChecked: ['tests/add.test.ts'] });
}, 30000);

test('an inferred return is unknown on the untouched skeleton and checked on the implementation', () => {
  const { root, plan, write, key, tests } = project();
  symlinkSync(resolve(import.meta.dirname, '../../node_modules'), join(root, 'node_modules'), 'junction');
  plan.seams[0].files[0].exports[0].signature = 'total(a: number, b: number)';
  write('plan/plan.json', JSON.stringify(plan));
  const { draft } = previewInputs(root);
  guided(root, ['scaffold', draft.draftId]);
  const skeleton = readFileSync(join(root, key), 'utf8');
  write('tests/add.test.ts', tests.replace('total(4, 1)', 'total(4, 1).price'));
  const before = guided(root, ['baseline', draft.draftId]);
  expect(readFileSync(join(root, key), 'utf8')).toBe(skeleton);
  if (!('baselineId' in before) || !before.baselineId) throw new Error('Expected a baseline');
  const id = before.baselineId;
  write(key, skeleton.replace(SKELETON_THROW, 'return a + b;'));
  expect(() => guided(root, ['verify', id])).toThrow(/TS2339.*price/);
}, 30000);

test('history distinguishes a committed baseline from later edits and same-commit work',()=>{
  const { root, run, write, tests, key } = project();
  const git = (...args:string[])=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{cwd:root}).toString().trim();
  git('init','-q');
  run('scaffold');
  write('tests/pricing.test.ts',tests);
  symlinkSync(resolve(import.meta.dirname, '../../node_modules'), join(root, 'node_modules'), 'junction');
  const receipt = run('baseline');
  if (!('baselineId' in receipt) || !receipt.baselineId) throw new Error('Expected a baseline');
  const id = receipt.baselineId;
  const commit = ()=>{
    git('add','-f','legacy','tests','replacement','plan');
    git('commit','-qm','snapshot');
    return git('rev-parse','HEAD');
  };
  const skeleton = readFileSync(join(root,key),'utf8');
  const start = commit();
  const compare = ()=>guided(root,['history',id,start]);
  expect(compare).toThrow(/skeleton/);
  const body = readFileSync(join(root,key),'utf8').replace(SKELETON_THROW,'return a + b;');
  write(key,body);
  expect(compare).toThrow(/distinct/);
  commit();
  expect(compare()).toMatchObject({snapshotsMatch:true,preexisting:[],independentReview:false,testExecutionProven:false});
  write(key,body+'\n// changed');
  expect(compare()).toMatchObject({snapshotsMatch:false,headMismatch:[key]});
  const wrongBaseline = commit();
  write(key,skeleton);
  const restored = commit();
  write(key,body);
  commit();
  expect(guided(root,['history',id,wrongBaseline])).toMatchObject({snapshotsMatch:false,baselineMismatch:[key]});
  expect(guided(root,['history',id,restored])).toMatchObject({snapshotsMatch:true,preexisting:[key]});
},30000);
