import { mkdirSync, writeFileSync } from 'node:fs';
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
