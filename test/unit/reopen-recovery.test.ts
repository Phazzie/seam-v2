import { expect, test } from 'vitest';
import { approveCore } from '../../src/cli/approve.ts';
import { appIn, requested } from '../helpers/approving.ts';
import { ctxOf } from '../helpers/tamper.ts';
import { TOTAL } from '../helpers/code.ts';

test('a completed cutover cannot be reopened', async()=>{
  const app = await appIn('cutover');
  app.writeRaw('plan/plan.next.json',JSON.stringify(ctxOf(app).plan));
  expect(()=>requested(app,'reopen')).toThrow(/cutover/);
});

test('only current owner approval permits a restart report, and exporting it is repeatable', async()=>{
  const app = await appIn('build');
  const plan = ctxOf(app).plan!;
  plan.seams[1].files[0].imports = [TOTAL];
  app.writeRaw('plan/plan.json',JSON.stringify(plan));
  const active = app.read('plan/plan.json');
  plan.seams[0].files[0].promises[0].text = 'A proposed change';
  app.writeRaw('plan/plan.next.json',JSON.stringify(plan));
  app.writeRaw('plan/reopen-reason.txt','Retain private drafts');
  const args = ['report','--revision'];
  const typed = requested(app,'reopen');
  expect((await app.cli(args)).exitCode).toBe(1);
  expect(approveCore({typed},ctxOf(app)).ok).toBe(true);
  const first = await app.cli(args);
  expect(first.exitCode,first.stderr).toBe(0);
  const result = JSON.parse(first.stdout);
  expect(result.affected).toEqual(plan.buildOrder);
  expect(result.changedPromises).toContain('P-pricing-1');
  expect(result.driftLog).toContain('reopen-1');
  expect(result.driftLog).toContain('Retain private drafts');
  expect(result.applied).toBe(false);
  expect(result.transferredProofs).toEqual([]);
  expect((await app.cli(args)).stdout).toBe(first.stdout);
  expect(app.read('plan/plan.json')).toBe(active);
  app.writeRaw('plan/DRIFT-LOG.md','approved');
  app.writeRaw('plan/reopen-reason.txt','A different reason');
  expect((await app.cli(args)).exitCode).toBe(1);
  app.writeRaw('plan/reopen-reason.txt','Retain private drafts');
  app.writeRaw(TOTAL,app.read(TOTAL)+'// superseded');
  expect((await app.cli(args)).exitCode).toBe(1);
},30000);
