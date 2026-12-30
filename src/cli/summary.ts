import { cutoverEvidence } from './cutover-evidence.ts';
// What the owner is shown before approving, in plain words (stage 1: the phase, the counts and the fingerprinted files;
// stage 2 adds the full freeze page). It is written when the request is made and kept in `.seam/pending.json`, so what
// the owner reads in the window is exactly what was asked for. The code is not part of it: the window shows that apart.
import { NEXT_PLAN } from './pending.ts';
import { hash } from '../lib/text.ts';
import { PLAN_PATH, parsePlan } from '../formats/plan.ts';
import { reviewChanges } from '../pipeline/reopen.ts';
import type { Ctx } from '../types.ts';
import { readText } from './pipeio.ts';
import { showFreezePage } from './pipeplan.ts';
import { KIND_WORDS } from './moves.ts';
import type { Kind } from './moves.ts';
import { PHASE_WORDS } from './phases.ts';

/** How many fingerprinted files are named before "and N more". */
const SHOWN = 15;

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * An edit has nothing fixed to show when it is asked for: the owner makes the changes afterwards. The window lists the files that
 * differ when it opens (approve.ts), and says to approve before Claude runs anything else, since the guard puts back a protected
 * file it did not expect to change when Claude's next step ends.
 */
const EDIT_NOTE = [
  'Make your changes to the protected files first.',
  'When you open the window it lists the files that differ from what the guard has, and approving takes them exactly as they are then.',
  'If the guard has no record of the protected files yet (its data folder was lost), approving takes a fresh one of every protected file as it is then.',
  "Do it before Claude runs anything else: when Claude's next step ends, the guard puts back any protected file it did not expect to change.",
];

/** The page for a request of `kind`, given the fingerprints that go with it. */
export function summaryOf(ctx: Ctx, kind: Kind, fingerprints: Record<string, string>): string {
  const lines = [`Approval: ${kind}`, `If you approve, Seam will ${KIND_WORDS[kind]}.`, `The project is in the ${ctx.state.phase} phase: ${PHASE_WORDS[ctx.state.phase]}.`];
  if (ctx.plan !== null) {
    const files = ctx.plan.seams.reduce((n, seam) => n + seam.files.length, 0);
    lines.push(`The plan has ${plural(ctx.plan.seams.length, 'seam')} and ${plural(files, 'file')}.`);
  } else {
    lines.push('There is no plan yet.');
  }
  if (kind === 'features') {
    const inventory = readText(ctx.root, 'plan/inventory.md');
    if (inventory?.trim()) lines.push('Existing app inventory\n' + inventory.trim());
    const features = readText(ctx.root, 'plan/FEATURES.md');
    lines.push(features?.trim() ? 'Features for review\n' + features.trim() : 'No feature list has been supplied.');
  }
  if (kind === 'edit') return [...lines, ...EDIT_NOTE].join('\n');
  if (kind === 'cutover') lines.push(cutoverEvidence(ctx));
  if (kind === 'freeze' && ctx.plan !== null) lines.push(showFreezePage(ctx));
  if (kind === 'reopen') {
    // Compare precisely the two snapshots this approval binds, even with a stale caller context.
    const snapshot = (path: string) => {
      const text = readText(ctx.root, path);
      if (!text || hash(text) !== fingerprints[path]) throw new Error('Missing or changed ' + path);
      return parsePlan(JSON.parse(text.replace(/^\uFEFF/, '')), path);
    };
    const changes = reviewChanges(snapshot(PLAN_PATH), snapshot(NEXT_PLAN));
    lines.push('Review promises and exports below. Check other plan changes separately. Approval records the request only.');
    lines.push(changes.length ? changes.join('\n') : 'No changes detected in promise text, location or exported signatures.');
  }
  if (kind === 'park') lines.push(ctx.state.parked.length === 0 ? 'No files are parked.' : `Parked files: ${ctx.state.parked.join(', ')}.`);
  const named = Object.keys(fingerprints);
  if (named.length > 0) {
    lines.push(`Fingerprinted exactly as they are now (${plural(named.length, 'file')}). If any of them changes before you approve, this request goes stale and has to be asked for again:`);
    lines.push(...named.slice(0, SHOWN).map((path) => `  ${path}`));
    if (named.length > SHOWN) lines.push(`  and ${named.length - SHOWN} more`);
  }
  return lines.join('\n');
}
