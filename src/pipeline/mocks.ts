import { posix } from 'node:path';
import type { FilePlan } from '../formats/plan.ts';
import type { mockBindings } from './mock-bindings.ts';
import { skeletonText, SKELETON_THROW } from './skeleton.ts';

/** Keep the generated header, type imports, step markers and all function signatures. */
export function mockText(seam: string, file: FilePlan, key: string, bindings: ReturnType<typeof mockBindings>, omit?: number): string {
  const imports = new Set<string>();
  let index = 0;
  const skeleton = skeletonText(seam, file);
  const text = skeleton.split('\n').map(line => {
    if (line !== '  ' + SKELETON_THROW) return line;
    const i = index++;
    const { name, path } = bindings[i].capture;
    const spec = posix.relative(posix.dirname(key), path.slice(0, -3));
    imports.add(`import { ${name} } from '${spec.startsWith('.') ? spec : './' + spec}';`);
    return i === omit ? '  return undefined;' : '  return ' + name + ';';
  }).join('\n');
  if (!index || index !== bindings.length) throw new Error('Unexpected mock skeleton for ' + key);
  return text.replace('*/\n\n', '*/\n\n' + [...imports].join('\n') + '\n');
}
