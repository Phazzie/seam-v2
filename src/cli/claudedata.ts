// Finding the folder Claude Code keeps for this plugin's data, for `seam init` run without CLAUDE_PLUGIN_DATA. Claude Code gives
// that variable to hooks only, not to the commands the Bash tool runs (its plugin docs say so, and a live trial of
// `seam init` through the Bash tool showed it), yet the project's guard records must go in the same folder the hooks get.
// Claude Code names the folder `<config folder>/plugins/data/<id>`, where the id is `<plugin>@<marketplace>` with every
// character but a letter, digit, `_` or `-` turned into `-`: a plugin loaded with --plugin-dir is `<plugin>@inline`
// (seen in a live check: seam-probe-inline), an installed one lives in `<config folder>/plugins/cache/<marketplace>/<plugin>/...`
// (seen: the folder seam-seam-local for the plugin seam of the marketplace seam-local).
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const sanitized = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, '-');

/** The plugin's name in its own `.claude-plugin/plugin.json`, or null if there is none that says one. */
function manifestName(pluginRoot: string): string | null {
  const file = join(pluginRoot, '.claude-plugin', 'plugin.json');
  if (!existsSync(file)) return null;
  try {
    const name: unknown = (JSON.parse(readFileSync(file, 'utf8')) as { name?: unknown }).name;
    return typeof name === 'string' && name !== '' ? name : null;
  } catch (err) {
    if (err instanceof SyntaxError) return null; // a manifest Claude Code could not load either: no name to go by
    throw err;
  }
}

/** The id Claude Code gives the plugin kept in `pluginRoot`: from where an installed copy sits, or the manifest's name for a --plugin-dir one. */
function pluginId(pluginRoot: string, claudeDir: string): string | null {
  const inCache = relative(resolve(claudeDir, 'plugins', 'cache'), resolve(pluginRoot));
  if (inCache !== '' && !inCache.startsWith('..') && !isAbsolute(inCache)) {
    const [marketplace, plugin] = inCache.split(/[\\/]/);
    if (plugin !== undefined) return `${plugin}@${marketplace}`;
  }
  const name = manifestName(pluginRoot);
  return name === null ? null : `${name}@inline`;
}

/**
 * The data folder Claude Code uses for the plugin in `pluginRoot`, written the way it writes it (forward slashes), or null if it
 * cannot be told or is not there yet. A folder that is not there is never guessed at: a wrong guess would put the guard's records
 * where the hooks never look.
 */
export function claudeDataDir(pluginRoot: string, claudeDir: string): string | null {
  const id = pluginId(pluginRoot, claudeDir);
  if (id === null) return null;
  const folder = join(resolve(claudeDir), 'plugins', 'data', sanitized(id));
  return existsSync(folder) ? folder.replace(/\\/g, '/') : null;
}
