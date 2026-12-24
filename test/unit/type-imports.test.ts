import { expect, test } from 'vitest';
import { parsePlan } from '../../src/formats/plan.ts';
import { checkAgainstLock } from '../../src/lib/lockcheck.ts';
import { hollowText } from '../../src/pipeline/hollow.ts';
import { SKELETON_THROW, skeletonText, skeletonsOf } from '../../src/pipeline/skeleton.ts';
import { PLAN_TEXT } from '../helpers/code.ts';
import { lockFor } from '../helpers/lockcheck.ts';

function typed() {
  const raw = JSON.parse(PLAN_TEXT);
  raw.appRoot = 'replacement';
  const file = raw.seams[0].files[0];
  file.exports = [{ name: 'agree', signature: 'agree(state: Dispute, action: Agreement): Dispute' }];
  file.typeImports = [{ from: 'contracts/turn.ts', names: ['Dispute', 'Agreement'] }];
  return { raw, file };
}

test('the planned contract type survives skeleton, hollow and fill, and stays frozen', () => {
  const plan = parsePlan(typed().raw);
  const [entry] = skeletonsOf(plan);
  const key = 'replacement/' + entry.path;
  const line = "import type { Dispute, Agreement } from '../../contracts/turn';";
  expect(entry.text).toContain(line);
  const seam = plan.seams[0];
  expect(hollowText(seam.id, seam.files[0])).toContain(line);
  const lock = lockFor(key, entry.text);
  const fill = entry.text.replace(SKELETON_THROW, 'return state;');
  expect(checkAgainstLock(key, fill, lock, plan)).toEqual([]);
  for (const changed of [
    fill.replace(line, ''), fill.replace('contracts/turn', 'contracts/other'),
    fill.replace('import type', 'import'), fill.replace('Dispute,', 'Other as Dispute,'),
  ]) expect(checkAgainstLock(key, changed, lock, plan).length, changed).toBeGreaterThan(0);
});

test('root-level screens get a relative specifier, and plans without bindings stay unchanged', () => {
  const { raw, file } = typed();
  file.path = 'App.tsx';
  expect(skeletonsOf(parsePlan(raw))[0].text).toContain("from './contracts/turn'");
  const original = parsePlan(JSON.parse(PLAN_TEXT));
  expect(original.seams[0].files[0]).not.toHaveProperty('typeImports');
  const seam = original.seams[0];
  const base = seam.files[0];
  expect(skeletonText(seam.id, { ...base, typeImports: [] })).toBe(skeletonText(seam.id, base));
});

test('only app-relative paths into contracts can produce import text', () => {
  const { raw, file } = typed();
  for (const from of [
    'src/turn.ts', '../contracts/turn.ts', '/contracts/turn.ts', 'contracts/../secret.ts',
    'contracts/..\\secret.ts', 'contracts//turn.ts', 'contracts/node_modules/pkg.ts', 'contracts/nul.ts',
    'contracts/turn.d.ts', 'contracts/turn.ts?query', "contracts/a';run();//.ts", 'contracts/turn.ts\n',
  ]) {
    file.typeImports[0].from = from;
    expect(() => parsePlan(raw), from).toThrow();
    expect(() => skeletonText('pricing', file), from).toThrow();
  }
});

test('typed importers are ordinary app-relative source paths', () => {
  const { raw, file } = typed();
  for (const path of ['../src/app.ts', 'contracts/turn.ts', 'replacement/src/app.ts', "src/app'.ts", 'App.js']) {
    file.path = path;
    expect(() => parsePlan(raw), path).toThrow();
  }
});

test('refuse reserved names, aliases, injected statements and conflicting bindings', () => {
  const { raw, file } = typed();
  for (const names of [
    [], ['default'], ['class'], ['import'], ['X as Y'], ['X } from "pkg"; run(); //'], ['Dispute', 'Dispute'],
  ]) {
    file.typeImports[0].names = names;
    expect(() => parsePlan(raw)).toThrow();
  }
  file.typeImports[0].names = ['Dispute'];
  file.typeImports.push({ from: 'contracts/new.ts', names: ['Dispute'] });
  expect(() => parsePlan(raw)).toThrow(/Duplicate binding/);
  file.typeImports.pop();
  file.exports[0].name = 'Dispute';
  expect(() => parsePlan(raw)).toThrow(/Duplicate binding/);
});
