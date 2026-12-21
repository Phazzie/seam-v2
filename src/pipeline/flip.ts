// Whether the flips can be asked for: every buildable file is done or parked, and every seam
// that talks to a real service has a real-service test.
import type { Plan } from '../formats/plan.ts';
import type { SeamState } from '../formats/state.ts';
import { buildable } from './planfiles.ts';

/** Seams that have an outside service, and so need a real-service test before they flip. */
export function seamsToFlip(plan: Plan): string[] {
  return plan.seams.filter((seam) => seam.services.length > 0).map((seam) => seam.id);
}

/** Why the flips cannot be approved yet, or null when they can. `realTests` are paths under tests/real/. */
export function flipBlock(plan: Plan, state: SeamState, realTests: readonly string[]): string | null {
  const open = buildable(plan)
    .map((item) => item.file.path)
    .filter((path) => !state.done.includes(path) && !state.parked.includes(path));
  if (open.length > 0) return `${open.join(', ')} ${open.length === 1 ? 'is' : 'are'} not done or parked, so the flips wait`;
  const missing = seamsToFlip(plan).filter((id) => !realTests.some((path) => {
    const name = path.replace(/\\/g, '/').split('/').pop() ?? '';
    return name.startsWith(id + '.') && /\.(test|spec)\.[jt]sx?$/.test(name);
  }));
  if (missing.length > 0) return `${missing.join(', ')} ${missing.length === 1 ? 'has' : 'have'} no test under tests/real/`;
  return null;
}
