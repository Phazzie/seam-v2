// A step the checker would send back: too short to test, or so general that any code would "pass" it.
import type { Plan } from '../formats/plan.ts';
import { plannedFiles } from './planfiles.ts';

/** Words that name no particular thing. A short step that uses one of them is not checkable. */
const GENERAL = /\b(handle|process|manage|deal with|stuff|whatever|something|things|data|etc)\b/i;

/** Why `step` is too vague to build from, or null when it names a checkable action. */
export function vagueStep(step: string): string | null {
  const words = step.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length < 4) return 'shorter than 4 words';
  if (GENERAL.test(step) && words.length < 8) return 'too general to check';
  return null;
}

/** Every vague step in the plan, as `path: step (why)`. */
export function vagueSteps(plan: Plan): string[] {
  const found: string[] = [];
  for (const { file } of plannedFiles(plan)) {
    file.steps.forEach((step, index) => {
      const why = vagueStep(step);
      if (why !== null) found.push(`${file.path} step ${index + 1} (${why}): ${step}`);
    });
    if (file.estLines > 200) found.push(`${file.path} is estimated at ${file.estLines} lines; the limit is 200, so split it`);
  }
  return found;
}
