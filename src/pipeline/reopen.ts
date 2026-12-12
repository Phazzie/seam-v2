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
