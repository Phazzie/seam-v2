// Puts the live-trial practice app into a phase the way the tests' makeApp helper does, through the guard's own
// store, so the guard's copy of the state and its record of the protected files agree with what is on disk.
// The seam command cannot move a project to the skeleton or tests phase yet (the planning stage is stage 2), so the
// trial needs this. It is a test helper, not a way around anything: the AI never runs it.
//
//   node live-checks/practice-phase.mjs <project folder> <phase> [--skeletons]
//
// --skeletons writes every planned code file as the skeleton script would (the test helper's `skeleton`).
// Needs Node 24 (it loads the TypeScript sources directly) and the project made by `seam init`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { loadPlan } from '../src/formats/plan.ts';
import { PHASES } from '../src/types.ts';
import { buildCtx } from '../src/guard/context.ts';
import { snapshotProtected } from '../src/guard/tamper.ts';
import { updateState } from '../src/lib/store.ts';
import { skeleton } from '../test/helpers/code.ts';

const [rootArg, phase, ...flags] = process.argv.slice(2);
if (rootArg === undefined || phase === undefined || !PHASES.includes(phase)) {
  console.error(`usage: node live-checks/practice-phase.mjs <project folder> <${PHASES.join('|')}> [--skeletons]`);
  process.exit(2);
}
const root = resolve(rootArg);
const { dataDir } = JSON.parse(readFileSync(join(root, '.seam', 'env.json'), 'utf8'));
const pluginRoot = resolve(import.meta.dirname, '..');

if (flags.includes('--skeletons')) {
  const plan = loadPlan(root);
  if (plan === null) throw new Error('The project has no plan/plan.json.');
  for (const seam of plan.seams) {
    for (const file of seam.files) {
      if (file.kind === 'config') continue;
      const at = join(root, file.path);
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(at, skeleton(seam.id, file));
    }
  }
}

updateState(root, dataDir, (s) => ({ ...s, phase }));
snapshotProtected(buildCtx(root, dataDir, pluginRoot, new Date())); // the files just written are the starting point, not a change
console.log(`${root} is now in the ${phase} phase${flags.includes('--skeletons') ? ', with its skeleton files written' : ''}.`);
