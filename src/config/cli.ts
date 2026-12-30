// What the `seam` command takes from the machine it runs on (only src/config reads the environment). The command is
// run by the owner, in a terminal or from the Seam Approve shortcut, or by the main AI through a Bash call: none of those
// is a hook, so Claude Code does not hand it CLAUDE_PLUGIN_DATA the way it does a hook. `seam init` writes the data
// folder into `.seam/env.json`, and every later command reads it from there. Nor does the Bash tool: a live trial found that
// `seam init` run through it has no CLAUDE_PLUGIN_DATA, so `seam init` finds Claude Code's own data folder for the plugin
// (see claudedata.ts).
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface CliEnv {
  /** SEAM_DATA_DIR: the data folder, said outright (a test, or an owner who set it). Beats everything else. */
  dataDir: string | null;
  /** CLAUDE_PLUGIN_DATA: the data folder, when Claude Code gave it to this process. */
  pluginData: string | null;
  /** CLAUDE_PLUGIN_ROOT: the plugin's own folder, when Claude Code gave it to this process. */
  pluginRoot: string | null;
  /** SEAM_DESKTOP_DIR: where `seam install-shortcut` puts the shortcut instead of the real desktop (a test). */
  desktopDir: string | null;
  /** Claude Code's own folder (CLAUDE_CONFIG_DIR, else `.claude` in the home folder): it keeps each plugin's data folder under `plugins/data/`. */
  claudeDir: string;
}

const text = (value: string | undefined): string | null => (value === undefined || value === '' ? null : value);

/** The variables the command reads. An empty one counts as not set. */
export function readCliEnv(env: NodeJS.ProcessEnv): CliEnv {
  return {
    dataDir: text(env.SEAM_DATA_DIR),
    pluginData: text(env.CLAUDE_PLUGIN_DATA),
    pluginRoot: text(env.CLAUDE_PLUGIN_ROOT),
    desktopDir: text(env.SEAM_DESKTOP_DIR),
    claudeDir: text(env.CLAUDE_CONFIG_DIR) ?? join(homedir(), '.claude'),
  };
}

/** SEAM_DESKTOP_DIR as this process has it: the shortcut code falls back to it wherever no desktop folder is handed in, so the
 * test run (vitest.config.ts sets it) never puts a shortcut on the owner's real desktop, however a test calls in. */
export function desktopOverride(): string | null {
  return text(process.env.SEAM_DESKTOP_DIR);
}

/** Keep the local Git executable usable without inheriting a different repository or user credentials. */
export function historyEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const paths = Object.entries(env).filter(([key])=>/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|TMP|TEMP|TMPDIR)$/i.test(key));
  return { ...Object.fromEntries(paths), GIT_NO_LAZY_FETCH:'1', GIT_TERMINAL_PROMPT:'0', GIT_CONFIG_NOSYSTEM:'1' };
}
