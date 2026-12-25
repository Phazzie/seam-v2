import { approveCore } from '../../src/cli/approve.ts';
import { describe, expect, test } from 'vitest';
import { proofKey } from '../../src/cli/proof.ts';
import { requestApproval } from '../../src/cli/request.ts';
import { emptyRun, writeRun } from '../../src/formats/run.ts';
import { appIn, GREETING, requested } from '../helpers/approving.ts';
import { TOTAL, total } from '../helpers/code.ts';
import { ctxOf } from '../helpers/tamper.ts';

describe('source inputs to a passing review', () => {
  test('a new review for the provider alone cannot authorize a stale consumer', async () => {
    const app = await appIn('tests');
    expect(approveCore({ typed: requested(app, 'freeze') }, ctxOf(app)).ok).toBe(true);
    app.writeRaw(TOTAL, total());
    app.writeRaw(GREETING, "import { total } from '../pricing/total';\nexport function Greeting() { return total(3, 0); }");
    const ctx = ctxOf(app);
    const run = emptyRun();
    ctx.state.done = [TOTAL, GREETING];
    const approval = (path: string) => ({ key: proofKey(ctx, path), ids: [], review: 'PASS', account: 'A previously reviewed body.' });
    run.proofs[GREETING] = approval(GREETING);
    run.proofs[TOTAL] = approval(TOTAL);
    writeRun(app.root, run);
    expect(() => requestApproval(ctx, 'flips')).not.toThrow();
    // Still passes the provider's two examples, but breaks the consumer's call.
    app.writeRaw(TOTAL, total().replace('a + b', 'a === 3 ? 0 : a + b'));
    run.proofs[TOTAL] = approval(TOTAL);
    writeRun(app.root, run);
    expect(() => requestApproval(ctx, 'flips')).toThrow(/Greeting.tsx has no current/);
    ctx.state.phase = 'flip';
    app.writeRaw('CUTOVER.md', '- [x] Pricing\n- [x] Greeting\n');
    expect(() => requestApproval(ctx, 'cutover')).toThrow(/recheck src\/greeting\/Greeting.tsx/);
  });

  test('declared imports, re-exports, directory indexes and cycles are traversed without unrelated files', async () => {
    const app = await appIn('build');
    const ctx = ctxOf(app);
    const plan = ctx.plan!;
    const barrel = 'src/common/index.ts';
    const other = 'src/unrelated.ts';
    const consumer = plan.seams[1].files[0];
    consumer.imports = ['../common'];
    plan.seams[1].files.push({ ...consumer, path: barrel, imports: [] }, { ...consumer, path: other, imports: [] });
    app.writeRaw(barrel, "export { total } from '../pricing/total.js';");
    app.writeRaw(other, 'export const version = 1;');
    app.writeRaw(TOTAL, "import '../greeting/Greeting';\n" + total());
    const key = () => proofKey(ctx, GREETING);
    const before = key();
    app.writeRaw(other, 'export const version = 2;');
    expect(key()).toBe(before);
    app.writeRaw(TOTAL, app.read(TOTAL).replace('a + b', 'a - b'));
    expect(key()).not.toBe(before);
  });
});

test('an old grade after cutover gives a valid recovery path and leaves the release intact', async () => {
  const { requireCompleted } = await import('../../src/cli/proof.ts');
  const app = await appIn('tests');
  expect(approveCore({ typed: requested(app, 'freeze') }, ctxOf(app)).ok).toBe(true);
  const ctx = ctxOf(app);
  ctx.state.phase = 'cutover';
  ctx.state.done = [TOTAL, GREETING];
  const run = emptyRun();
  run.proofs[TOTAL] = { key: 'b'.repeat(64), ids: [], review: 'Prior pass' };
  writeRun(app.root, run);
  const before = app.read('.seam/run.json');
  expect(() => requireCompleted(ctx)).toThrow(/after cutover.*separate copy/);
  expect(app.read('.seam/run.json')).toBe(before);
});
