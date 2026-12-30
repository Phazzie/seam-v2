// What a reopen would weaken: a promise removed, or a promise whose exact quoted text disappeared.
import type { Plan } from '../formats/plan.ts';
import { plannedFiles } from './planfiles.ts';

/** The quoted phrases a promise says a screen must show. Losing one is a weaker promise. */
function quotes(text: string): string[] {
  return [...text.matchAll(/'([^']+)'|"([^"]+)"/g)].map((match) => match[1] ?? match[2] ?? '');
}

/** Promises the new plan drops or softens, in plain sentences. Empty when nothing got weaker. */
export function weakened(before: Plan, after: Plan): string[] {
  const next = new Map(plannedFiles(after).flatMap((item) => item.file.promises.map((promise) => [promise.id, promise.text])));
  const found: string[] = [];
  for (const { file } of plannedFiles(before)) {
    for (const promise of file.promises) {
      const text = next.get(promise.id);
      if (text === undefined) {
        found.push(`${promise.id} would be removed (${promise.text})`);
        continue;
      }
      const lost = quotes(promise.text).filter((quote) => !text.includes(quote));
      if (lost.length > 0) found.push(`${promise.id} would drop the exact text ${lost.map((quote) => `'${quote}'`).join(', ')}`);
    }
  }
  return found;
}

/** Compare by identity so reordering lists cannot disguise a moved or edited promise. */
function indexPlan(plan: Plan) {
  const promises = new Map<string, { text: string; location: string }>();
  const files = new Map<string, string[]>();
  for (const { seam, file } of plannedFiles(plan)) {
    const location = JSON.stringify([seam.id, file.path]);
    if (files.has(location)) throw new Error('Duplicate planned file ' + location);
    files.set(location, file.exports.map(e => JSON.stringify([e.name, e.signature])).sort());
    for (const { id, text } of file.promises) {
      if (promises.has(id)) throw new Error('Duplicate promise ID ' + id);
      promises.set(id, { text, location });
    }
  }
  return { promises, files };
}

export function reviewChanges(before: Plan, after: Plan): string[] {
  const old = indexPlan(before);
  const next = indexPlan(after);
  const lines = weakened(before, after);
  if (before.behaviorReview && !after.behaviorReview) lines.push('Removed strict behavior review.');
  else if (JSON.stringify(before.behaviorReview) !== JSON.stringify(after.behaviorReview)) {
    for (const key of ['items', 'exclusions', 'tables'] as const) {
      const previous = new Set((before.behaviorReview?.[key] ?? []).map(row => JSON.stringify(row)));
      const proposed = new Set((after.behaviorReview?.[key] ?? []).map(row => JSON.stringify(row)));
      for (const row of previous) if (!proposed.has(row)) lines.push('Removed from behavior ' + key + ': ' + row);
      for (const row of proposed) if (!previous.has(row)) lines.push('Added to behavior ' + key + ': ' + row);
    }
  }
  for (const [id, current] of next.promises) {
    const previous = old.promises.get(id);
    if (!previous) lines.push(`Added ${id} at ${current.location}: ${JSON.stringify(current.text)}`);
    else {
      if (previous.location !== current.location) lines.push(`Moved ${id}: ${previous.location} → ${current.location}`);
      if (previous.text !== current.text) {
        lines.push(`Changed ${id} at ${current.location}\n  Before: ${JSON.stringify(previous.text)}\n  After: ${JSON.stringify(current.text)}`);
      }
    }
  }
  for (const path of new Set([...old.files.keys(), ...next.files.keys()])) {
    const a = old.files.get(path)?.join(', ') ?? '(absent)';
    const b = next.files.get(path)?.join(', ') ?? '(absent)';
    if (a !== b) lines.push(`Exports at ${path}\n  Before: ${a}\n  After: ${b}`);
  }
  return lines;
}
