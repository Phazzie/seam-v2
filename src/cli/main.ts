import { restart } from './restart.ts';
import { surveyedSources } from './inventory.ts';
import { discoverTables, tableTests } from './source-tables.ts';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { revisionReport } from './revision.ts';
import { guided } from './guided.ts';
import { draftReport, previewInputs } from './draft.ts';
// The `seam` command's subcommands: init, request, report, install-shortcut, and the owner's window, approve, edit and repair.
// The main AI may run report, status, request, init, install-shortcut and help (the guard's list); the rest are the owner's, each
// refusing to run without a real keyboard, and the window and approve only from the shortcut's window (R77: the window is
// the owner's one place, and what the Seam Approve shortcut runs).
import { win32 } from 'node:path';
import { readCliEnv } from '../config/cli.ts';
import { approve } from './approve.ts';
import { editFile } from './edit.ts';
import { dataDirForInit, loadCtx, whereAmI } from './home.ts';
import { initProject } from './init.ts';
import { renderReport } from './report.ts';
import { repair } from './repair.ts';
import { isPipeCommand } from '../pipeline/commands.ts';
import { runPipe } from './pipe.ts';
import { requestApproval } from './request.ts';
import { installShortcut } from './shortcut.ts';
import { scriptPathFor } from './shortcutnames.ts';
import { terminal } from './terminal.ts';
import { windowCommand } from './window.ts';

const HELP = [
  'seam <command>',
  '  survey              list entry points in a reference checkout before initialization (read-only)',
  '  tables              list literal reference tables without executing source',
  '  table-tests         emit selected replacement tests for private review',
  '  preview             check a draft blueprint and print skeletons as JSON (read-only)',
  '  guided              scaffold <draftId>, baseline <draftId>, status <baselineId>, verify <baselineId> (separate offline workspace)',
  '  guided history      <baselineId> <baselineCommit> compare two committed snapshots',
  '  restart             <originalProject> <candidateDigest> copy reviewed plan to this empty directory',
  '  report              project status or --revision for an approved restart report',
  '  request <kind>      ask the owner to approve a step: features, freeze, flips, cutover, reopen, park or edit',
  '  init                start a seam project in this folder (--app-root <dir>, --legacy <dir>)',
  '  install-shortcut    put a "Seam Approve - <folder name>" shortcut for this project on the desktop',
  '  check-plan          check the plan, then skeleton, advance, check-tests, freeze-page',
  '  next                the build loop: next, claim, grade, note, verdict, resume',
  '  probe               record both planned responses (--auth or --mutating only at an owner terminal)',
  '  flip-check --real   run live service tests for this revision before flips and again before cutover',
  '  other commands      mocks, design-check, recheck, cutover, ci, add, commit, pr',
  'For the owner only (they refuse to run without a real keyboard, and window and approve only from the Seam Approve shortcut):',
  '  window              what the Seam Approve shortcut runs: approve a request, or a menu (report, accept your own edits, repair)',
  '  approve             approve what was asked for',
  '  edit <file>         accept your own change to one protected file (from your own terminal)',
  '  repair              put back a plan, lock or state file that cannot be read (from your own terminal)',
].join('\n');

/** The value after `flag`, or undefined. */
function flagValue(args: string[], flag: string): string | undefined {
  const at = args.indexOf(flag);
  return at < 0 ? undefined : args[at + 1];
}

/** Run one command. Returns the exit code. Errors the commands throw are plain sentences, and the caller prints them. */
export async function main(args: string[], env: NodeJS.ProcessEnv, cwd: string, ownPluginRoot: string): Promise<number> {
  const [sub = 'help', ...rest] = args;
  const cli = readCliEnv(env);
  const pluginRoot = cli.pluginRoot ?? ownPluginRoot;
  const out = (text: string): void => void process.stdout.write(`${text}\n`);
  const where = () => whereAmI(cwd, cli, pluginRoot);
  const owner = terminal(() => {
    const w = where();
    return scriptPathFor(w.dataDir, w.root);
  });
  try {
    switch (sub.toLowerCase()) {
      case 'help':
      case '--help':
        out(HELP);
        return 0;
      case 'tables': {
        if (rest.length) throw new Error('Use tables without arguments.');
        const ctx = existsSync(resolve(cwd,'.seam')) ? loadCtx(where()) : null;
        const base = ctx?.legacyRoot ? resolve(ctx.root,ctx.legacyRoot) : cwd;
        out(JSON.stringify(discoverTables(base,surveyedSources(base,ctx?.legacyRoot ? ctx.appRoot : null)),null,2));
        return 0;
      }
      case 'table-tests': {
        if (rest.length) throw new Error('Use table-tests without arguments.');
        if (existsSync(resolve(cwd,'.seam'))) out(tableTests(loadCtx(where())).trimEnd());
        else {
          const {plan} = previewInputs(cwd);
          out(tableTests({root:cwd,appRoot:resolve(cwd,plan.appRoot),plan}).trimEnd());
        }
        return 0;
      }
      case 'survey':
      case 'preview':
        if (rest.length) throw new Error('Run this command from the source or draft folder without extra arguments.');
        out(JSON.stringify(draftReport(cwd, sub.toLowerCase()), null, 2));
        return 0;
      case 'restart': {
        if (rest.length !== 2) throw new Error('Use restart <originalProject> <candidateDigest> in a separate empty folder.');
        const source = whereAmI(resolve(cwd,rest[0]),cli,pluginRoot);
        out(JSON.stringify(restart(loadCtx(source),cwd,rest[1]),null,2));
        return 0;
      }
      case 'guided':
        out(JSON.stringify(guided(cwd, rest), null, 2));
        return 0;
      case 'init':
        out(initProject({ cwd, dataDir: dataDirForInit(cli, pluginRoot), pluginRoot, appRoot: flagValue(rest, '--app-root'), legacy: flagValue(rest, '--legacy'), desktopDir: cli.desktopDir }));
        return 0;
      case 'report':
      case 'status':
        if (rest.length === 1 && rest[0] === '--revision') out(JSON.stringify(revisionReport(loadCtx(where())), null, 2));
        else out(renderReport(loadCtx(where()), new Date()));
        return 0;
      case 'request':
        out(requestApproval(loadCtx(where()), rest[0] ?? ''));
        return 0;
      case 'window':
        return await windowCommand(owner.io, () => loadCtx(where()), where);
      case 'approve':
        return await approve(owner.io, () => loadCtx(where()));
      case 'edit':
        return await editFile(owner.io, () => loadCtx(where()), rest[0], cwd);
      case 'repair':
        return await repair(owner.io, where());
      case 'install-shortcut': {
        const w = where();
        const made = installShortcut({ root: w.root, dataDir: w.dataDir, pluginRoot: w.pluginRoot, desktopDir: cli.desktopDir });
        out(`The "${win32.basename(made.link, '.lnk')}" shortcut is on your desktop. Double-click it when something is waiting for your approval.`);
        return 0;
      }
      default:
        if (isPipeCommand(sub)) {
          out(await runPipe(loadCtx(where()), sub, rest));
          return 0;
        }
        process.stderr.write(`seam: "${sub}" is not a seam command.\n${HELP}\n`);
        return 1;
    }
  } finally {
    owner.close();
  }
}
