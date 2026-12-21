import { describe, expect, test } from 'vitest';
import { requestApproval } from '../../src/cli/request.ts';
import { approveCore } from '../../src/cli/approve.ts';
import { loadPending } from '../../src/cli/pending.ts';
import { coverageProblems } from '../../src/cli/promises.ts';
import { results } from '../../src/cli/verify.ts';
import { checkCitations } from '../../src/pipeline/citations.ts';
import { parseVerdict } from '../../src/pipeline/verdict.ts';
import { flipBlock } from '../../src/pipeline/flip.ts';
import { appIn, requested } from '../helpers/approving.ts';
import { ctxOf } from '../helpers/tamper.ts';
import { TOTAL, total, planFile, PRACTICE_TESTS } from '../helpers/code.ts';

describe('verification belongs to the actual plan and source', () => {
  test('feature approval is invalidated even before there is a file plan', async () => {
    const app = await appIn('setup');
    app.writeRaw('plan/FEATURES.md', 'The owner chooses a spread.');
    const code = requested(app, 'features');
    expect(loadPending(app.root)?.summary).toContain('chooses a spread');
    app.writeRaw('plan/FEATURES.md', 'The app chooses a spread.');
    expect(approveCore({ typed: code }, ctxOf(app))).toMatchObject({ ok: false });
  });
  test('a comment or an unrelated assertion cannot cover the greeting', async () => {
    const app = await appIn('tests');
    app.writeRaw('tests/plan.test.ts', PRACTICE_TESTS.replace("test('P-greeting-1'", "// test('P-greeting-1'"));
    expect(coverageProblems(ctxOf(app)).join(' ')).toContain('P-greeting-1');
    expect(() => requestApproval(ctxOf(app), 'freeze')).toThrow(/P-greeting-1/);
  });
  test('citations must identify executable code, not a comment, blank line or missing line', () => {
    const { file } = planFile(TOTAL);
    const text = total();
    for (const line of [1, text.split('\n').findIndex(l => l.includes('// Step 1')) + 1, 999]) {
      expect(() => checkCitations(file, text, parseVerdict('PASS 1:' + line + ' 2:99 3:99'))).toThrow(/code/);
    }
  });
  test('skipped or missing assertions cannot earn a grade', () => {
    const suite = { name: 'tests/one.test.ts', assertionResults: [{ title: 'P-pricing-10', status: 'passed', failureMessages: [] }] };
    const read = () => results({success:true, testResults:[suite]}, ['P-pricing-1'], [suite.name], process.cwd());
    expect(read).toThrow(/No test/);
    suite.assertionResults[0] = { title: 'P-pricing-1', status: 'pending', failureMessages: [] };
    expect(read).toThrow(/Skipped/);
  });
  test('an unrelated filename under tests/real is not an integration test', async () => {
    const ctx = ctxOf(await appIn('build'));
    const plan = ctx.plan!;
    plan.seams[0].services.push({ name: 'prices', address: 'https://example.test', mutating: false });
    const state = { ...ctx.state, done: plan.buildOrder };
    expect(flipBlock(plan, state, ['tests/real/pricing-notes.txt'])).toContain('pricing');
    expect(flipBlock(plan, state, ['tests/real/pricing.real.test.ts'])).toBeNull();
  });
});
