// Grading one file after a builder: the lock, the code rules, and the promise results.
// The feedback names the promise and the assertion message, and drops lines that look like test source.
import type { Plan } from '../formats/plan.ts';
import type { Lock } from '../formats/lock.ts';
import { checkAgainstLock } from '../lib/lockcheck.ts';
import { codeRuleProblems } from '../lib/rules.ts';
import { SKELETON_THROW } from './skeleton.ts';
import { findPlanned } from './planfiles.ts';

/** One promise's result, as the test run reported it. */
export interface PromiseResult {
  id: string;
  passed: boolean;
  message: string;
}

/** Why a file is not done, split into rule problems and the words the next builder is shown. */
export interface Grade {
  ok: boolean;
  problems: string[];
  feedback: string;
}

const TEST_SOURCE = /^\s*(?:it|test|expect|describe)\(/;

/** Drop lines that are test source, and keep the message short enough to show a builder. */
export function scrub(message: string): string {
  return message.split('\n').map((line) => line.trim()).filter((line) => line.length > 0 && !TEST_SOURCE.test(line)).join(' ').slice(0, 400);
}

/** Read `PASS P-pricing-1` and `FAIL P-pricing-2 expected 5` lines. Anything else is ignored. */
export function resultsFromText(text: string): PromiseResult[] {
  const results: PromiseResult[] = [];
  for (const line of text.split('\n')) {
    const pass = /^PASS\s+(P-[a-z0-9-]+-\d+)\s*$/.exec(line.trim());
    const fail = /^FAIL\s+(P-[a-z0-9-]+-\d+)\s*(.*)$/.exec(line.trim());
    if (pass) results.push({ id: pass[1], passed: true, message: '' });
    else if (fail) results.push({ id: fail[1], passed: false, message: fail[2] });
  }
  return results;
}

/** Grade `text` of `path` against the lock, the code rules and the promise results. `lockKey` is the path the lock uses when it differs from the plan path. */
export function gradeFile(path: string, text: string, lock: Lock, plan: Plan, results: readonly PromiseResult[], lockKey = path): Grade {
  const problems = [
    ...checkAgainstLock(lockKey, text, lock, plan).map((problem) => `${path} ${problem}`),
    ...codeRuleProblems(path, text).map((problem) => `${path} ${problem}`),
  ];
  if (text.includes(SKELETON_THROW)) problems.push(path + ' still contains an unimplemented skeleton.');
  const expected = findPlanned(plan, path)?.file.promises ?? [];
  const failed: PromiseResult[] = [];
  for (const promise of expected) {
    const result = results.find((item) => item.id === promise.id);
    if (result === undefined) problems.push(`${promise.id} has no result`);
    else if (!result.passed) {
      failed.push(result);
      problems.push(`${promise.id} failed: ${scrub(result.message) || 'the test failed'}`);
    }
  }
  if (expected.length === 0 && results.length === 0) problems.push(`${path} has no promise results, so it cannot pass`);
  const feedback = failed.map((result) => `${result.id}: ${scrub(result.message) || 'the test failed'}`).join('\n');
  return { ok: problems.length === 0, problems, feedback };
}
