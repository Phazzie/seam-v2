// The hollow copy of a skeleton: the same file, but every body returns an empty value instead of throwing.
// A test that still passes is only checking that the file did not crash.
import type { FilePlan } from '../formats/plan.ts';
import { SKELETON_THROW, skeletonText } from './skeleton.ts';

/** The return a hollow body uses for a signature's return type. */
export function hollowReturn(signature: string): string {
  const type = /:\s*([^:{]+)$/.exec(signature)?.[1]?.trim() ?? '';
  if (type === 'number') return 'return 0;';
  if (type === 'string') return "return '';";
  if (type === 'boolean') return 'return false;';
  if (type === 'void' || type === 'undefined' || type === '') return 'return;';
  if (type.endsWith('[]') || type.startsWith('Array<') || type.startsWith('ReadonlyArray<')) return 'return [];';
  if (type.includes('JSX')) return 'return null;';
  return 'return {};';
}

/** `skeleton` with each throw replaced by the empty return of the matching signature, in order. */
export function hollowText(seam: string, file: FilePlan): string {
  let text = skeletonText(seam, file);
  for (const exp of file.exports) {
    text = text.replace(SKELETON_THROW, hollowReturn(exp.signature));
  }
  return text;
}
