// Moving the phase between the two approvals. The script decides; the model only runs the command.
// Freeze, flips and cutover are not here: those wait for the owner.
import type { Phase } from '../types.ts';

/** What the script can see, without reading the disk itself. */
export interface AdvanceFacts {
  phase: Phase;
  hasServices: boolean;
  probesDone: boolean;
  planOk: boolean;
  skeletonsWritten: boolean;
}

/** The phase to move to, and the sentence to show. `ok` is false when it is not time. */
export type Advance = { ok: true; next: Phase; said: string } | { ok: false; said: string };

/** Where `facts.phase` may move, if its checks hold. */
export function advance(facts: AdvanceFacts): Advance {
  const { phase } = facts;
  if (phase === 'plan1') {
    const next: Phase = facts.hasServices ? 'probe' : 'plan2';
    return { ok: true, next, said: facts.hasServices ? 'There are outside services, so the next step is the probe.' : 'There are no outside services, so the probe is skipped.' };
  }
  if (phase === 'probe') {
    return facts.probesDone
      ? { ok: true, next: 'plan2', said: 'The probe has saved its answers. Next is the contracts and the file plan.' }
      : { ok: false, said: 'The probe has not saved an answer for every read-only service yet.' };
  }
  if (phase === 'plan2') {
    return facts.planOk
      ? { ok: true, next: 'skeleton', said: 'The plan checks out. Next the skeletons are written.' }
      : { ok: false, said: 'The plan still has problems, so it stays in this phase. Run seam check-plan.' };
  }
  if (phase === 'skeleton') {
    return facts.skeletonsWritten
      ? { ok: true, next: 'tests', said: 'The skeletons are written. Next the tests are written, then checked.' }
      : { ok: false, said: 'The skeletons are not all written yet. Run seam skeleton.' };
  }
  if (phase === 'tests') return { ok: false, said: 'The tests phase ends when the owner approves the freeze, not with seam advance.' };
  if (phase === 'build') return { ok: false, said: 'The build ends when the owner approves the flips, not with seam advance.' };
  if (phase === 'flip') return { ok: false, said: 'The flip phase ends when the owner approves the cutover, not with seam advance.' };
  return { ok: false, said: `seam advance does not move a project in the ${phase} phase.` };
}
