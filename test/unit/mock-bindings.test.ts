import { importAllowed } from "../../src/lib/importrules.ts";
import { symlinkSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { makeApp } from "../helpers/app.ts";
import { ctxOf } from "../helpers/tamper.ts";
import { writeMocks } from "../../src/cli/pipelate.ts";
import { expect, test } from 'vitest';
import { PLAN_TEXT } from '../helpers/code.ts';
import { PlanSchema } from '../../src/formats/plan.ts';
import { captures } from '../../src/pipeline/captures.ts';
import { mockText } from '../../src/pipeline/mocks.ts';
import { mockBindings } from '../../src/pipeline/mock-bindings.ts';
import { skeletonText } from '../../src/pipeline/skeleton.ts';

function project() {
  const raw = JSON.parse(PLAN_TEXT);
  raw.config = [];
  const seam = raw.seams[0];
  seam.services = ['price', 'tax'].map(name => ({
    name, address: 'https://example.test/' + name, mutating: false, keys: ['value'],
    fault: { address: 'https://example.test/' + name + '/missing', keys: ['error'], status: 404 },
  }));
  const file = seam.files[0];
  file.kind = 'mock';
  file.exports = ['price','missingTax'].map(name => ({ name, signature: name + '(): unknown' }));
  file.mockBindings = [
    { name: 'missingTax', service: 'tax', outcome: 'fault', promise: 'P-pricing-2' },
    { name: 'price', service: 'price', outcome: 'success', promise: 'P-pricing-1' },
  ];
  const plan = PlanSchema.parse(raw);
  return { plan, seam: plan.seams[0], file: plan.seams[0].files[0] };
}

test('two exports select distinct service outcomes by name regardless of order', () => {
  const { plan, seam, file } = project();
  const [price, wrongFault, wrongSuccess, taxFault] = captures(plan);
  seam.services.reverse();
  const bindings = mockBindings(plan, { seam, file });
  expect(bindings.map(b=>b.capture.id)).toEqual([price.id,taxFault.id]);
  const text = mockText(seam.id,file,file.path,bindings);
  expect(text).toContain('export function price()');
  expect(text).toContain('export function missingTax()');
  expect(text).toContain(price.name);
  expect(importAllowed("../../" + price.path.slice(0,-3), file.path, plan)).toBe(true);
  expect(importAllowed("../../" + wrongFault.path.slice(0,-3), file.path, plan)).toBe(false);
  expect(text).toContain(taxFault.name);
  expect(text).not.toContain(wrongSuccess.name);
  expect(text).not.toContain(wrongFault.name);
  expect(skeletonText(seam.id,file)).toContain('SKELETON');
});

test('refuse missing, ambiguous or unrelated bindings before generation', () => {
  for (const patch of [{ name: 'price' }, { service: 'absent' }, { promise: 'P-other-1' }]) {
    const { plan, seam, file } = project();
    Object.assign(file.mockBindings![0],patch);
    expect(()=>mockBindings(plan,{seam,file})).toThrow();
  }
  const { plan, seam, file } = project();
  delete file.mockBindings;
  expect(()=>mockBindings(plan,{seam,file})).toThrow(/mockBindings/);
});

test('probe, red cases and generation preserve authored work and exercise both results', async () => {
  const server = createServer((req,res)=>{
    const missing = req.url?.endsWith('/missing');
    res.writeHead(missing ? 404 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(missing ? {error:req.url} : {value:req.url}));
  });
  await new Promise<void>(ok=>server.listen(0,'127.0.0.1',ok));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('No test port');
    const {plan,seam,file} = project();
    for (const service of seam.services) {
      const local = 'http://127.0.0.1:' + address.port;
      service.address = service.address.replace('https://example.test',local);
      service.fault!.address = service.fault!.address.replace('https://example.test',local);
    }
    const app = await makeApp({phase:'probe'});
    app.writeRaw('plan/plan.json',JSON.stringify(plan));
    symlinkSync(resolve(import.meta.dirname,'../../node_modules'),app.abs('node_modules'),'junction');
    const probe = await app.cli(['probe']);
    expect(probe.exitCode,probe.stderr).toBe(0);
    file.exports[0].signature = 'price(): number';
    app.writeRaw('plan/plan.json', JSON.stringify(plan));
    app.writeRaw(file.path, skeletonText(seam.id,file));
    app.writeRaw('tests/pricing.test.ts', "import {test,expect} from 'vitest'; import {price,missingTax} from '../src/pricing/total'; test('P-pricing-1 price',()=>expect(price()).toBeDefined()); test('P-pricing-2 tax',()=>expect(missingTax()).toBeDefined());");
    expect(()=>writeMocks(ctxOf(app))).toThrow(/TS2322/);
    file.exports[0].signature = 'price(): unknown';
    app.writeRaw('plan/plan.json', JSON.stringify(plan));
    const skeleton = skeletonText(seam.id,file);
    app.writeRaw(file.path,skeleton + '// In progress\n');
    const generate = () => writeMocks(ctxOf(app));
    expect(generate()).toMatch(/No untouched/);
    expect(app.read(file.path)).toContain('In progress');
    app.writeRaw(file.path,skeleton);
    const suite = [
      "import {test,expect} from 'vitest';",
      "import {price,missingTax} from '../src/pricing/total';",
      "test('P-pricing-1 price',()=>expect(price()).toEqual({value:'/price'}));",
      "test('P-pricing-2 missing tax',()=>expect(missingTax()).toEqual({error:'/tax/missing'}));",
    ].join('\n');
    app.writeRaw('tests/pricing.test.ts',suite.replace("missingTax()).toEqual({error:'/tax/missing'})","price()).toEqual({value:'/price'})"));
    expect(generate).toThrow(/must detect/);
    expect(app.read(file.path)).toBe(skeleton);
    app.writeRaw('tests/pricing.test.ts',suite);
    expect(generate()).toContain('Wrote');
    expect(app.read(file.path)).toContain('missingTax');
    expect(generate()).toMatch(/No untouched/);
  } finally { server.close(); }
}, 120000);
