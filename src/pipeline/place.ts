// Where a path from the plan is written on disk. Plan paths are relative to the app folder.
// The lock, the guard's record and the exam use the path from the repo root.
import { isAbsolute, relative, resolve } from 'node:path';

/** First path segments a skeleton must never land in, even when the app folder is the repo. */
const PROTECTED = new Set(['.git', 'node_modules', '.seam', '.claude']);

/**
 * The repo-relative path a plan path is written to. An app-relative path lands under `appRoot`.
 * A path that is already under that folder stays. Anything that leaves the app folder, or names
 * a protected place, is refused before a file is created.
 */
export function placePlanPath(repoRoot: string, appRoot: string, planPath: string): string {
  const cleaned = planPath.replace(/\\/g, '/');
  const parts = cleaned.split('/');
  if (cleaned === '' || cleaned.startsWith('/') || isAbsolute(planPath) || cleaned.includes('\0') || parts.includes('..') || parts.includes('.')) {
    throw new Error(`${planPath} is not a path inside the app.`);
  }
  const appRel = relative(repoRoot, resolve(repoRoot, appRoot)).replace(/\\/g, '/');
  if (appRel.startsWith('..') || isAbsolute(appRel)) throw new Error('the app folder is outside the project.');
  const prefix = appRel === '' || appRel === '.' ? '' : appRel;
  const key = prefix === '' || cleaned === prefix || cleaned.startsWith(`${prefix}/`) ? cleaned : `${prefix}/${cleaned}`;
  const back = relative(repoRoot, resolve(repoRoot, key)).replace(/\\/g, '/');
  if (back !== key || back.startsWith('..') || back === '') throw new Error(`${planPath} leaves the project, so it cannot be written.`);
  const top = back.split('/')[0] ?? '';
  if (PROTECTED.has(top)) throw new Error(`${planPath} is in a protected place, so it cannot be written.`);
  return back;
}
