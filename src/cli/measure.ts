import { gradeFile, type Grade } from '../pipeline/grade.ts';
import { buildable } from '../pipeline/planfiles.ts';
import type { Ctx } from '../types.ts';
import { verifyControls } from './pipeexam.ts';
import { readText } from './pipeio.ts';
import { destination } from './pipeplan.ts';
import { frozenInputs } from './proof.ts';
import { runPromises } from './verify.ts';

/** Shared by initial grading and post-design verification. Recheck inputs under lock before using the result. */
export function measureFile(ctx: Ctx, offered: string): { before: Record<string, string>; grade: Grade; ids: string[]; caseSets: Record<string, string> } {
  if (!ctx.plan || !ctx.lock) throw new Error('There is no frozen plan.');
  const planned = buildable(ctx.plan).find(item => item.file.path === offered);
  if (!planned) throw new Error('Only planned implementation files can be graded.');
  const before = frozenInputs(ctx);
  const key = destination(ctx, offered);
  const text = readText(ctx.root, key);
  if (text === null) throw new Error(offered + ' is missing.');
  const ids = planned.file.promises.map(p => p.id);
  const measured = runPromises(ctx, ids);
  const grade = gradeFile(offered, text, ctx.lock, ctx.plan, measured, key);
  if (grade.ok) verifyControls(ctx, planned, measured);
  const caseSets = Object.fromEntries(measured.map(row => [row.id, row.caseSet]));
  return { before, ids, grade, caseSets };
}
