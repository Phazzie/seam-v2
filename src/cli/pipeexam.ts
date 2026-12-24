// A failure counts only for the promises of the file being replaced. Inspect the
// throwing source as well as the error message so an unrelated stub cannot satisfy it.
import { loadRun } from '../formats/run.ts';
import type { ExamRunner, ExamRun } from '../pipeline/exam.ts';
import { hollowText } from '../pipeline/hollow.ts';
import { findPlanned, type Planned } from '../pipeline/planfiles.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { skeletonText, SKELETON_THROW } from '../pipeline/skeleton.ts';
import type { Ctx } from '../types.ts';
import { runPromises, type VerificationProject } from './verify.ts';

function exercise(ctx: VerificationProject, item: Planned, text: string): ExamRun {
  const { path, promises } = item.file;
  const rows = runPromises(ctx, promises.map(p => p.id), { path, text });
  if (text.includes(SKELETON_THROW)) {
    const key = placePlanPath(ctx.root, ctx.appRoot, path);
    const missing = rows.filter(r => r.passed || !r.message.includes('SKELETON: not built yet') ||
      !r.message.replace(/\\/g, '/').includes('/' + key + ':'));
    if (missing.length) throw new Error(path + ' was not exercised by ' + missing.map(r => r.id).join(', '));
    return { path, failed: true, output: 'SKELETON' };
  }
  const failed = rows.some(r => !r.passed && !r.message.includes('SKELETON: not built yet'));
  return { path, failed, output: failed ? 'Empty implementation detected.' : 'Empty implementation passed.' };
}

export function verifyControls(ctx: Ctx, item: Planned): void {
  verifyMockControls(ctx, item, loadRun(ctx.root).exemptions);
}

/** Portable checks always use the default empty exemption list. */
export function verifyMockControls(ctx: VerificationProject, item: Planned, exempt: readonly string[] = []): void {
  exercise(ctx, item, skeletonText(item.seam.id, item.file));
  if (item.file.promises.every(p => exempt.includes(p.id))) return;
  if (!exercise(ctx, item, hollowText(item.seam.id, item.file)).failed) {
    throw new Error(item.file.path + ' passes with an empty body. Strengthen the tests.');
  }
}

export function vitestRunner(ctx: Ctx): ExamRunner {
  return async files => files.map(file => {
    const item = ctx.plan && findPlanned(ctx.plan, file.path);
    if (!item) throw new Error('No plan for ' + file.path);
    return exercise(ctx, item, file.text);
  });
}
