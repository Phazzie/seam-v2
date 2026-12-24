import { isScriptPath } from '../lib/lockfiles.ts';
import { contractProblems } from '../lib/rules.ts';
import { placePlanPath } from '../pipeline/place.ts';
import { listFiles, readText } from './pipeio.ts';

/** Shared contracts may live beside the plan or inside the replacement app. Check both before building. */
export function contractIssues(root: string, appRoot: string): string[] {
  const roots = new Set(['contracts', placePlanPath(root, appRoot, 'contracts')]);
  const issues: string[] = [];
  for (const dir of roots) {
    for (const path of listFiles(root, dir)) {
      if (!/\.ts$/i.test(path)) {
        if (isScriptPath(path)) issues.push(path + ': contract scripts must be .ts files');
        continue;
      }
      for (const issue of contractProblems(readText(root, path) ?? '')) issues.push(path + ': ' + issue);
    }
  }
  return issues;
}
