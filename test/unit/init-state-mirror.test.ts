// R85 (Codex on PR #25): completing the setup of a project wrote the on-disk .seam/state.json over the guard's saved copy of it
// (the mirror in the data folder) without comparing the two, so a state.json that had been changed behind the guard (the phase set
// from setup to build, a halt cleared, approvals dropped) became the trusted state. It now reconciles first, the way every other change
// to the state does (`mendState`): the mirror wins, and state.json is put back from it. With no mirror (the data folder was lost)
// there is nothing trusted to compare with, and state.json is taken as it is, as before.
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { loadState } from '../../src/formats/state.ts';
import { rootKey, updateState } from '../../src/lib/store.ts';
import { makeApp } from '../helpers/app.ts';
import type { App } from '../helpers/app.ts';
import { folderOf } from '../helpers/cli.ts';
import { tempDir } from '../helpers/project.ts';
import { logText } from '../helpers/tamper.ts';

const WHOLE = /setup was incomplete and is whole again/;
const mirrorText = (app: App): string => readFileSync(join(app.dataDir, 'mirror', rootKey(app.root), 'state.json'), 'utf8');
const again = (app: App) => folderOf(app).cli(['init'], { SEAM_DESKTOP_DIR: tempDir() });

/** A project in the setup phase with an approval and a halt in its state (and so in the guard's copy), and its env.json gone. */
async function incomplete(): Promise<App> {
  const app = await makeApp({ phase: 'setup' });
  updateState(app.root, app.dataDir, (s) => ({ ...s, halted: 'stopped by the guard', approvals: [{ id: 'features-1', kind: 'features', at: new Date().toISOString(), fingerprints: {}, summary: 'x' }] }));
  rmSync(join(app.root, '.seam/env.json'));
  return app;
}

describe('completing the setup, with the guard\'s copy of the state still there', () => {
  test('a phase set ahead in state.json is not accepted: the copy wins and state.json is put back from it', async () => {
    const app = await incomplete();
    const trusted = mirrorText(app);
    app.writeRaw('.seam/state.json', app.read('.seam/state.json').replace('"phase": "setup"', '"phase": "build"'));
    expect(loadState(app.root)?.phase).toBe('build');
    const init = await again(app);
    expect(init.exitCode, init.stdout + init.stderr).toBe(0);
    expect(init.stdout).toMatch(WHOLE);
    expect(loadState(app.root)?.phase).toBe('setup');
    expect(app.read('.seam/state.json')).toBe(trusted);
    expect(mirrorText(app)).toBe(trusted);
    expect(logText(app)).toMatch(/Put back \.seam\/state\.json, which was changed behind the guard/);
  });

  test('a halt that was cleared, and approvals that were dropped, come back', async () => {
    const app = await incomplete();
    const trusted = mirrorText(app);
    app.writeRaw('.seam/state.json', JSON.stringify({ ...JSON.parse(app.read('.seam/state.json')), halted: null, approvals: [] }, null, 2));
    expect((await again(app)).exitCode).toBe(0);
    const state = loadState(app.root);
    expect(state?.halted).toBe('stopped by the guard');
    expect(state?.approvals).toHaveLength(1);
    expect(app.read('.seam/state.json')).toBe(trusted);
  });

  test('a state.json filled with junk is put back from the copy too', async () => {
    const app = await incomplete();
    const trusted = mirrorText(app);
    app.writeRaw('.seam/state.json', '{ junk');
    expect((await again(app)).exitCode).toBe(0);
    expect(app.read('.seam/state.json')).toBe(trusted);
  });

  test('when the two agree nothing is rewritten or logged', async () => {
    const app = await incomplete();
    const before = app.read('.seam/state.json');
    expect((await again(app)).exitCode).toBe(0);
    expect(app.read('.seam/state.json')).toBe(before);
    expect(logText(app)).not.toMatch(/Put back \.seam\/state\.json/);
  });
});

describe('with no copy of the state (the data folder was lost)', () => {
  test('state.json is taken as it is, and the copy is made from it', async () => {
    const app = await incomplete();
    app.writeRaw('.seam/state.json', app.read('.seam/state.json').replace('"phase": "setup"', '"phase": "survey"'));
    rmSync(app.dataDir, { recursive: true, force: true });
    const init = await again(app);
    expect(init.exitCode, init.stdout + init.stderr).toBe(0);
    expect(loadState(app.root)?.phase).toBe('survey');
    expect(mirrorText(app)).toBe(app.read('.seam/state.json'));
  });
});
