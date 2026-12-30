// Export only reviewed documents. No paths from a proposed blueprint are used as write targets.
import { lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Ctx } from '../types.ts';
import { hash } from '../lib/text.ts';
import { guidedRoot } from './guided-files.ts';
import { NEXT_PLAN } from './pending.ts';
import { readText } from './pipeio.ts';
import { revisionReport } from './revision.ts';

export function restart(ctx: Ctx, cwd: string, expected: string) {
  const root = guidedRoot(cwd);
  if (readdirSync(root).length) throw new Error('Restart requires a separate empty folder.');
  const report = revisionReport(ctx);
  if (report.to !== expected) throw new Error('Review the current candidate digest with report --revision.');
  const approval = ctx.state.approvals.findLast(a=>a.kind==='reopen')!;
  const docs = new Map<string,string>([['plan/DRIFT-LOG.md',report.driftLog+'\n']]);
  if (!lstatSync(join(ctx.root,'plan')).isDirectory()) throw new Error('Use an ordinary plan directory.');
  for (const path of ['plan/FEATURES.md','plan/trace.json','plan/inventory.md',NEXT_PLAN]) {
    const fingerprint = approval.fingerprints[path];
    if (!fingerprint) continue;
    if (!lstatSync(join(ctx.root,path)).isFile()) throw new Error('Use ordinary plan documents.');
    const raw = readText(ctx.root,path);
    if (raw === null || hash(raw) !== fingerprint) throw new Error('Changed document '+path);
    docs.set(path === NEXT_PLAN ? 'plan/plan.json' : path,raw);
  }
  // Create the plan last. A failed write cannot overwrite an earlier restart.
  mkdirSync(join(root,'plan'),{mode:0o700});
  for (const [path,text] of docs) writeFileSync(join(root,path),text,{flag:'wx',mode:0o600});
  return { candidate:expected, created:[...docs.keys()], transferredProofs:[], initialized:false,
    next:'Recheck scope against the reference. Start a fresh workflow with new tests, review and approvals.' };
}
