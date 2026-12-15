// What the runners tell the guard. Shipped inside the plugin, so a copied install does not need the repo's src/.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The seam repo: the folder that contains dist/hook.mjs. */
export function pluginRootOf(hookFile) {
  return dirname(dirname(hookFile));
}

/** null when there is no env.json, a string dataDir when it reads, or 'broken' when the file is there but unreadable. */
function dataDirAt(dir) {
  const file = join(dir, '.seam', 'env.json');
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    const data = parsed !== null && typeof parsed === 'object' && typeof parsed.dataDir === 'string' ? parsed.dataDir : '';
    return data !== '' ? data : 'broken';
  } catch {
    return 'broken';
  }
}

function walk(start) {
  if (typeof start !== 'string' || start === '') return null;
  let dir = start;
  let broken = false;
  for (let i = 0; i < 40; i += 1) {
    const found = dataDirAt(dir);
    if (found === 'broken') broken = true;
    else if (typeof found === 'string') return found;
    const parent = dirname(dir);
    if (parent === dir) return broken ? 'broken' : null;
    dir = parent;
  }
  return broken ? 'broken' : null;
}

/** The dataDir written by seam init, walking up from `start`. Null when the file is missing or unreadable. */
export function dataDirAbove(start) {
  const found = walk(start);
  return typeof found === 'string' ? found : null;
}

function push(dirs, value) {
  if (typeof value === 'string' && value !== '') dirs.push(value);
}

/** Folders the call names, including Cursor fields that are not cwd. */
export function dirsIn(raw, env = {}) {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    value = null;
  }
  const dirs = [];
  if (value !== null && typeof value === 'object') {
    push(dirs, value.cwd);
    push(dirs, value.working_directory);
    push(dirs, value.workspaceRoot);
    const input = value.tool_input;
    if (input !== null && typeof input === 'object') push(dirs, input.working_directory);
    if (Array.isArray(value.workspace_roots)) for (const root of value.workspace_roots) push(dirs, root);
  }
  push(dirs, env.CURSOR_PROJECT_DIR);
  return dirs;
}

function listed(dataDir, project) {
  const file = join(dataDir, 'projects.json');
  if (!existsSync(file)) return false;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    const projects = parsed !== null && typeof parsed === 'object' ? parsed.projects : undefined;
    if (!Array.isArray(projects)) return false;
    const want = project.replace(/\\/g, '/').replace(/\/$/, '');
    return projects.some((item) => typeof item === 'string' && item.replace(/\\/g, '/').replace(/\/$/, '') === want);
  } catch {
    return false;
  }
}

/**
 * Environment for the guard process. An existing CLAUDE_PLUGIN_DATA or CLAUDE_PLUGIN_ROOT is kept.
 * A damaged env.json is not treated as missing: the data folder is the one whose project list names this project.
 */
export function guardEnv(raw, pluginRoot, baseEnv) {
  const env = { ...baseEnv };
  if (env.CLAUDE_PLUGIN_ROOT === undefined || env.CLAUDE_PLUGIN_ROOT === '') env.CLAUDE_PLUGIN_ROOT = pluginRoot;
  if (env.CLAUDE_PLUGIN_DATA === undefined || env.CLAUDE_PLUGIN_DATA === '') {
    const fallback = join(pluginRoot, '.seam-data');
    let data = typeof env.SEAM_DATA_DIR === 'string' && env.SEAM_DATA_DIR !== '' ? env.SEAM_DATA_DIR : null;
    let broken = false;
    if (data === null) {
      for (const dir of dirsIn(raw, env)) {
        const found = walk(dir);
        if (found === 'broken') broken = true;
        else if (typeof found === 'string') { data = found; break; }
      }
    }
    if (data === null && broken) {
      const candidates = [fallback];
      for (const candidate of candidates) {
        if (dirsIn(raw, env).some((project) => listed(candidate, project))) { data = candidate; break; }
      }
    }
    if (data === null) {
      mkdirSync(fallback, { recursive: true });
      data = fallback;
    }
    env.CLAUDE_PLUGIN_DATA = data;
  }
  return env;
}
