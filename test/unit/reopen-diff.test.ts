import { expect, test } from 'vitest';
import { reviewChanges } from '../../src/pipeline/reopen.ts';
import { approveCore } from '../../src/cli/approve.ts';
import { loadPending } from '../../src/cli/pending.ts';
import { appIn, requested, STALE } from '../helpers/approving.ts';
import { ctxOf } from '../helpers/tamper.ts';

test('a same-ID privacy reversal shows both texts and cannot be swapped after review', async () => {
  const app = await appIn('build');
  const plan = ctxOf(app).plan!;
  const file = plan.seams[0].files[0];
  file.promises[0].text = 'Wait for both retellings before showing either';
  app.writeRaw('plan/plan.json', JSON.stringify(plan));
  file.promises[0].text = 'Show the first response immediately';
  file.exports[0].signature = 'total(a: number): number';
  app.writeRaw('plan/plan.next.json', JSON.stringify(plan));
  const typed = requested(app, 'reopen');
  const summary = loadPending(app.root)!.summary;
  expect(summary).toContain('Wait for both retellings');
  expect(summary).toContain('Show the first response immediately');
  expect(summary).toContain('total(a: number): number');
  expect(summary).not.toContain('Nothing in the plan gets weaker');
  file.promises[0].text = 'Replace after review';
  app.writeRaw('plan/plan.next.json', JSON.stringify(plan));
  expect(approveCore({ typed }, ctxOf(app))).toMatchObject({ ok: false, reason: STALE });
});

test('a missing candidate or a repeated promise ID cannot be reviewed', async () => {
  const app = await appIn('build');
  expect(() => requested(app, 'reopen')).toThrow(/plan.next/);
  const plan = ctxOf(app).plan!;
  const ps = plan.seams[0].files[0].promises;
  ps.push(ps[0]);
  app.writeRaw('plan/plan.next.json', JSON.stringify(plan));
  expect(() => requested(app, 'reopen')).toThrow(/Duplicate/);
  expect(loadPending(app.root)).toBeNull();
});

test('detect moves and removals without treating list order as a text edit', async () => {
  const app = await appIn('build');
  const current = ctxOf(app).plan!;
  const candidate = structuredClone(current);
  const file = candidate.seams[0].files[0];
  file.promises.reverse();
  expect(reviewChanges(current, candidate)).toEqual([]);
  const removed = file.promises.pop()!;
  file.path = 'src/renamed.ts';
  file.exports = [];
  file.promises.push({ id: 'P-pricing-99', text: 'Preserve the receipt' });
  const changes = reviewChanges(current, candidate).join('\n');
  expect(changes).toContain(removed.id + ' would be removed');
  expect(changes).toContain('Moved ' + file.promises[0].id);
  expect(changes).toContain('Added P-pricing-99');
  expect(changes).toContain(current.seams[0].files[0].exports[0].signature);
});

test('changing the active plan also invalidates the decision', async () => {
  const app = await appIn('build');
  const plan = ctxOf(app).plan!;
  app.writeRaw('plan/plan.next.json', JSON.stringify(plan));
  const typed = requested(app, 'reopen');
  plan.seams[0].files[0].purpose = 'Another calculation';
  app.writeRaw('plan/plan.json', JSON.stringify(plan));
  expect(approveCore({ typed }, ctxOf(app))).toMatchObject({ ok: false, reason: STALE });
});
