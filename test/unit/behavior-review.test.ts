import { expect, test } from 'vitest';
import { PlanSchema } from '../../src/formats/plan.ts';
import { behaviorReview } from '../../src/pipeline/behavior-review.ts';
import { PLAN_TEXT } from '../helpers/code.ts';

const source = 'src/App.ts';
const promise = 'P-pricing-1';
const item = { source, promise, action: 'Open', outcome: 'Show', failure: 'Private note', test: 'Refresh' };
const excluded = { source: 'tests/example.ts', reason: 'Demo only' };
const sources = [source, excluded.source];
const coverage = {
  links: [{ id: promise, featureLines: [1], inventoryLines: [1], sources: [source] }],
  unmappedSources: [], unlinkedInventoryLines: [],
};
const plan = PlanSchema.parse({ ...JSON.parse(PLAN_TEXT), behaviorReview: {
  version: 1, items: [item], exclusions: [excluded],
} });

test('decisions require a reference and a feature and cannot leak review prose in reports', () => {
  expect(behaviorReview(plan, sources, null).problems).toHaveLength(1);
  const result = behaviorReview(plan, sources, coverage);
  expect(result.problems).toEqual([]);
  expect(JSON.stringify(result.report)).not.toContain(item.failure);
  const link = coverage.links[0];
  expect(behaviorReview(plan, sources, { ...coverage, links: [{ ...link, featureLines: [] }] }).problems).toHaveLength(1);
  expect(behaviorReview(plan, sources, { ...coverage, links: [] }).problems.join()).toMatch(/Unknown/);
});

test('an exclusion must cover exactly one outstanding test file and have a reason', () => {
  const review = plan.behaviorReview!;
  for (const exclusions of [[], [excluded, excluded], [excluded, { source, reason: 'Wrong' }]]) {
    expect(behaviorReview({ ...plan, behaviorReview: { ...review, exclusions } }, sources, coverage).problems).toHaveLength(1);
  }
  for (const patch of [{ exclusions: [{ ...excluded, reason: ' ' }] }, { exclusions: undefined }, { version: 2 }]) {
    expect(PlanSchema.safeParse({ ...plan, behaviorReview: { ...review, ...patch } }).success).toBe(false);
  }
});
