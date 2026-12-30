import { rel, resolveReal } from '../lib/paths.ts';
import { checkAgainstLock } from '../lib/lockcheck.ts';
import { fingerprintCode } from '../lib/codeprint.ts';
import { normalize } from '../lib/text.ts';
import { withLock } from '../lib/store.ts';
import { mockBindings } from '../pipeline/mock-bindings.ts';
import { mockText } from '../pipeline/mocks.ts';
import { destination } from './pipeplan.ts';
import { checkMockTypes } from './guided-types.ts';
import { buildable } from '../pipeline/planfiles.ts';
import { skeletonText } from '../pipeline/skeleton.ts';
import type { Ctx } from '../types.ts';
import { fingerprintsOf, sameFingerprints } from './pending.ts';
import { verifyMockControls } from './pipeexam.ts';
import { readText } from './pipeio.ts';
import { requireCaptures } from './service-proof.ts';
import { runPromises } from './verify.ts';

/** Exercise candidates in disposable copies. Never hold the project lock while running project tests. */
export function generateMocks(ctx: Ctx, save: (ctx: Ctx, key: string, text: string) => void): string {
  const { plan, root } = ctx;
  if (!plan) throw new Error('There is no plan.');
  const mocks = buildable(plan).filter(item => item.file.kind === 'mock');
  if (!mocks.length) return 'The plan has no mock files.';
  requireCaptures(ctx);
  const before = fingerprintsOf(root, plan);
  const candidates = mocks.flatMap(item => {
    const { seam, file } = item;
    const key = destination(ctx, file.path);
    if (rel(resolveReal(root, '.'), resolveReal(root, key)) !== key) throw new Error('Unexpected mock target ' + key);
    const current = readText(root, key);
    if (current === null) throw new Error('Generate the skeleton first for ' + key);
    if (normalize(current) !== normalize(skeletonText(seam.id, file))) return [];
    const bindings = mockBindings(plan, item);
    const failures = runPromises(ctx, file.promises.map(p => p.id));
    if (failures.some(row => row.passed)) throw new Error('Expected failing tests for the untouched mock ' + key);
    const text = mockText(seam.id, file, key, bindings);
    const issues = checkAgainstLock(key, text, { version: 1, files: { [key]: fingerprintCode(key, current) } }, plan);
    if (issues.length) throw new Error(issues.join('\n'));
    return [{ item, key, text, bindings }];
  });
  if (!candidates.length) return 'No untouched mock skeletons.';
  checkMockTypes(root, plan, candidates);
  for (const { item, key, text, bindings } of candidates) {
    const { file, seam } = item;
    const ids = file.promises.map(p=>p.id);
    const run = (body: string) => runPromises(ctx, ids, { path: file.path, text: body });
    const measured = run(text);
    if (measured.some(row=>!row.passed)) throw new Error('Mock candidate failed offline tests for ' + key);
    verifyMockControls(ctx, item, measured);
    for (const [index, binding] of bindings.entries()) {
      const control = run(mockText(seam.id, file, key, bindings, index));
      const result = control.find(row=>row.id === binding.promise);
      if (!result || result.passed || result.caseSet !== measured.find(row=>row.id === binding.promise)?.caseSet) {
        throw new Error(binding.promise + ' must detect the missing result of ' + binding.name);
      }
    }
  }
  withLock(root, () => {
    requireCaptures(ctx);
    if (!sameFingerprints(before, fingerprintsOf(root, plan))) throw new Error('Mock inputs changed during checks.');
    for (const { item, key } of candidates) {
      if (destination(ctx, item.file.path) !== key || rel(resolveReal(root, '.'), resolveReal(root, key)) !== key) {
        throw new Error('Mock destination changed during checks.');
      }
    }
    for (const { key, text } of candidates) save(ctx, key, text);
  });
  return 'Wrote ' + candidates.map(c=>c.key).join(', ') + '.';
}
