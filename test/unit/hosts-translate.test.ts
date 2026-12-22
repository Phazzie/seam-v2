// The four coding apps send different JSON. The guard sees one shape, and each app gets its own denial.
import { encodeForHost, normalizeRequest } from '../../src/hosts/translate.ts';
import { refusal, SILENT } from '../../src/guard/output.ts';
import { describe, expect, test } from 'vitest';

const claude = (over: Record<string, unknown> = {}) => JSON.stringify({
  hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: 'src/a.ts', content: 'x' }, cwd: '/app', ...over,
});

const patch = (lines: string[]) => normalizeRequest(JSON.stringify({
  hook_event_name: 'PreToolUse', cwd: '/app', tool_name: 'apply_patch',
  tool_input: { command: ['*** Begin Patch', ...lines, '*** End Patch', ''].join('\r\n') },
}));

describe('host translation', () => {
  test('a Claude call is left as the guard already reads it', () => {
    const raw = claude();
    const turned = normalizeRequest(raw);
    expect(turned.host).toBe('claude');
    expect(JSON.parse(turned.raw)).toMatchObject({ tool_name: 'Write', hook_event_name: 'PreToolUse' });
    expect(turned.deny).toBeUndefined();
  });

  test('Gemini write_file becomes a Write, and a denial uses decision and reason', () => {
    const raw = JSON.stringify({
      hook_event_name: 'BeforeTool', cwd: '/app', tool_name: 'write_file', tool_input: { file_path: 'src/a.ts', content: 'x' },
    });
    const turned = normalizeRequest(raw, { GEMINI_PROJECT_DIR: '/app' });
    expect(turned.host).toBe('gemini');
    expect(turned.event).toBe('PreToolUse');
    expect(JSON.parse(turned.raw)).toMatchObject({ hook_event_name: 'PreToolUse', tool_name: 'Write' });
    const encoded = encodeForHost('gemini', refusal('PreToolUse', 'only builders write app code'));
    expect(JSON.parse(encoded.stdout)).toEqual({ decision: 'deny', reason: 'only builders write app code' });
  });

  test('Gemini replace keeps the file and the two strings', () => {
    const raw = JSON.stringify({
      hook_event_name: 'BeforeTool', cwd: '/app', tool_name: 'replace',
      tool_input: { file_path: 'src/a.ts', old_string: 'a', new_string: 'b', allow_multiple: true },
    });
    const input = JSON.parse(normalizeRequest(raw).raw).tool_input;
    expect(JSON.parse(normalizeRequest(raw).raw).tool_name).toBe('Edit');
    expect(input).toMatchObject({ file_path: 'src/a.ts', old_string: 'a', new_string: 'b', replace_all: true });
  });

  test('a Grok camelCase edit becomes an Edit, and a denial is decision and reason', () => {
    const raw = JSON.stringify({
      hookEventName: 'PreToolUse', cwd: '/app', toolName: 'Edit', toolInput: { file_path: 'src/a.ts', old_string: 'a', new_string: 'b' },
    });
    const turned = normalizeRequest(raw, { GROK_HOOK_EVENT: 'PreToolUse' });
    expect(turned.host).toBe('grok');
    expect(JSON.parse(turned.raw)).toMatchObject({ hook_event_name: 'PreToolUse', tool_name: 'Edit' });
    expect(JSON.parse(encodeForHost('grok', refusal('PreToolUse', 'not your turn')).stdout)).toEqual({ decision: 'deny', reason: 'not your turn' });
  });

  test('a Codex patch that updates one file becomes an Edit of that file', () => {
    const command = [
      '*** Begin Patch',
      '*** Update File: src/pricing/total.ts',
      '@@',
      ' export function total() {',
      '-  throw new Error("SKELETON");',
      '+  return 1;',
      ' }',
      '*** End Patch',
    ].join('\n');
    const turned = normalizeRequest(JSON.stringify({
      hook_event_name: 'PreToolUse', cwd: '/app', tool_name: 'apply_patch', tool_input: { command },
    }));
    expect(turned.host).toBe('codex');
    expect(turned.deny).toBeUndefined();
    expect(JSON.parse(turned.raw)).toMatchObject({
      tool_name: 'Edit',
      tool_input: {
        file_path: 'src/pricing/total.ts',
        old_string: 'export function total() {\n  throw new Error("SKELETON");\n}',
        new_string: 'export function total() {\n  return 1;\n}',
      },
    });
    expect(encodeForHost('codex', refusal('PreToolUse', 'no')).stdout).toMatch(/permissionDecision/);
  });

  test('a Codex patch that names two files is refused', () => {
    const command = '*** Update File: a.ts\n*** Update File: b.ts\n';
    const turned = normalizeRequest(JSON.stringify({
      hook_event_name: 'PreToolUse', cwd: '/app', tool_name: 'apply_patch', tool_input: { command },
    }));
    expect(turned.deny).toMatch(/one file at a time/);
  });

  test.each([
    ['a move', ['*** Update File: a.ts', '*** Move to: b.ts', '@@', '-a', '+b']],
    ['a delete', ['*** Delete File: a.ts']],
    ['a deletion without context', ['*** Update File: a.ts', '@@', '-a']],
    ['a replacement of empty text', ['*** Update File: a.ts', '@@', '-', '+b']],
    ['a second hunk', ['*** Update File: a.ts', '@@', '-a', '+b', '@@ function example()', '-c', '+d']],
    ['a second hunk after implicit context', ['*** Update File: a.ts', ' x', '-a', '+b', '@@', '-c', '+d']],
    ['an unsupported instruction', ['*** Update File: a.ts', '@@', '-a', '+b', '*** Unknown']],
    ['an empty path', ['*** Add File:   ', '+x']],
  ] as const)('the guard refuses %s instead of checking a different patch', (_, lines) => {
    const turned = patch([...lines]);
    expect(turned.deny).toMatch(/blocked to be safe/);
    expect(turned.event).toBe('PreToolUse');
  });

  test('an addition preserves blank lines and treats header-like text as content', () => {
    const turned = patch(['*** Add File: my file.md', '+*** Update File: literal', '+']);
    expect(turned.deny).toBeUndefined();
    expect(JSON.parse(turned.raw)).toMatchObject({
      tool_name: 'Write', tool_input: { file_path: 'my file.md', content: '*** Update File: literal\n\n' },
    });
  });

  test('Cursor calls the shell tool Shell, and a blank cwd comes from the workspace', () => {
    const raw = JSON.stringify({
      hook_event_name: 'preToolUse', cwd: '', workspace_roots: ['/work'], tool_name: 'Shell', tool_input: { command: 'npm test' },
    });
    const turned = normalizeRequest(raw);
    expect(turned.host).toBe('cursor');
    expect(turned.event).toBe('PreToolUse');
    expect(JSON.parse(turned.raw)).toMatchObject({ hook_event_name: 'PreToolUse', cwd: '/work', tool_name: 'Bash', tool_input: { command: 'npm test' } });
    expect(JSON.parse(encodeForHost('cursor', refusal('PreToolUse', 'not your turn')).stdout)).toEqual({
      permission: 'deny', user_message: 'not your turn', agent_message: 'not your turn',
    });
  });

  test('only a successful Cursor preToolUse gets an explicit allow', () => {
    expect(encodeForHost('cursor', SILENT, 'PreToolUse')).toEqual({ exitCode: 0, stdout: '{"permission":"allow"}' });
    const failed = { exitCode: 2, stdout: '' };
    expect(encodeForHost('cursor', failed, 'PreToolUse')).toEqual(failed);
    expect(encodeForHost('cursor', SILENT, null)).toEqual(SILENT);
    for (const host of ['claude', 'codex', 'gemini', 'grok'] as const) {
      expect(encodeForHost(host, SILENT, 'PreToolUse')).toEqual(SILENT);
    }
  });

  test('a patch still gets a native Cursor decision when the tool is called apply_patch', () => {
    const turned = normalizeRequest(JSON.stringify({
      hook_event_name: 'preToolUse', cwd: '/work', tool_name: 'apply_patch', tool_input: { command: '' },
    }));
    expect(turned.host).toBe('cursor');
    expect(turned.deny).toBeDefined();
  });

  test.each(['postToolUse', 'postToolUseFailure'])('Cursor %s sends context after a tool, never permission', (name) => {
    const turned = normalizeRequest(JSON.stringify({
      hook_event_name: name, workspace_roots: ['/work'], conversation_id: 'chat', generation_id: 'turn',
      tool_name: 'Shell', tool_use_id: 'abc123', tool_input: { command: 'npm test' },
    }));
    expect(turned.event).toBe('PostToolUse');
    expect(encodeForHost(turned.host, SILENT, turned.event).stdout).toBe('{}');
    const warning = refusal('PostToolUse', 'a file was restored');
    expect(JSON.parse(encodeForHost(turned.host, warning, turned.event).stdout)).toEqual({ additional_context: 'a file was restored' });
  });

  test('a Cursor shell event with no project is refused', () => {
    const turned = normalizeRequest(JSON.stringify({ hook_event_name: 'beforeShellExecution', command: 'git status', cwd: '' }));
    expect(turned.host).toBe('cursor');
    expect(turned.deny).toMatch(/which project/);
  });

  test('a Cursor shell runs in working_directory, not the parent cwd', () => {
    const raw = JSON.stringify({
      hook_event_name: 'preToolUse', cwd: '/outside', tool_name: 'Shell',
      tool_input: { command: 'rm -rf src', working_directory: '/work/seam-app' },
    });
    expect(JSON.parse(normalizeRequest(raw).raw)).toMatchObject({ cwd: '/work/seam-app', tool_name: 'Bash' });
  });

  test('a Cursor event stays Cursor when a Grok variable is also set', () => {
    const raw = JSON.stringify({
      hook_event_name: 'preToolUse', cwd: '/work', tool_name: 'Shell', tool_input: { command: 'npm test' },
    });
    const turned = normalizeRequest(raw, { GROK_SESSION_ID: 's' });
    expect(turned.host).toBe('cursor');
    expect(JSON.parse(encodeForHost(turned.host, refusal('PreToolUse', 'no')).stdout)).toEqual({
      permission: 'deny', user_message: 'no', agent_message: 'no',
    });
  });

  test('several workspace roots and no single directory is refused', () => {
    const turned = normalizeRequest(JSON.stringify({
      hook_event_name: 'preToolUse', cwd: '', workspace_roots: ['/a', '/b'], tool_name: 'Write',
      tool_input: { path: 'src/a.ts', contents: 'x' },
    }));
    expect(turned.deny).toMatch(/which project/);
  });

  test('an after-shell event becomes Bash and keeps the call id', () => {
    const raw = JSON.stringify({ hook_event_name: 'afterShellExecution', cwd: '/work', command: 'npm test', tool_call_id: 'call-1' });
    expect(JSON.parse(normalizeRequest(raw).raw)).toMatchObject({
      hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'call-1', tool_input: { command: 'npm test' },
    });
  });

  test('a Cursor delete is refused instead of being treated as an empty write', () => {
    const turned = normalizeRequest(JSON.stringify({
      hook_event_name: 'preToolUse', cwd: '/work', tool_name: 'Delete', tool_input: { path: 'plan/notes.md' },
    }));
    expect(turned.deny).toMatch(/deleting a file/);
  });

  test('a Cursor write uses path and contents as the file and its text', () => {
    const raw = JSON.stringify({
      hook_event_name: 'preToolUse', cwd: '/work', tool_name: 'Write', tool_input: { path: 'src/a.ts', contents: 'x' },
    });
    expect(JSON.parse(normalizeRequest(raw).raw).tool_input).toMatchObject({ file_path: 'src/a.ts', content: 'x' });
  });

  test('a shell command keeps its command text', () => {
    const raw = JSON.stringify({
      hook_event_name: 'BeforeTool', cwd: '/app', tool_name: 'run_shell_command', tool_input: { command: 'npm test' },
    });
    expect(JSON.parse(normalizeRequest(raw).raw)).toMatchObject({ tool_name: 'Bash', tool_input: { command: 'npm test' } });
  });
});
