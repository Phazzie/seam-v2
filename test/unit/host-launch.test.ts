// The Cursor and Gemini runners have to hand the guard the same two folders Claude Code sets.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { dataDirAbove, guardEnv } from '../../src/hosts/launch.mjs';
import { scratchDir } from '../helpers/scratch.ts';

describe('guardEnv', () => {
  test('uses the data folder seam init wrote, and the plugin folder that holds dist', () => {
    const project = scratchDir('seam-launch-');
    const data = scratchDir('seam-data-');
    const plugin = scratchDir('seam-plugin-');
    mkdirSync(join(project, '.seam'), { recursive: true });
    writeFileSync(join(project, '.seam', 'env.json'), JSON.stringify({ dataDir: data }));
    const raw = JSON.stringify({
      cwd: '/outside', tool_input: { working_directory: project },
    });
    const env = guardEnv(raw, plugin, {});
    expect(env.CLAUDE_PLUGIN_ROOT).toBe(plugin);
    expect(env.CLAUDE_PLUGIN_DATA).toBe(data);
    expect(dataDirAbove(project)).toBe(data);
  });

  test('keeps a data folder the host already set', () => {
    const env = guardEnv('{}', '/plugin', { CLAUDE_PLUGIN_DATA: '/given', CLAUDE_PLUGIN_ROOT: '/root' });
    expect(env.CLAUDE_PLUGIN_DATA).toBe('/given');
    expect(env.CLAUDE_PLUGIN_ROOT).toBe('/root');
  });
});
