// The copy a describer reads. Comments are removed so the account is of the code, not of notes
// the builder left for itself.
import ts from 'typescript';
import { parseSource } from '../lib/codeprint.ts';

/** `text` with every comment removed. The describer reads this, never the file the builder wrote. */
export function withoutComments(path: string, text: string): string {
  const printed = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed }).printFile(parseSource(path, text));
  return printed.endsWith('\n') ? printed : `${printed}\n`;
}

/** Where the stripped copy of a plan path is kept. The describer may read only under `.seam/review`. */
export function reviewPath(planPath: string): string {
  const cleaned = planPath.replace(/\\/g, '/');
  if (cleaned === '' || cleaned.startsWith('/') || cleaned.split('/').includes('..')) {
    throw new Error(`${planPath} is not a path that can be reviewed.`);
  }
  return `.seam/review/${cleaned}`;
}
