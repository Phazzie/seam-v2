import type { Plan } from '../formats/plan.ts';
import { captures } from './captures.ts';
import type { Planned } from './planfiles.ts';

/** Resolve each export separately. Capture identity comes from the probe, never a supplied path. */
export function mockBindings(plan: Plan, { seam, file }: Planned) {
  const rows = file.mockBindings;
  if (!rows || rows.length !== file.exports.length || new Set(file.exports.map(e=>e.name)).size !== rows.length) {
    throw new Error(file.path + ' requires one mockBindings entry per export. See docs/SERVICES.md.');
  }
  return file.exports.map(exp => {
    const matches = rows.filter(row => row.name === exp.name);
    if (matches.length !== 1) throw new Error('Expected exactly one binding for ' + exp.name);
    const row = matches[0];
    if (!file.promises.some(p => p.id === row.promise)) throw new Error('Unknown mock promise ' + row.promise);
    const services = seam.services.filter(service => service.name === row.service);
    if (services.length !== 1) throw new Error('Expected one service named ' + row.service + ' in ' + seam.id);
    const pair = captures({ ...plan, seams: [{ ...seam, services }] });
    const capture = pair.find(c => c.fault === (row.outcome === 'fault'));
    if (!capture) throw new Error('No capture for ' + exp.name);
    return { ...row, capture };
  });
}
