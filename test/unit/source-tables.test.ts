import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { scratchDir } from '../helpers/scratch.ts';
import { PLAN_TEXT, TOTAL } from '../helpers/code.ts';
import { draftReport } from '../../src/cli/draft.ts';
import { runPromises } from '../../src/cli/verify.ts';
import { coverageProblems } from '../../src/cli/promises.ts';
import { tableTests, discoverTables } from '../../src/cli/source-tables.ts';

function example() {
  const root = scratchDir('table-review-');
  function put(key: string, text: string) {
    mkdirSync(dirname(join(root,key)), {recursive:true});
    writeFileSync(join(root,key),text);
  }
  const values = Array.from({length:17},(_,i)=>['trigger '+i, 'private explanation']);
  const source = 'src/rules.ts';
  put('legacy/'+source, 'throw Error("never run"); const RULES = '+JSON.stringify(values)+' as const;');
  const plan = JSON.parse(PLAN_TEXT);
  Object.assign(plan, {appRoot:'replacement',legacyRoot:'legacy',config:[],buildOrder:[TOTAL]});
  plan.seams.length=1;
  const file = plan.seams[0].files[0];
  file.exports=[{name:'matches',signature:'matches(text: string): boolean'}];
  file.promises.length=1;
  const promise = file.promises[0].id;
  plan.behaviorReview={version:1,items:[{promise,source,action:'Scan',outcome:'Match',failure:'No misses',test:'Verify'}],
    exclusions:[],tables:[{promise,source,table:'RULES',column:0,handler:'matches',expect:'true'}]};
  put('plan/plan.json',JSON.stringify(plan));
  put('plan/inventory.md','- '+source+' '+promise);
  put('plan/FEATURES.md','- Scan '+promise);
  put('tests/check.test.ts', "import {test,expect} from 'vitest'; import {matches} from '../replacement/src/pricing/total'; test('P-pricing-1 ordinary',()=>expect(matches('trigger 1')).toBe(true));");
  const implement=(n:number)=>put('replacement/'+TOTAL,'export function matches(s:string){return '+JSON.stringify(values.slice(0,n).map(v=>v[0]))+'.includes(s)}');
  return {root,put,ctx:{root,appRoot:join(root,'replacement'),plan},implement,promise};
}

test('a single passing handpicked case misses eleven original rows',()=>{
  const {root,ctx,implement,promise,put}=example();
  symlinkSync(resolve(import.meta.dirname,'../../node_modules'),join(root,'node_modules'),'junction');
  implement(6);
  const manual = structuredClone(ctx);
  delete manual.plan.behaviorReview.tables;
  expect(runPromises(manual,[promise])[0].passed).toBe(true);
  expect(coverageProblems(ctx).join()).toMatch(/seam-tables/);
  const content=tableTests(ctx);
  expect(content).not.toContain('private explanation');
  put('tests/seam-tables.test.ts',content);
  expect(coverageProblems(ctx)).toEqual([]);
  const missed=runPromises(ctx,[promise])[0];
  expect(missed.caseFailures.filter(errors=>errors.length)).toHaveLength(11);
  implement(17);
  expect(runPromises(ctx,[promise])[0].passed).toBe(true);
  put('tests/seam-tables.test.ts',content.replace('trigger 16','trigger 1'));
  expect(()=>runPromises(ctx,[promise])).toThrow(/seam-tables/);
},60000);

test('inventory shows row counts without original values or importing the reference',()=>{
  const {ctx,root,put}=example();
  expect(discoverTables(join(root,'legacy'))).toMatchObject([{table:'RULES',rows:17}]);
  const preview=draftReport(root,'preview');
  expect(JSON.stringify(preview)).not.toContain('private explanation');
  expect(preview).toMatchObject({tableChecks:[{rows:17}]});
  put('legacy/src/rules.ts','const RULES = [["first"], [computed()]]');
  expect(()=>tableTests(ctx)).toThrow(/literal/);
});

test('a repository-root reference keeps generated tests and relative imports inside the replacement',()=>{
  const {root,ctx,implement,promise,put}=example();
  symlinkSync(resolve(import.meta.dirname,'../../node_modules'),join(root,'node_modules'),'junction');
  ctx.plan.legacyRoot='.';
  ctx.plan.behaviorReview.tables[0].source='legacy/src/rules.ts';
  implement(17);
  const content=tableTests(ctx);
  expect(content).toContain('"../src/pricing/total"');
  expect(coverageProblems(ctx).join()).toContain('replacement/tests/seam-tables.test.ts');
  put('replacement/tests/seam-tables.test.ts',content);
  expect(coverageProblems(ctx)).toEqual([]);
  expect(runPromises(ctx,[promise])[0].passed).toBe(true);
},30000);
