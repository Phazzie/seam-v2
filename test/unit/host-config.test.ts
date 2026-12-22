// Run the emitted command from a separate app, as a host does after installation.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { makeApp } from '../helpers/app.ts';
import { scratchDir } from '../helpers/scratch.ts';

const root = resolve(import.meta.dirname, '../..');

const hosts = [
  ['codex', 'PreToolUse', 'Bash', 'CODEX_SANDBOX', 'permissionDecision'],
  ['grok', 'PreToolUse', 'Bash', 'GROK_HOOK_EVENT', 'decision'],
  ['cursor', 'preToolUse', 'Shell', 'CURSOR_PROJECT_DIR', 'permission'],
  ['gemini', 'BeforeTool', 'run_shell_command', 'GEMINI_PROJECT_DIR', 'decision'],
];

function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (/^(CLAUDE_|CODEX_|GEMINI_|CURSOR_|GROK_|GIT_|SEAM_)/.test(name) && name !== 'SEAM_DESKTOP_DIR') {
      delete env[name];
    }
  }
  return env;
}

test.each(hosts)('%s config locates the guard and project records across folders', (host, event, tool, key, field) => {
  const base = scratchDir('host-');
  const cwd = join(base, 'an app');
  const plugin = join(base, 'plugin with spaces');
  const data = join(base, 'guard data');
  mkdirSync(cwd);
  mkdirSync(data);
  for (const part of ['hosts', 'cursor-plugin/hooks', 'gemini-plugin', 'dist']) {
    cpSync(join(root, part), join(plugin, part), { recursive: true });
  }

  const env = cleanEnv();
  execFileSync('git', ['init', '-q'], { cwd, env });
  execFileSync(process.execPath, [join(plugin, 'dist/seam.mjs'), 'init'], {
    cwd, env: { ...env, SEAM_DATA_DIR: data },
  });
  const config = execFileSync(process.execPath, [join(plugin, 'hosts/render.mjs'), host], { cwd, env, encoding: 'utf8' });
  const entry = JSON.parse(config).hooks[event][0];
  const command = entry.hooks?.[0]?.command ?? entry.command;
  expect(command).toContain('plugin with spaces');
  const call = (text: string, name = tool) => {
    const session = host === 'cursor'
      ? { conversation_id: 'chat', generation_id: 'turn', tool_use_id: 'abc123', workspace_roots: [cwd] }
      : { session_id: 'test' };
    const input = JSON.stringify({ cwd, ...session, hook_event_name: event, tool_name: name, tool_input: { command: text } });
    const result = spawnSync(command, { cwd, env: { ...env, [key]: key.endsWith('_DIR') ? cwd : event },
      shell: true, input, encoding: 'utf8', timeout: 15000 });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  };
  const allowed = call('seam report');
  if (host === 'cursor') {
    expect(entry.failClosed).toBe(true);
    expect(JSON.parse(allowed)).toEqual({ permission: 'allow' });
  } else expect(allowed).toBe('');
  const blocked = call('seam approve');
  const reply = JSON.parse(blocked);
  expect((reply.hookSpecificOutput ?? reply)[field]).toBe('deny');
  expect(blocked).toMatch(/approval window/);
  if (host === 'codex') {
    const move = ['*** Begin Patch', '*** Update File: a.ts', '*** Move to: b.ts', '@@', '-a', '+b', '*** End Patch'];
    expect(JSON.parse(call(move.join('\n'), 'apply_patch')).hookSpecificOutput).toMatchObject({
      permissionDecision: 'deny', permissionDecisionReason: expect.stringMatching(/move/),
    });
  }
});

