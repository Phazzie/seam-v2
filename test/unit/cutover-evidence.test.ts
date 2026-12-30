import { runPromises } from '../../src/cli/verify.ts';
import { expect, test } from 'vitest';
import { symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { appIn, GREETING } from '../helpers/approving.ts';
import { ctxOf } from '../helpers/tamper.ts';
import { TOTAL, total } from '../helpers/code.ts';
import { writeLock } from '../../src/lib/fingerprint.ts';
import { loadRun, writeRun } from '../../src/formats/run.ts';
import { proofKey } from '../../src/cli/proof.ts';
import { requestApproval } from '../../src/cli/request.ts';
import { writeCutover } from '../../src/cli/pipelate.ts';
import { loadPending } from '../../src/cli/pending.ts';
import { approveProblem } from '../../src/cli/approve.ts';

async function project() {
  const app = await appIn('flip');
  const plan = ctxOf(app).plan!;
  plan.config = ['plan/cutover.json'];
  plan.legacyRoot = 'legacy';
  app.writeRaw('legacy/src/App.tsx','export {};');
  app.writeRaw('plan/inventory.md','- src/App.tsx P-pricing-1');
  app.writeRaw('plan/plan.json', JSON.stringify(plan));
  app.writeRaw('plan/cutover.json',JSON.stringify({
    owner:'Test team', schema:'v1 to v2', accounts:'Local IDs retained', backup:'Clone synthetic ledger',
    migration:'Add amounts once', rollback:'Restore ledger copy', newWrites:'Replay journal by ID',
  }));
  app.writeRaw(TOTAL,total());
  app.writeRaw(GREETING,'export function Greeting() { return "Hi"; }');
  app.writeRaw('tests/plan.test.ts',`import {test,expect} from 'vitest';
    test('P-pricing-1 add',()=>expect(1+2).toBe(3));
    test('P-pricing-2 zero',()=>expect(0+0).toBe(0));
    test('P-greeting-1 greet',()=>expect('Hi').toHaveLength(2));`);
  app.writeRaw('tests/cutover/rollback.test.ts',`import {test,expect} from 'vitest';
    import {total} from '../../src/pricing/total';
    test('P-pricing-1 recover original and replay only once',()=>{
      const backup = new Map([['A',5]]);
      const ledger = new Map(backup);
      ledger.set('A',0);
      const restored = new Map(backup);
      for (const key of ['B','B']) if (!restored.has(key)) restored.set(key,total(1,2));
      expect([...restored.values()]).toEqual([5,3]);
    });`);
  symlinkSync(resolve(import.meta.dirname,'../../node_modules'),app.abs('node_modules'),'junction');
  writeLock(app.root,plan);
  const ctx = ctxOf(app);
  ctx.state.done = [TOTAL,GREETING];
  const run = loadRun(app.root);
  const ids = plan.seams.flatMap(s=>s.files.flatMap(f=>f.promises.map(p=>p.id)));
  const caseSets = Object.fromEntries(runPromises(ctx,ids,undefined,true).map(row=>[row.id,row.caseSet]));
  for (const path of ctx.state.done) run.proofs[path] = { key:proofKey(ctx,path), ids, caseSets, review:'fixture' };
  writeRun(app.root,run);
  return {app,ctx};
}

test('a checked box cannot stand in for a rehearsal, and editing the page invalidates approval', async()=>{
  const {app,ctx} = await project();
  app.writeRaw('CUTOVER.md','- [x] pricing\n- [x] greeting\n');
  const request = ()=>requestApproval(ctx,'cutover');
  expect(request).toThrow(/rehearsal/i);
  expect(writeCutover(ctx)).toMatch(/ticked/);
  request();
  const pending = loadPending(app.root)!;
  expect(pending.summary).toContain('Restore ledger copy');
  expect(approveProblem(ctx,pending)).toBeNull();
  app.writeRaw('CUTOVER.md','- [x] unrelated');
  expect(approveProblem(ctx,pending)).toBeTruthy();
  expect(request).toThrow(/pricing/);
  app.writeRaw('CUTOVER.md','- [x] pricing\n- [x] greeting\n');
  app.writeRaw(TOTAL,total().replace('a + b','a - b'));
  expect(approveProblem(ctx,pending)).toBeTruthy();
},60000);

test('a failed rehearsal cannot reuse its preceding pass', async()=>{
  const {app,ctx} = await project();
  writeCutover(ctx);
  expect(loadRun(app.root).rehearsal?.suites).toEqual(['tests/cutover/rollback.test.ts']);
  // Simulate a newly reviewed build whose recovery path is broken.
  app.writeRaw(TOTAL,total().replace('a + b','a - b'));
  const run = loadRun(app.root);
  for (const path of ctx.state.done) run.proofs[path].key = proofKey(ctx,path);
  writeRun(app.root,run);
  expect(()=>writeCutover(ctx)).toThrow(/rehearsal failed/i);
  expect(loadRun(app.root).rehearsal).toBeUndefined();
  expect(()=>requestApproval(ctx,'cutover')).toThrow(/rehearsal/i);
},60000);
