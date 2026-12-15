// The check a pull request runs: the lock still matches, the rules hold, and no test is skipped.
// It reads nothing itself. The caller hands it the texts.
import type { Lock } from '../formats/lock.ts';
import type { Plan } from '../formats/plan.ts';
import { checkAgainstLock } from '../lib/lockcheck.ts';
import { codeRuleProblems } from '../lib/rules.ts';
import { plannedFiles } from './planfiles.ts';
import { testProblems } from './testscan.ts';

/** The texts the check needs. A missing file is `null`. `keys` maps a plan path to its lock key. */
export interface CiInput {
  plan: Plan;
  lock: Lock;
  files: ReadonlyMap<string, string | null>;
  /** Lock key for a plan path. Absent means the plan path is the key. */
  keys?: ReadonlyMap<string, string>;
  tests: readonly { path: string; text: string }[];
}

/** What would fail the pull request, in plain sentences. */
export function ciProblems(input: CiInput): string[] {
  const problems: string[] = [];
  for (const { file } of plannedFiles(input.plan)) {
    if (file.kind === 'config') continue;
    const text = input.files.get(file.path);
    if (text === undefined || text === null) {
      problems.push(`${file.path} is in the plan but missing`);
      continue;
    }
    const key = input.keys?.get(file.path) ?? file.path;
    problems.push(...checkAgainstLock(key, text, input.lock, input.plan).map((problem) => `${file.path} ${problem}`));
    problems.push(...codeRuleProblems(file.path, text).map((problem) => `${file.path} ${problem}`));
  }
  for (const test of input.tests) problems.push(...testProblems(test.path, test.text));
  return problems;
}
