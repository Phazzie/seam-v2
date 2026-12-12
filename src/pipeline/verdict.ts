// The checker's reply, reduced to a verdict the script can record. A passing verdict has to cite
// every step. The command that records it hashes the file it read, so the log names that version.
import type { FilePlan } from '../formats/plan.ts';

/** A checker's decision for one file. */
export type Verdict =
  | { pass: true; cites: { step: number; line: number }[] }
  | { pass: false; promiseId: string | null; reason: string };

/** Read `PASS 1:12 2:18 3:24` or `FAIL P-pricing-1 the sum is wrong`. */
export function parseVerdict(text: string): Verdict {
  const line = text.trim().split('\n').find((item) => /^(?:PASS|FAIL)\b/.test(item.trim())) ?? text.trim();
  const pass = /^PASS\b(.*)$/.exec(line);
  if (pass) {
    const cites = [...pass[1].matchAll(/(\d+):(\d+)/g)].map((match) => ({ step: Number(match[1]), line: Number(match[2]) }));
    return { pass: true, cites };
  }
  const fail = /^FAIL\b\s*(P-[a-z0-9-]+-\d+)?\s*(.*)$/.exec(line);
  if (fail) return { pass: false, promiseId: fail[1] ?? null, reason: fail[2] || 'the checker said no' };
  return { pass: false, promiseId: null, reason: 'the checker did not answer PASS or FAIL' };
}

/** Why a passing verdict does not count, or null when every step is cited with a real line. */
export function verdictProblems(file: FilePlan, verdict: Verdict): string | null {
  if (!verdict.pass) return verdict.reason;
  for (let step = 1; step <= file.steps.length; step += 1) {
    const cite = verdict.cites.find((item) => item.step === step);
    if (cite === undefined) return `the checker did not cite step ${step}`;
    if (cite.line < 1) return `step ${step} is cited at line ${cite.line}`;
  }
  return null;
}
