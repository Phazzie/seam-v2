// Running the exam against the skeletons and the hollow copies. The runner is passed in, so the
// check does not know whether the tests really ran or a test double answered.
import type { Plan } from '../formats/plan.ts';
import { hollowText } from './hollow.ts';
import { buildable } from './planfiles.ts';
import { skeletonText } from './skeleton.ts';

/** What one run of a file's tests did. `output` is the runner's summary, never the test source. */
export interface ExamRun {
  path: string;
  failed: boolean;
  output: string;
}

/** Runs the tests with the given file texts in place of the real files. */
export type ExamRunner = (files: { path: string; text: string }[]) => Promise<ExamRun[]>;

/**
 * Why the exam is too soft. Every buildable file's tests must fail on the skeleton (and mention SKELETON)
 * and fail again on the hollow copy, unless every promise of that file is an empty-case exemption.
 */
export async function examProblems(plan: Plan, exemptions: readonly string[], run: ExamRunner): Promise<string[]> {
  const files = buildable(plan);
  const skeletonRuns = await run(files.map(({ seam, file }) => ({ path: file.path, text: skeletonText(seam.id, file) })));
  const hollowRuns = await run(files.map(({ seam, file }) => ({ path: file.path, text: hollowText(seam.id, file) })));
  const problems: string[] = [];
  for (const { file } of files) {
    const skeleton = skeletonRuns.find((item) => item.path === file.path);
    const hollow = hollowRuns.find((item) => item.path === file.path);
    if (skeleton === undefined || !skeleton.failed || !skeleton.output.includes('SKELETON')) {
      problems.push(`${file.path} must fail on its skeleton with the SKELETON error`);
    }
    const exempt = file.promises.every((promise) => exemptions.includes(promise.id));
    if (!exempt && (hollow === undefined || !hollow.failed)) problems.push(`${file.path} passes on an empty body, so its tests do not check the result`);
  }
  return problems;
}
