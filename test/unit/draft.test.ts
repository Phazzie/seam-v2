import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from 'vitest';
import { draftReport } from '../../src/cli/draft.ts';
import { scratchDir } from '../helpers/scratch.ts';
import { PLAN_TEXT } from '../helpers/code.ts';

test('a preview cannot quietly skip a promise, hide a duplicate file or reorder dependencies', () => {
  const root = scratchDir('preview-');
  const dir = join(root, 'plan');
  mkdirSync(dir);
  const plan = JSON.parse(PLAN_TEXT);
  const render = () => {
    writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
    return draftReport(root, 'preview');
  };
  writeFileSync(join(dir, 'FEATURES.md'), '- P-other-1 Missing');
  expect(render).toThrow(/no such promise/);
  writeFileSync(join(dir, 'FEATURES.md'), '- P-pricing-1 Add prices');
  const file = plan.seams[1].files[0];
  file.imports = [plan.buildOrder[0]];
  plan.buildOrder.reverse();
  expect(render).toThrow(/built before/);
  plan.buildOrder.reverse();
  file.path = plan.buildOrder[0];
  expect(render).toThrow(/Duplicate destination/);
  file.path = '../other.ts';
  expect(render).toThrow(/inside the app/);
});

test('draft IDs survive a checkout with Windows line endings', () => {
  const root = scratchDir('line-endings-');
  const dir = join(root, 'plan');
  mkdirSync(dir);
  writeFileSync(join(dir, 'plan.json'), PLAN_TEXT);
  const id = (end: string) => {
    writeFileSync(join(dir, 'FEATURES.md'), '- P-pricing-1 Add prices' + end);
    const result = draftReport(root, 'preview');
    if (!('draftId' in result)) throw new Error('Missing preview');
    return result.draftId;
  };
  expect(id('\r\n')).toEqual(id('\n'));
});

function rebuild() {
  const root = scratchDir('source-coverage-');
  mkdirSync(join(root, 'plan'));
  mkdirSync(join(root, 'legacy/src'), { recursive: true });
  const put = (path: string, text: string) => writeFileSync(join(root, path), text);
  const plan = { ...JSON.parse(PLAN_TEXT), appRoot: 'replacement', legacyRoot: 'legacy' };
  put('legacy/src/App.tsx', 'export default function App() {}');
  put('legacy/src/db.sql', 'select 1');
  put('plan/plan.json', JSON.stringify(plan));
  put('plan/FEATURES.md', '# Pricing\n\n- P-pricing-1 Add prices\n+ P-pricing-2 Zero prices');
  put('plan/inventory.md', '# Sources\r\n- src/App.tsx displays total\r\n- Check data sharing P-pricing-2');
  put('plan/trace.json', JSON.stringify([{ text: '- src/App.tsx displays total', promises: ['P-pricing-1'] }]));
  const preview = () => draftReport(root, 'preview');
  return { put, preview, plan, root };
}

test('a missing legacyRoot cannot turn a rebuild into a greenfield project', () => {
  const { put, plan, preview } = rebuild();
  put('plan/plan.json', JSON.stringify({ ...plan, legacyRoot: null }));
  expect(preview).toThrow(/legacyRoot/);
});

test('report exact links and unaccounted sources without copying inventory or feature text', () => {
  const { preview, put } = rebuild();
  const result = preview();
  if (!('draftId' in result)) throw new Error('Missing preview');
  expect(result.sourceCoverage).toEqual({
    links: [
      { id: 'P-pricing-1', featureLines: [3], inventoryLines: [2], sources: ['src/App.tsx'] },
      { id: 'P-pricing-2', featureLines: [4], inventoryLines: [3], sources: [] },
      { id: 'P-greeting-1', featureLines: [], inventoryLines: [], sources: [] },
    ],
    unmappedSources: ['src/db.sql'], unlinkedInventoryLines: [3],
  });
  put('plan/inventory.md', '- src/App.tsx displays total\n- src/db.sql P-pricing-2');
  expect(preview()).toMatchObject({ sourceCoverage: { unmappedSources: [], unlinkedInventoryLines: [] } });
});

test('a deleted feature still listed in trace.json must be reconciled', () => {
  const { put, preview } = rebuild();
  put('plan/inventory.md', '- src/App.tsx P-pricing-1');
  expect(preview).toThrow(/trace.json.*no matching bullet/);
});

test('a plus bullet or an ID inside another identifier cannot quietly disappear from the plan', () => {
  const { put, preview } = rebuild();
  for (const line of ['+ Retain downloads', '- P-pricing-1-old renamed', '- SampleP-pricing-1 renamed']) {
    put('plan/FEATURES.md', '- P-pricing-1 Add prices\n' + line);
    expect(preview).toThrow(/no promise covers/);
  }
});

test('an empty or unrelated source tree cannot stand in for the original app', () => {
  const { put, preview, root } = rebuild();
  rmSync(join(root, 'legacy'), { recursive: true });
  mkdirSync(join(root, 'legacy'));
  expect(preview).toThrow(/no surveyed source/i);
  put('legacy/another.ts', 'export {}');
  expect(preview).toThrow(/no inventory bullet names/i);
});

test('repeated exact mappings keep all promises, even an obsolete one that needs review', () => {
  const { put, preview } = rebuild();
  const row = (id: string) => ({ text: '- src/App.tsx displays total', promises: [id] });
  put('plan/trace.json', JSON.stringify([row('P-missing-1'), row('P-pricing-1')]));
  expect(preview).toThrow(/P-missing-1.*no such promise/);
  put('plan/trace.json', JSON.stringify([row('P-pricing-2'), row('P-pricing-1')]));
  expect(preview()).toMatchObject({ sourceCoverage: { links: [
    { sources: ['src/App.tsx'] }, { sources: ['src/App.tsx'] }, { sources: [] },
  ] } });
});

test('linked source tests still need a behavior decision before a strict rebuild', () => {
  const { put, plan, preview } = rebuild();
  put('legacy/src/view.test.ts', 'test("does not expose a private reply", () => {})');
  put('plan/inventory.md', '- src/App.tsx displays total\n- src/view.test.ts P-pricing-2 P-greeting-1');
  put('plan/FEATURES.md', '- P-pricing-1 Add\n- P-pricing-2 Zero\n- P-greeting-1 Greeting');
  expect(preview()).toMatchObject({ behaviorReview: { mode: 'absent', unreviewedTests: ['src/view.test.ts'] } });
  const entry = (promise: string, source: string) => ({
    promise, source, action: 'Open the page', outcome: 'Show prices', failure: 'Hide restricted data', test: 'Reload as guest',
  });
  const items = [entry('P-pricing-1', 'src/App.tsx'), entry('P-pricing-2', 'src/view.test.ts')];
  plan.behaviorReview = { version: 1, items, exclusions: [] };
  const save = () => put('plan/plan.json', JSON.stringify(plan));
  save();
  expect(preview).toThrow(/P-greeting-1/);
  items.push(entry('P-greeting-1', 'src/view.test.ts'));
  save();
  expect(preview()).toMatchObject({ behaviorReview: { mode: 'strict', unreviewedTests: [], reviewedPromises: 3 } });
  items[0].source = 'src/db.sql';
  save();
  expect(preview).toThrow(/inventory/i);
});
