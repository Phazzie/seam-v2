// The release folder must be relocatable and usable without the source checkout or its dependencies.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { scratchDir } from '../helpers/scratch.ts';

const repo = resolve(import.meta.dirname, '../..');
const packager = join(repo, 'hosts/package-openai.mjs');
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

test('OpenAI packaging refuses existing destinations and takes one output path', () => {
  const cwd = scratchDir('marketplace-');
  const marker = join(cwd, 'keep.txt');
  writeFileSync(marker, 'owner data');
  for (const args of [[], ['one', 'two'], [cwd]]) {
    const result = spawnSync(process.execPath, [packager, ...args], { cwd, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Usage|already exists/);
  }
  expect(readdirSync(cwd)).toEqual(['keep.txt']);
  expect(readFileSync(marker, 'utf8')).toBe('owner data');
});

test('a relocated local marketplace exposes the review skill and runs the guard with Codex hook variables', () => {
  const cwd = scratchDir('marketplace-');
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(CLAUDE_|CODEX_|GEMINI_|CURSOR_|GROK_|GIT_|SEAM_|PLUGIN_)/.test(key) && key !== 'SEAM_DESKTOP_DIR') delete env[key];
  }
  execFileSync(process.execPath, [packager, 'output'], { cwd, env });
  const marketplace = join(cwd, 'local plugins');
  renameSync(join(cwd, 'output'), marketplace);
  const catalog = json(join(marketplace, '.agents/plugins/marketplace.json'));
  expect(catalog.name).toBe('seam-local');
  expect(catalog.plugins).toMatchObject([{ name: 'seam-v2', source: { source: 'local', path: './plugins/seam-v2' } }]);
  const plugin = join(marketplace, catalog.plugins[0].source.path);
  const portable = join(marketplace, 'portable/seam-v2');
  const manifest = json(join(portable, 'plugin.json'));
  expect(manifest.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
  expect(manifest.name).toBe('seam-v2');
  expect(readdirSync(portable).sort()).toEqual(['docs', 'plugin.json', 'skills']);
  expect(manifest.extensions['com.openai']).not.toHaveProperty('hooks');
  const overlay = json(join(plugin, '.codex-plugin/plugin.json'));
  expect(overlay).toMatchObject({ name: manifest.name, version: manifest.version, skills: './skills/', hooks: './hooks/hooks.json' });
  const skillPath = 'skills/seam-v2/SKILL.md';
  const skill = readFileSync(join(plugin, skillPath), 'utf8');
  expect(skill).toMatch(/^---\r?\nname: seam-v2\r?\n/);
  expect(readFileSync(join(portable, skillPath), 'utf8')).toBe(skill);
  // Codex 0.172.0-alpha.2 omits both hooks when a portable root manifest is present.
  expect(readdirSync(plugin).sort()).toEqual(['.codex-plugin', 'bin', 'dist', 'docs', 'hooks', 'skills']);
  const tracked = execFileSync('git', ['ls-files', '-z', '--', 'dist', 'bin'], { cwd: repo, encoding: 'utf8', env }).split('\0').filter(Boolean);
  const shipped = ['bin', 'dist'].flatMap((folder) => readdirSync(join(plugin, folder), { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile()).map((item) => join(item.parentPath, item.name).slice(plugin.length + 1).replaceAll('\\', '/')));
  expect(shipped.sort()).toEqual(tracked.sort());

  const data = join(cwd, 'plugin data');
  const project = join(cwd, 'project');
  mkdirSync(data);
  mkdirSync(project);
  execFileSync('git', ['init', '-q'], { cwd: project, env });
  const cli = join(plugin, 'dist/seam.mjs');
  execFileSync(process.execPath, [cli, 'init'], { cwd: project, env: { ...env, SEAM_DATA_DIR: data } });
  expect(execFileSync(process.execPath, [cli, 'report'], { cwd: project, env, encoding: 'utf8' })).toContain('Seam report');
  const { hooks } = json(join(plugin, overlay.hooks));
  const call = (event: string, input: string, windows = process.platform === 'win32') => {
    const group = hooks[event][0];
    for (const tool of ['Bash', 'apply_patch']) expect(tool).toMatch(new RegExp(group.matcher));
    const handler = group.hooks[0];
    const result = spawnSync(windows ? handler.commandWindows : handler.command, {
      cwd: project, shell: true, input, encoding: 'utf8', timeout: 15000,
      env: { ...env, PLUGIN_ROOT: plugin, PLUGIN_DATA: data, CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PLUGIN_DATA: data },
    });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  };
  const payload = (event: string, command: string) => JSON.stringify({
    hook_event_name: event, cwd: project, session_id: 'session', tool_use_id: 'one', tool_name: 'Bash', tool_input: { command },
  });
  expect(call('PreToolUse', payload('PreToolUse', 'seam report'))).toBe('');
  expect(call('PostToolUse', payload('PostToolUse', 'seam report'))).toBe('');
  expect(JSON.parse(call('PreToolUse', payload('PreToolUse', 'seam approve'))).hookSpecificOutput).toMatchObject({
    permissionDecision: 'deny', permissionDecisionReason: expect.stringMatching(/approval window/),
  });
  expect(JSON.parse(call('PreToolUse', '{', true)).hookSpecificOutput.permissionDecision).toBe('deny');
});

test('ChatGPT survey and preview work in a relocated portable package without installing hooks', () => {
  const cwd = scratchDir('portable-');
  execFileSync(process.execPath, [packager, 'out'], { cwd });
  const plugin = join(cwd, 'standalone');
  renameSync(join(cwd, 'out/portable/seam-v2'), plugin);
  const cli = join(plugin, 'skills/seam-v2/scripts/dist/seam.mjs');
  const run = (name: string, dir = cwd) => spawnSync(process.execPath, [cli, name], { cwd: dir, encoding: 'utf8' });
  const draft = join(cwd, 'proposal');
  const legacy = join(draft, 'legacy');
  mkdirSync(join(legacy, 'src/context'), {recursive: true});
  writeFileSync(join(legacy, 'src/App.tsx'), 'throw Error("do not run")');
  writeFileSync(join(legacy, 'src/context/Pair.ts'), '');
  mkdirSync(join(legacy, '.history/src'), { recursive: true });
  writeFileSync(join(legacy, '.history/src/App.tsx'), 'stale copy');
  writeFileSync(join(legacy, '.env'), 'secret');
  const survey = run('survey', legacy);
  expect(survey.status, survey.stderr).toBe(0);
  expect(JSON.parse(survey.stdout)).toMatchObject({entryPoints:['src/App.tsx'], reviewManually:['src/context/Pair.ts']});
  const example = readFileSync(join(plugin, 'docs/REBUILD.md'), 'utf8').split('```json')[1].split('```')[0];
  const dir = join(draft, 'plan');
  mkdirSync(dir);
  writeFileSync(join(dir, 'plan.json'), example);
  writeFileSync(join(dir, 'FEATURES.md'), '- P-turn-1 Require both admissions');
  writeFileSync(join(dir, 'inventory.md'), '- src/App.tsx requires both admissions P-turn-1');
  const preview = run('preview', draft);
  expect(preview.status, preview.stderr).toBe(0);
  const data = JSON.parse(preview.stdout);
  expect(data.skeletons[0].text).toContain('SKELETON: not built yet');
  expect(data.evidence).toMatch(/Draft only/);
  expect(readdirSync(draft).sort()).toEqual(['legacy','plan']);
  const codex = join(cwd, 'out/plugins/seam-v2/dist/seam.mjs');
  expect(execFileSync(process.execPath,[codex,'preview'],{cwd:draft,encoding:'utf8'})).toBe(preview.stdout);
  writeFileSync(join(dir, 'FEATURES.md'), '- P-turn-1 Both people must admit first');
  expect(JSON.parse(run('preview', draft).stdout).draftId).not.toBe(data.draftId);
  writeFileSync(join(dir, 'inventory.md'), '- src/other.tsx P-turn-1');
  expect(run('preview', draft).stderr).toContain('Missing inventory entry for src/App.tsx');
  mkdirSync(join(draft, '.seam'));
  expect(run('preview', draft).stderr).toContain('seam report');
}, 60000);
