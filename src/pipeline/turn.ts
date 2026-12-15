// What the build loop should do next, decided only from the plan, the state and the run notes.
// The loop never asks the model which file is next.
import type { Run } from '../formats/run.ts';
import type { SeamState } from '../formats/state.ts';
import type { Plan } from '../formats/plan.ts';
import { buildable, dependentCount, dependentsOf, importsPath, plannedFiles } from './planfiles.ts';

/** How many tries a file gets. A file three or more others import gets one extra, because parking it stops them too. */
export const triesFor = (plan: Plan, path: string): number => (dependentCount(plan, path) >= 3 ? 3 : 2);

/** The next thing the loop should start. */
export type Action =
  | { kind: 'builder'; file: string; tryNumber: number; of: number; note: string }
  | { kind: 'describer'; file: string }
  | { kind: 'checker'; file: string; account: string }
  | { kind: 'idle'; reason: string };

const parked = (state: SeamState, path: string): boolean => state.parked.includes(path);
const done = (state: SeamState, path: string): boolean => state.done.includes(path);

/** Planned files this one imports that are themselves buildable. */
function needs(plan: Plan, path: string): string[] {
  const item = plannedFiles(plan).find((planned) => planned.file.path === path);
  if (item === undefined) return [];
  const buildablePaths = new Set(buildable(plan).map((planned) => planned.file.path));
  return item.file.imports.flatMap((spec) => {
    const dep = [...buildablePaths].find((candidate) => importsPath(path, spec, candidate));
    return dep === undefined ? [] : [dep];
  });
}

/** Files that are waiting because something they import is parked, including through another file. */
export function waitingOn(plan: Plan, state: SeamState): { file: string; on: string }[] {
  const waiting: { file: string; on: string }[] = [];
  for (const { file } of buildable(plan)) {
    if (done(state, file.path) || parked(state, file.path)) continue;
    const blocked = needs(plan, file.path).find((dep) => parked(state, dep));
    if (blocked !== undefined) waiting.push({ file: file.path, on: blocked });
  }
  return waiting;
}

/** The next action. Tested files are described, then checked, before another builder starts. */
export function nextAction(plan: Plan, state: SeamState, run: Run): Action {
  for (const path of run.tested) {
    if (done(state, path) || parked(state, path)) continue;
    const account = run.accounts[path];
    if (account === undefined) return { kind: 'describer', file: path };
    return { kind: 'checker', file: path, account };
  }
  const waiting = new Set(waitingOn(plan, state).map((item) => item.file));
  for (const path of plan.buildOrder) {
    if (!buildable(plan).some((item) => item.file.path === path)) continue;
    if (done(state, path) || parked(state, path) || waiting.has(path) || run.tested.includes(path)) continue;
    const unmet = needs(plan, path).filter((dep) => !done(state, dep));
    if (unmet.length > 0) continue;
    const of = triesFor(plan, path);
    const used = state.strikes[path] ?? 0;
    const notes = run.notes[path] ?? [];
    return { kind: 'builder', file: path, tryNumber: used + 1, of, note: notes[notes.length - 1] ?? '' };
  }
  const left = waitingOn(plan, state);
  if (left.length > 0) return { kind: 'idle', reason: left.map((item) => `${item.file} is waiting on ${item.on}`).join('; ') };
  return { kind: 'idle', reason: 'nothing buildable is left' };
}

/** The files to park along with `path`: it, and everything that imports it, directly or further along. */
export function parkSet(plan: Plan, path: string): string[] {
  const parkedFiles = new Set<string>([path]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const file of [...parkedFiles]) {
      for (const dep of dependentsOf(plan, file)) {
        if (!parkedFiles.has(dep)) {
          parkedFiles.add(dep);
          grew = true;
        }
      }
    }
  }
  return [...parkedFiles];
}
