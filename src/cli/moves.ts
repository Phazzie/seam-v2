// What each kind of approval means, and how it moves the project. Features and freeze move the early
// phases. Flips and cutover move the later ones. Park and edit clear a halt. Reopen stays put.
import { ApprovalRecordSchema } from '../formats/state.ts';
import type { ApprovalRecord } from '../formats/state.ts';
import type { Phase } from '../types.ts';

export type Kind = ApprovalRecord['kind'];
export const KINDS: readonly Kind[] = ApprovalRecordSchema.shape.kind.options;

export const isKind = (word: string): word is Kind => (KINDS as readonly string[]).includes(word);

/** What the owner is agreeing to, as a phrase that follows "Seam will" or "your approval to". */
export const KIND_WORDS: Record<Kind, string> = {
  features: 'accept the list of what the app will do and move on to planning it',
  freeze: 'lock the plan, the tests and the planned files, and let the builders start',
  flips: 'switch the pretend services over to the real ones',
  cutover: 'cut over from the old app to the new one',
  reopen: 'reopen a part of the plan for changes',
  park: 'park the files that are stuck and let the run carry on',
  edit: 'accept your own changes and let the run carry on',
};

export type Move = { ok: true; next: Phase } | { ok: false; why: string };

const stay = (phase: Phase): Move => ({ ok: true, next: phase });

/** Where an approval of `kind` takes a project that is in `phase`, or why it cannot be approved there. */
export function moveFor(kind: Kind, phase: Phase): Move {
  if (kind === 'reopen' && !['tests', 'build', 'flip'].includes(phase)) {
    return { ok: false, why: 'Reopen is available during tests, build and flip only. Current phase is ' + phase + '.' };
  }
  if (kind === 'features') {
    if (phase === 'setup' || phase === 'survey') return { ok: true, next: 'plan1' };
    return { ok: false, why: `the features can only be approved in the setup or survey phase (this project is in the ${phase} phase)` };
  }
  if (kind === 'freeze') {
    if (phase === 'tests') return { ok: true, next: 'build' };
    return { ok: false, why: `a freeze can only be approved in the tests phase (this project is in the ${phase} phase)` };
  }
  if (kind === 'flips') {
    if (phase === 'build') return { ok: true, next: 'flip' };
    return { ok: false, why: `the flips can only be approved in the build phase (this project is in the ${phase} phase)` };
  }
  if (kind === 'cutover') {
    if (phase === 'flip') return { ok: true, next: 'cutover' };
    return { ok: false, why: `the cutover can only be approved in the flip phase (this project is in the ${phase} phase)` };
  }
  return stay(phase);
}
