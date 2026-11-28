// `seam init` run by the main AI through the Bash tool (found in the stage 1 live trial): Claude Code gives CLAUDE_PLUGIN_DATA to
// hooks but not to Bash commands, so with no variable set `seam init` finds the data folder Claude Code keeps for the plugin, from
// where the plugin lives, and uses it only if it is there (the hooks must get the same folder, or the guard's records are lost to them).
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { plainFolder } from '../helpers/cli.ts';
import { put } from '../helpers/project.ts';
import { scratchDir } from '../helpers/scratch.ts';

const NONE = { SEAM_DATA_DIR: '', CLAUDE_PLUGIN_DATA: '' };
const forward = (path: string): string => path.replace(/\\/g, '/');

/** A Claude Code folder, and a plugin folder with a manifest of that name (loaded with --plugin-dir, or kept at `at` in the cache). */
function claudeSetup(name: string, at?: string): { claudeDir: string; pluginRoot: string } {
  const claudeDir = scratchDir('seam-claude-');
  const pluginRoot = at === undefined ? scratchDir('seam-plugin-dir-') : join(claudeDir, 'plugins', 'cache', at);
  put(pluginRoot, '.claude-plugin/plugin.json', JSON.stringify({ name }));
  return { claudeDir, pluginRoot };
}

const dataFolder = (claudeDir: string, id: string): string => {
  const folder = join(claudeDir, 'plugins', 'data', id);
  mkdirSync(folder, { recursive: true });
  return folder;
};

describe('seam init with no CLAUDE_PLUGIN_DATA (a command run through the Bash tool)', () => {
  test('a plugin loaded with --plugin-dir uses the folder Claude Code made for <name>-inline, and later commands find it in .seam/env.json', async () => {
    const f = plainFolder();
    const { claudeDir, pluginRoot } = claudeSetup('seam-v2');
    const data = dataFolder(claudeDir, 'seam-v2-inline');
    const r = await f.cli(['init'], { ...NONE, CLAUDE_CONFIG_DIR: claudeDir, CLAUDE_PLUGIN_ROOT: pluginRoot });
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(JSON.parse(f.read('.seam/env.json'))).toEqual({ dataDir: forward(data) });
    expect(existsSync(join(data, 'projects.json'))).toBe(true);
    const report = await f.cli(['report'], { SEAM_DATA_DIR: '', CLAUDE_PLUGIN_ROOT: pluginRoot });
    expect(report.exitCode, report.stderr).toBe(0);
    expect(report.stdout).toMatch(/Phase: setup/);
  });

  test('an installed plugin (kept in the cache under its marketplace) uses the folder named <plugin>-<marketplace>, with odd characters turned into dashes', async () => {
    const f = plainFolder();
    const { claudeDir, pluginRoot } = claudeSetup('seam-v2', 'my.market/seam-v2/0.1.0');
    const data = dataFolder(claudeDir, 'seam-v2-my-market');
    dataFolder(claudeDir, 'seam-v2-inline'); // another way of loading the same plugin: not this one
    const r = await f.cli(['init'], { ...NONE, CLAUDE_CONFIG_DIR: claudeDir, CLAUDE_PLUGIN_ROOT: pluginRoot });
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(JSON.parse(f.read('.seam/env.json'))).toEqual({ dataDir: forward(data) });
  });

  test('CLAUDE_PLUGIN_DATA and SEAM_DATA_DIR still win over the folder it would have found', async () => {
    const f = plainFolder();
    const { claudeDir, pluginRoot } = claudeSetup('seam-v2');
    dataFolder(claudeDir, 'seam-v2-inline');
    const r = await f.cli(['init'], { SEAM_DATA_DIR: '', CLAUDE_PLUGIN_DATA: f.dataDir, CLAUDE_CONFIG_DIR: claudeDir, CLAUDE_PLUGIN_ROOT: pluginRoot });
    expect(r.exitCode, r.stdout + r.stderr).toBe(0);
    expect(JSON.parse(f.read('.seam/env.json'))).toEqual({ dataDir: f.dataDir });
  });

  test('a data folder that is not there is not guessed at: it says what to set, and starts nothing', async () => {
    const f = plainFolder();
    const { claudeDir, pluginRoot } = claudeSetup('seam-v2');
    const r = await f.cli(['init'], { ...NONE, CLAUDE_CONFIG_DIR: claudeDir, CLAUDE_PLUGIN_ROOT: pluginRoot });
    expect(r.exitCode).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/SEAM_DATA_DIR/);
    expect(existsSync(join(f.root, '.seam'))).toBe(false);
    expect(existsSync(join(claudeDir, 'plugins', 'data'))).toBe(false);
  });

  test('a plugin folder with no readable manifest, and not in the cache, gives nothing to go by', async () => {
    const f = plainFolder();
    const claudeDir = scratchDir('seam-claude-');
    dataFolder(claudeDir, 'seam-v2-inline');
    const noManifest = scratchDir('seam-no-manifest-');
    const broken = scratchDir('seam-broken-manifest-');
    put(broken, '.claude-plugin/plugin.json', '{ not json');
    for (const pluginRoot of [noManifest, broken]) {
      const r = await f.cli(['init'], { ...NONE, CLAUDE_CONFIG_DIR: claudeDir, CLAUDE_PLUGIN_ROOT: pluginRoot });
      expect(r.exitCode).toBe(1);
      expect(r.stdout + r.stderr).toMatch(/SEAM_DATA_DIR/);
    }
    expect(existsSync(join(f.root, '.seam'))).toBe(false);
  });
});
