// Only the control in the disposable project carries the marker. A different unbuilt file cannot earn credit.
import { randomBytes } from 'node:crypto';
import { loadRun } from '../formats/run.ts';
import type { ExamRunner, ExamRun } from '../pipeline/exam.ts';
import { hollowText } from '../pipeline/hollow.ts';
import { findPlanned, type Planned } from '../pipeline/planfiles.ts';
import { skeletonText, SKELETON_THROW } from '../pipeline/skeleton.ts';
import type { Ctx } from '../types.ts';
import { runPromises, type MeasuredPromise, type VerificationProject } from './verify.ts';

function exercise(ctx: VerificationProject, item: Planned, text: string, measured?: readonly MeasuredPromise[]): ExamRun {
  const { path, promises } = item.file;
  // Vitest error matchers can drop the original stack and truncate messages past 37 characters.
  const marker = text.includes(SKELETON_THROW) ? 'SKELETON: not built yet ' + randomBytes(6).toString('hex') : null;
  const control = marker ? text.replaceAll(SKELETON_THROW, `throw new Error('${marker}');`) : text;
  const rows = runPromises(ctx, promises.map(p => p.id), { path, text: control });
  for (const row of rows) {
    if (measured && measured.find(m => m.id === row.id)?.caseSet !== row.caseSet) {
      throw new Error('Test cases changed during controls for ' + row.id + '. Use stable titles and register the same cases.');
    }
  }
  if (marker) {
    const missing = rows.filter(r => r.caseFailures.some(errors => !errors.some(message => message.includes(marker))));
    if (missing.length) throw new Error(path + ' was not exercised by ' + missing.map(r => r.id).join(', '));
    return { path, failed: true, output: 'SKELETON' };
  }
  const failed = rows.some(r => !r.passed && !r.message.includes('SKELETON: not built yet'));
  return { path, failed, output: failed ? 'Empty implementation detected.' : 'Empty implementation passed.' };
}

export function verifyControls(ctx: Ctx, item: Planned, measured: readonly MeasuredPromise[]): void {
  verifyMockControls(ctx, item, measured, loadRun(ctx.root).exemptions);
}

/** Portable checks always use the default empty exemption list. */
export function verifyMockControls(ctx: VerificationProject, item: Planned, measured: readonly MeasuredPromise[], exempt: readonly string[] = []): void {
  exercise(ctx, item, skeletonText(item.seam.id, item.file), measured);
  if (item.file.promises.every(p => exempt.includes(p.id))) return;
  if (!exercise(ctx, item, hollowText(item.seam.id, item.file), measured).failed) {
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
