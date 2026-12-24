// What the skeleton script writes: the approved header, each signature, the step markers, and a throw.
// The throw says SKELETON so a test that passes on an empty file is obvious.
import { posix } from 'node:path';
import { FilePlanSchema } from '../formats/plan.ts';
import { formatHeader } from '../formats/header.ts';
import type { FilePlan } from '../formats/plan.ts';
import type { Plan } from '../formats/plan.ts';
import { buildable } from './planfiles.ts';

/** The line every skeleton body ends with, until a builder replaces it. */
export const SKELETON_THROW = "throw new Error('SKELETON: not built yet');";

/** One planned file as an empty skeleton. Signatures are written as functions, which is what the plan's exports are. */
export function skeletonText(seam: string, file: FilePlan): string {
  // Render the approved contracts before freezing. Adding a type binding later
  // would change the meaning of a frozen signature and is rightly refused.
  const bindings = file.typeImports?.length ? FilePlanSchema.parse(file).typeImports! : [];
  const imports = bindings.map(({ from, names }) => {
    const spec = posix.relative(posix.dirname(file.path), from.slice(0, -3));
    return `import type { ${names.join(', ')} } from '${spec.startsWith('.') ? spec : './' + spec}';`;
  });
  const bodies = file.exports.map((exp) => [
    `export function ${exp.signature} {`,
    ...file.steps.map((step, index) => `  // Step ${index + 1}: ${step}`),
    `  ${SKELETON_THROW}`,
    '}',
  ].join('\n'));
  const prefix = imports.length ? imports.join('\n') + '\n\n' : '';
  return `${formatHeader(seam, file)}\n\n${prefix}${bodies.join('\n\n')}\n`;
}

/** Every file a builder will fill, as the text the skeleton script writes. */
export function skeletonsOf(plan: Plan): { path: string; text: string }[] {
  return buildable(plan).map(({ seam, file }) => ({ path: file.path, text: skeletonText(seam.id, file) }));
}