test('the copied Cursor plugin answers native hooks from its install directory', async () => {
  const app = await makeApp({ phase: 'build', lock: true });
  const plugin = join(scratchDir('cursor-'), 'plugin with spaces');
  cpSync(join(root, 'cursor-plugin'), plugin, { recursive: true });
  const { hooks } = JSON.parse(readFileSync(join(plugin, 'hooks/hooks.json'), 'utf8'));
  const env = cleanEnv();
  const call = (event: string, command: string) => {
    expect(hooks[event]).toEqual([expect.objectContaining({ command: expect.any(String), failClosed: true })]);
    const input = JSON.stringify({
      hook_event_name: event, conversation_id: 'chat', generation_id: 'turn', tool_use_id: 'abc123',
      workspace_roots: [app.root], tool_name: 'Shell', tool_input: { command, working_directory: app.root },
    });
    const result = spawnSync(hooks[event][0].command, {
      cwd: plugin, env: { ...env, SEAM_HOME: app.pluginRoot, CURSOR_PLUGIN_ROOT: plugin },
      shell: true, input, encoding: 'utf8', timeout: 15000,
    });
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  expect(call('preToolUse', 'seam report')).toEqual({ permission: 'allow' });
  expect(call('postToolUse', 'seam report')).toEqual({});
  expect(call('preToolUse', 'seam approve')).toMatchObject({ permission: 'deny', agent_message: expect.stringMatching(/approval window/) });
  const original = app.read('plan/plan.json');
  app.writeRaw('plan/plan.json', original + '\n');
  expect(call('postToolUseFailure', 'seam report')).toEqual({ additional_context: expect.stringMatching(/plan.json.*put back/) });
  expect(app.read('plan/plan.json')).toBe(original);
});

test('rejects unknown hosts without emitting configuration', () => {
  const r = spawnSync(process.execPath, [join(root, 'hosts/render.mjs'), '../unknown'], { encoding: 'utf8' });
  expect(r.status).toBe(1);
  expect(r.stdout).toBe('');
  expect(r.stderr).toMatch(/Usage/);
});

test('a checkout with a shell expansion in the path cannot emit a command', () => {
  const rootWithVariable = join(scratchDir('host-'), '$HOME');
  for (const part of ['hosts', 'cursor-plugin/hooks', 'dist']) {
    cpSync(join(root, part), join(rootWithVariable, part), { recursive: true });
  }
  const r = spawnSync(process.execPath, [join(rootWithVariable, 'hosts/render.mjs'), 'grok'], { encoding: 'utf8' });
  expect(r.status).toBe(1);
  expect(r.stdout).toBe('');
  expect(r.stderr).toContain('shell expansion');
});

test('unsupported changes stay inert outside Seam, but every patch target is checked', () => {
  const base = scratchDir('host-scope-');
  const cwd = join(base, 'plain app');
  const guarded = join(base, 'seam app');
  const data = join(base, 'data');
  for (const dir of [cwd, guarded, data]) mkdirSync(dir);
  const env = { ...cleanEnv(), CLAUDE_PLUGIN_DATA: data, CLAUDE_PLUGIN_ROOT: root, SEAM_DATA_DIR: data };
  execFileSync('git', ['init', '-q'], { cwd: guarded, env });
  execFileSync(process.execPath, [join(root, 'dist/seam.mjs'), 'init'], { cwd: guarded, env });
  const run = (lines: string[], dir = cwd) => execFileSync(process.execPath, [join(root, 'dist/hook.mjs')], {
    cwd: dir, env, encoding: 'utf8',
    input: JSON.stringify({
      hook_event_name: 'PreToolUse', cwd: dir, tool_name: 'apply_patch', session_id: 'test',
      tool_input: { command: ['*** Begin Patch', ...lines, '*** End Patch'].join('\n') },
    }),
  }).trim();
  const remove = ['*** Delete File: disposable.txt'];
  expect(run(remove)).toBe('');
  const cursorDelete = (path: string) => JSON.parse(execFileSync(process.execPath, [join(root, 'dist/hook.mjs')], {
    cwd, env, encoding: 'utf8',
    input: JSON.stringify({ hook_event_name: 'preToolUse', cwd, tool_name: 'Delete', tool_input: { path } }),
  })).permission;
  expect(cursorDelete('mine.txt')).toBe('allow');
  expect(cursorDelete('../seam app/file.ts')).toBe('deny');
  expect(run(['*** Update File: a.ts', '@@', '-a', '+b', '@@', '-c', '+d'])).toBe('');
  expect(run(remove, guarded)).toMatch(/deletion/);
  const target = '../seam app/file.ts';
  expect(run([...remove, '*** Add File: ' + target, '+hello'])).toMatch(/one file/);
  expect(run(['*** Update File: a.ts', '*** Move to: ' + target, '@@', '-a', '+b'])).toMatch(/move/);
  expect(run(['*** Update File: ' + target, '*** Move to: a.ts', '@@', '-b', '+a'])).toMatch(/move/);
});
