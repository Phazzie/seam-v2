import { symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { PRACTICE_FEATURES } from '../helpers/code.ts';
import { makeApp } from '../helpers/app.ts';
import { ctxOf } from '../helpers/tamper.ts';
import { loadRun, writeRun } from '../../src/formats/run.ts';
import { captures } from '../../src/pipeline/captures.ts';
import { runLive, runPromises } from '../../src/cli/verify.ts';
import { requireLive } from '../../src/cli/service-proof.ts';
import { writeLock } from '../../src/lib/fingerprint.ts';
import { requestApproval } from '../../src/cli/request.ts';
import { approveProblem } from '../../src/cli/approve.ts';
import { loadPending } from '../../src/cli/pending.ts';
import { frozenInputs, proofKey } from '../../src/cli/proof.ts';
import { hash } from '../../src/lib/text.ts';

const suite = 'tests/real/pricing.test.ts';
const prelude = "import {test,expect} from 'vitest';\n";

async function project(origin: string) {
  const app = await makeApp({ phase: 'probe', files: { 'plan/FEATURES.md': PRACTICE_FEATURES } });
  const plan = ctxOf(app).plan!;
  plan.seams[0].services = [{ name: 'catalog', address: origin + '/price', keys: ['price','meta'], mutating: false,
    fault: { address: origin + '/missing', status: 404, keys: ['error'] } }];
  app.writeRaw('plan/plan.json', JSON.stringify(plan));
  symlinkSync(resolve(import.meta.dirname, '../../node_modules'), app.abs('node_modules'), 'junction');
  return app;
}

test('offline grading fails even when a test swallows the network error', async () => {
  const app = await project('https://example.test');
  app.writeRaw('tests/price.test.ts', prelude + `test('P-pricing-1',async()=>{
    try { await fetch('http://127.0.0.1:1/'); } catch {}
    expect(true).toBe(true);
  })`);
  expect(() => runPromises(ctxOf(app), ['P-pricing-1'])).toThrow(/blocked network/);
});

test('skips, failures and green tests without observed service replies cannot authorize a switch', async () => {
  const app = await project('https://example.test');
  const ctx = ctxOf(app);
  const check = () => runLive(ctx, [suite], captures(ctx.plan!));
  for (const text of ["test.skip('skip',()=>{})", "test('bad',()=>expect(false).toBe(true))", "test('empty',()=>{})"]) {
    app.writeRaw(suite, prelude + text);
    expect(check).toThrow(/skipped|live suite|No live fetch/);
  }
}, 60000);

test('both planned outcomes must be observed, and the approval rechecks current evidence', async () => {
  let status = 200;
  let replies: string[] = [];
  const server = createServer((req,res) => {
    const good = req.url === '/price';
    res.writeHead(good ? status : 404, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' });
    const normal = good ? { price: 5, meta: { access_token: 'hidden' }, extra: 'private' } : { error: 'missing' };
    res.end(gzipSync(replies.shift() ?? JSON.stringify(normal)));
  });
  await new Promise<void>(ok => server.listen(0,'127.0.0.1',ok));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('missing port');
    const origin = 'http://127.0.0.1:' + address.port;
    const app = await project(origin);
    const plan = ctxOf(app).plan!;
    const [good, bad] = captures(plan);
    status = 403;
    expect((await app.cli(['probe'])).exitCode).toBe(1);
    expect((await app.cli(['advance'])).exitCode).toBe(1);
    status = 200;
    const probe = await app.cli(['probe']);
    expect(probe.exitCode,probe.stderr).toBe(0);
    expect(app.read(good.path)).toContain('[redacted]');
    expect(app.read(good.path)).not.toMatch(/hidden|private/);
    expect(app.read(bad.path)).toContain('missing');
    const answer = app.read(good.path);
    app.writeRaw(good.path, answer + ' ');
    expect((await app.cli(['advance'])).exitCode).toBe(1);
    app.writeRaw(good.path, answer);
    expect((await app.cli(['advance'])).exitCode).toBe(0);
    app.writeRaw(suite, prelude + `test('pricing',async()=>{
      const price = await fetch(new Request('${origin}/price'));
      expect(price.status).toBe(200);
      expect((await price.json()).price).toBe(5);
      expect((await fetch('${origin}/price')).status).toBe(200);
      expect((await fetch('${origin}/missing')).status).toBe(404);
    })`);
    // Isolate the release gate from the separate mock build-loop tests.
    const paths = plan.seams.flatMap(s => s.files.map(f => f.path));
    for (const path of paths) app.writeRaw(path, 'export function sample() { return 1; }');
    const appState = ctxOf(app).state;
    app.writeRaw('.seam/state.json', JSON.stringify({...appState,phase:'build',done:paths}));
    writeLock(app.root, plan);
    const ctx = ctxOf(app);
    const run = loadRun(app.root);
    for (const path of paths) run.proofs[path] = { key: proofKey(ctx,path), ids: [], review: 'test setup' };
    writeRun(app.root,run);
    expect(() => requestApproval(ctx,'flips')).toThrow(/--real/);
    // A 200 and 404 are insufficient when the service has changed after the probe.
    // The first response has all fields. A later missing field must still fail.
    const valid = '{"price":5,"meta":false}';
    for (const [second, fault] of [
      ['{"price":5,"extra":"private"}', '{"error":"missing"}'],
      [valid, '{"error":null}'],
      [valid, '<html>private</html>'],
    ]) {
      replies = [valid, second, fault];
      const failed = await app.cli(['flip-check','--real']);
      expect(failed.exitCode, failed.stderr).toBe(1);
      expect(failed.stderr).toContain('required JSON fields');
      expect(failed.stderr).not.toContain('private');
      expect(loadRun(app.root).live).toBeUndefined();
    }
    // Header-only evidence from older releases must be rechecked after an upgrade.
    run.live = { revision: hash(JSON.stringify([ctx.lock, frozenInputs(ctx)])), at: Date.now(), phase: 'build' };
    writeRun(app.root,run);
    expect(() => requestApproval(ctx,'flips')).toThrow(/--real/);
    const result = await app.cli(['flip-check','--real']);
    expect(result.exitCode,result.stderr).toBe(0);
    requestApproval(ctx,'flips');
    const pending = loadPending(ctx.root)!;
    expect(approveProblem(ctx,pending)).toBeNull();
    expect(() => requireLive({...ctx,state:{...ctx.state,phase:'flip'}})).toThrow(/--real/);
    const verified = loadRun(app.root);
    verified.live!.at -= 3600001;
    writeRun(app.root, verified);
    expect(approveProblem(ctx,pending)).toContain('--real');
    verified.live!.at = Date.now();
    writeRun(app.root,verified);
    status = 403;
    expect((await app.cli(['flip-check','--real'])).exitCode).toBe(1);
    expect(approveProblem(ctx,pending)).toContain('--real');
  } finally { server.close(); }
}, 90000);

test('refuse unapproved origins, embedded credentials, missing faults, and implicit writes', async () => {
  const plan = ctxOf(await project('https://example.test')).plan!;
  const service = plan.seams[0].services[0];
  service.fault!.address = 'https://other.test/missing';
  expect(() => captures(plan)).toThrow(/same service/);
  service.fault!.address = 'https://example.test/missing';
  service.address = 'https://example.test/?api_key=demo';
  expect(() => captures(plan)).toThrow(/credentials/);
  service.address = 'https://example.test/';
  service.body = { sku: 'a' };
  expect(() => captures(plan)).toThrow(/mutating/);
  service.mutating = true;
  expect(captures(plan)[0].method).toBe('POST');
  delete service.fault;
  expect(() => captures(plan)).toThrow(/fault case/);
});

test('guarded probes cannot be opted into from a piped process', async () => {
  const app = await project('https://example.test');
  const plan = ctxOf(app).plan!;
  const service = plan.seams[0].services[0];
  service.bearer = true;
  app.writeRaw('plan/plan.json',JSON.stringify(plan));
  expect((await app.cli(['probe','--auth'])).stderr).toContain('terminal');
  service.bearer = false;
  service.mutating = true;
  app.writeRaw('plan/plan.json',JSON.stringify(plan));
  expect((await app.cli(['probe','--mutating'])).stderr).toContain('terminal');
});

test('ambiguous POST operations fail before probing, even with different bodies', async () => {
  const plan = ctxOf(await project('https://example.test')).plan!;
  const services = plan.seams[0].services;
  const first = services[0];
  first.mutating = true;
  first.body = { operation: 'translate' };
  services.push({ ...first, body: { operation: 'judge' },
    fault: { ...first.fault!, address: 'https://example.test/bad' } });
  expect(() => captures(plan)).toThrow(/Ambiguous live targets/);
  services[1].address += '/judge';
  expect(captures(plan)).toHaveLength(4);
});

test('mock network guard rejects numeric-string TCP ports before connecting', async () => {
  const app = await project('https://example.test');
  app.writeRaw('tests/socket.test.ts', prelude + `
    import {Socket} from 'node:net';
    test('P-pricing-1',()=>{
      const socket = new Socket();
      socket.on('error',()=>{});
      try { socket.connect('12345','127.0.0.1'); } catch {} finally { socket.destroy(); }
      expect(socket.destroyed).toBe(true);
    });
  `);
  expect(() => runPromises(ctxOf(app), ['P-pricing-1'])).toThrow(/blocked network/);
});
