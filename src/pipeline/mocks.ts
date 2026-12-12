// A mock file that re-exports a saved fixture. Builders still fill mock files that are in the
// build order; this is only the starting point the probe leaves behind.
import { formatHeader } from '../formats/header.ts';
import type { FilePlan } from '../formats/plan.ts';

/** A mock whose body returns the saved fixture. `importPath` is the module specifier, without an extension. */
export function mockText(seam: string, file: FilePlan, name: string, importPath: string): string {
  const exp = file.exports[0];
  if (exp === undefined) throw new Error(`${file.path} has no export, so no mock can be written for it.`);
  return [
    formatHeader(seam, file),
    '',
    `import { ${name} } from '${importPath}';`,
    '',
    `export function ${exp.signature} {`,
    ...file.steps.map((step, index) => `  // Step ${index + 1}: ${step}`),
    `  return ${name};`,
    '}',
    '',
  ].join('\n');
}
