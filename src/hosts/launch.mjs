// What the runners tell the guard. Claude Code sets CLAUDE_PLUGIN_ROOT and CLAUDE_PLUGIN_DATA
// on a hook. Cursor and Gemini do not, and the guard refuses a seam project without them.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The seam repo: the folder that contains dist/hook.mjs. */
export function pluginRootOf(hookFile) {
  return dirname(dirname(hookFile));
}

function dataDirAt(dir) {
  const file = join(dir, '.seam', 'env.json');
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed !== null && typeof parsed === 'object' && typeof parsed.dataDir === 'string' && parsed.dataDir !== '' ? parsed.dataDir : null;
  } catch {
    return null;
  }
}

/** The dataDir written by seam init, walking up from `start`. */
export function dataDirAbove(start) {
  if (typeof start !== 'string' || start === '') return null;
  let dir = start;
  for (let i = 0; i < 40; i += 1) {
    const found = dataDirAt(dir);
    if (found !== null) return found;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

/** Folders the call names, so a shell working_directory is seen as well as cwd. */
export function dirsIn(raw) {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (value === null || typeof value !== 'object') return [];
  const dirs = [];
  if (typeof value.cwd === 'string') dirs.push(value.cwd);
  const input = value.tool_input;
  if (input !== null && typeof input === 'object' && typeof input.working_directory === 'string') dirs.push(input.working_directory);
  if (Array.isArray(value.workspace_roots)) {
    for (const root of value.workspace_roots) if (typeof root === 'string') dirs.push(root);
  }
  return dirs;
}

/**
 * Environment for the guard process. An existing CLAUDE_PLUGIN_DATA or CLAUDE_PLUGIN_ROOT is kept.
 * Otherwise the data folder is SEAM_DATA_DIR, then the one in .seam/env.json, then a folder beside the plugin.
 */
export function guardEnv(raw, pluginRoot, baseEnv) {
  const env = { ...baseEnv };
  if (env.CLAUDE_PLUGIN_ROOT === undefined || env.CLAUDE_PLUGIN_ROOT === '') env.CLAUDE_PLUGIN_ROOT = pluginRoot;
  if (env.CLAUDE_PLUGIN_DATA === undefined || env.CLAUDE_PLUGIN_DATA === '') {
    let data = typeof env.SEAM_DATA_DIR === 'string' && env.SEAM_DATA_DIR !== '' ? env.SEAM_DATA_DIR : null;
    if (data === null) {
      for (const dir of dirsIn(raw)) {
        data = dataDirAbove(dir);
        if (data !== null) break;
      }
    }
    if (data === null) {
      data = join(pluginRoot, '.seam-data');
      mkdirSync(data, { recursive: true });
    }
    env.CLAUDE_PLUGIN_DATA = data;
  }
  return env;
}
