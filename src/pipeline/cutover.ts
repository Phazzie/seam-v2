// The cutover checklist, and the lock rewrite that goes with lifting seam-app/ to the repo root.
import type { Lock } from '../formats/lock.ts';

/** One line of CUTOVER.md: `- [ ] pricing` or `- [x] pricing`. */
const ITEM = /^- \[([ xX])\]\s+(\S.*)$/;

/** The ids that are still unticked. A file with no checklist lines is not done. */
export function unticked(markdown: string): string[] {
  const items = markdown.split(/\r?\n/).map((line) => ITEM.exec(line.trim())).filter((match) => match !== null);
  if (items.length === 0) return ['CUTOVER.md has no checklist'];
  return items.filter((match) => match[1] === ' ').map((match) => match[2].trim());
}

/** Tick every item whose id is in `done`. Other lines are left as they are. */
export function tick(markdown: string, done: ReadonlySet<string>): string {
  return markdown.split('\n').map((line) => {
    const match = ITEM.exec(line.trim());
    if (match === null || !done.has(match[2].trim())) return line;
    return line.replace(/\[ \]/, '[x]');
  }).join('\n');
}

/** A checklist with one line per seam, none of them ticked. */
export function checklist(ids: readonly string[]): string {
  return ['# Cutover', '', 'Every line has to be ticked before the old app is switched out.', '', ...ids.map((id) => `- [ ] ${id}`), ''].join('\n');
}

/**
 * The lock as it should read after `appRoot` is lifted to the repo root. Keys that start with
 * that folder lose the prefix; other keys stay. The fingerprints themselves are not recomputed.
 */
export function liftedLock(lock: Lock, appRoot: string): Lock {
  const prefix = `${appRoot.replace(/\\/g, '/').replace(/\/$/, '')}/`;
  const files: Lock['files'] = {};
  for (const [key, value] of Object.entries(lock.files)) {
    files[key.startsWith(prefix) ? key.slice(prefix.length) : key] = value;
  }
  return { version: 1, files };
}

/** Extra owner tasks are welcome. They cannot replace a planned seam or count it twice. */
export function missingSeams(markdown: string, ids: readonly string[]): string[] {
  const found = markdown.split(/\r?\n/).map(line => ITEM.exec(line.trim())?.[2].trim());
  return ids.filter(id => found.filter(value => value === id).length !== 1);
}
