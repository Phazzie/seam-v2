// Each coding app sends a different JSON shape. This turns that shape into the one the guard
// already decides, and turns the guard's refusal back into the shape that app obeys.
// Claude and Codex share the permissionDecision denial. Gemini and Grok want decision/reason.
// Cursor (including Grok in Cursor) wants permission/deny, and it calls the shell tool Shell.
import type { HookEvent, HookOutput } from '../guard/output.ts';

export type Host = 'claude' | 'codex' | 'gemini' | 'grok' | 'cursor';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Tool names the other apps use, written as the names the guard already knows. */
const TOOLS: Record<string, string> = {
  write_file: 'Write',
  replace: 'Edit',
  read_file: 'Read',
  read_many_files: 'Read',
  glob: 'Glob',
  grep_search: 'Grep',
  list_directory: 'Glob',
  run_shell_command: 'Bash',
  shell: 'Bash',
  bash: 'Bash',
  execute_command: 'Bash',
  run_terminal_cmd: 'Bash',
  Shell: 'Bash',
  StrReplace: 'Edit',
};

const EVENTS: Record<string, string> = {
  BeforeTool: 'PreToolUse',
  AfterTool: 'PostToolUse',
  preToolUse: 'PreToolUse',
  postToolUse: 'PostToolUse',
  postToolUseFailure: 'PostToolUse',
  beforeShellExecution: 'PreToolUse',
  beforeReadFile: 'PreToolUse',
  afterFileEdit: 'PostToolUse',
  afterShellExecution: 'PostToolUse',
};

const CURSOR_EVENT = /"hook_event_name"\s*:\s*"(?:preToolUse|postToolUse(?:Failure)?|beforeShellExecution|beforeReadFile|afterFileEdit|afterShellExecution)"/;

export interface Normalized {
  host: Host;
  /** JSON the rest of the guard can parse. The original text when it was not an object. */
  raw: string;
  event: HookEvent | null;
  /** Set when the call cannot be checked, so the tool is refused before the guard runs. */
  deny?: string;
}

/** Which app sent this call, from its environment and, failing that, from the JSON. */
export function hostOf(raw: string, env: Readonly<Record<string, string | undefined>>): Host {
  if (env.GROK_HOOK_EVENT !== undefined || env.GROK_SESSION_ID !== undefined) return 'grok';
  if (env.GEMINI_PROJECT_DIR !== undefined) return 'gemini';
  if (/"hook_event_name"\s*:\s*"(?:Before|After)Tool"/.test(raw)) return 'gemini';
  if (env.CURSOR_PROJECT_DIR !== undefined || CURSOR_EVENT.test(raw)) return 'cursor';
  if (/"hookEventName"/.test(raw) || /"toolName"/.test(raw)) return 'grok';
  if (/"tool_name"\s*:\s*"apply_patch"/.test(raw) || env.CODEX_SANDBOX !== undefined) return 'codex';
  return 'claude';
}

/** One file's edit, taken from a Codex apply_patch command. */
function fromPatch(command: string): { tool_name: string; tool_input: Record<string, unknown> } | { deny: string } {
  const files = [...command.matchAll(/\*\*\* (?:Add|Update|Delete) File: ([^\r\n]+)/g)].map((match) => match[1].trim());
  if (files.length !== 1) return { deny: 'a patch may change one file at a time, so it was blocked to be safe' };
  const file = files[0] ?? '';
  if (command.includes('*** Add File:')) {
    const content = command.split('\n').filter((line) => line.startsWith('+')).map((line) => line.slice(1)).join('\n');
    return { tool_name: 'Write', tool_input: { file_path: file, content: content.endsWith('\n') ? content : `${content}\n` } };
  }
  if (command.includes('*** Delete File:')) return { tool_name: 'Write', tool_input: { file_path: file, content: '' } };
  const oldLines: string[] = [];
  const newLines: string[] = [];
  for (const line of command.split('\n')) {
    if (line.startsWith('***') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) newLines.push(line.slice(1));
    else if (line.startsWith('-')) oldLines.push(line.slice(1));
    else if (line.startsWith(' ')) {
      oldLines.push(line.slice(1));
      newLines.push(line.slice(1));
    }
  }
  if (oldLines.length === 0) return { deny: 'the patch names no text to replace, so it was blocked to be safe' };
  return { tool_name: 'Edit', tool_input: { file_path: file, old_string: oldLines.join('\n'), new_string: newLines.join('\n') } };
}

/** Rename one app's tool arguments into the fields the guard reads. */
function argumentsOf(tool: string, input: Record<string, unknown>): Record<string, unknown> {
  const next = { ...input };
  if (tool === 'replace' && next.allow_multiple === true) next.replace_all = true;
  if (tool === 'grep_search' && typeof next.include === 'string') next.glob = next.include;
  if (tool === 'list_directory' && typeof next.dir_path === 'string') {
    next.path = next.dir_path;
    next.pattern = '*';
  }
  if (tool === 'run_shell_command' && typeof next.command !== 'string' && typeof next.cmd === 'string') next.command = next.cmd;
  if ((tool === 'Write' || tool === 'write_file' || tool === 'StrReplace' || tool === 'Edit' || tool === 'Read') && typeof next.file_path !== 'string' && typeof next.path === 'string') {
    next.file_path = next.path;
  }
  if ((tool === 'Write' || tool === 'write_file') && typeof next.content !== 'string' && typeof next.contents === 'string') next.content = next.contents;
  return next;
}

/** Where a Cursor shell command actually runs, when the payload names it apart from cwd. */
function shellWorkdir(body: Record<string, unknown>): string | undefined {
  const input = isRecord(body.tool_input) ? body.tool_input : null;
  const named = input !== null && typeof input.working_directory === 'string' ? input.working_directory : undefined;
  const top = typeof body.working_directory === 'string' ? body.working_directory : undefined;
  const dir = named !== undefined && named !== '' ? named : top;
  return dir !== undefined && dir !== '' ? dir : undefined;
}

/** A directory Cursor named, when the call itself left cwd blank. */
function cursorDir(body: Record<string, unknown>, env: Readonly<Record<string, string | undefined>>): string | undefined {
  const roots = Array.isArray(body.workspace_roots) ? body.workspace_roots : [];
  const root = roots.find((item): item is string => typeof item === 'string' && item !== '');
  if (root !== undefined) return root;
  return env.CURSOR_PROJECT_DIR !== undefined && env.CURSOR_PROJECT_DIR !== '' ? env.CURSOR_PROJECT_DIR : undefined;
}

function eventOf(name: unknown): HookEvent | null {
  const text = typeof name === 'string' ? (EVENTS[name] ?? name) : '';
  if (text === 'PreToolUse') return 'PreToolUse';
  if (text === 'PostToolUse' || text === 'PostToolUseFailure') return 'PostToolUse';
  return null;
}

/**
 * Rewrite `raw` into the guard's JSON. A call that is not JSON is returned unchanged, so the
 * guard's own "could not read" refusal still applies. A patch that names several files is denied.
 */
export function normalizeRequest(raw: string, env: Readonly<Record<string, string | undefined>> = {}): Normalized {
  const host = hostOf(raw, env);
  let value: unknown;
  try {
    value = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    return { host, raw, event: null };
  }
  if (!isRecord(value)) return { host, raw, event: null };
  const body: Record<string, unknown> = { ...value };
  if (typeof body.hook_event_name !== 'string' && typeof body.hookEventName === 'string') body.hook_event_name = body.hookEventName;
  if (typeof body.tool_name !== 'string' && typeof body.toolName === 'string') body.tool_name = body.toolName;
  if (body.tool_input === undefined && isRecord(body.toolInput)) body.tool_input = body.toolInput;
  if (typeof body.session_id !== 'string' && typeof body.sessionId === 'string') body.session_id = body.sessionId;
  if (typeof body.cwd !== 'string' && typeof body.workspaceRoot === 'string') body.cwd = body.workspaceRoot;
  const incoming = typeof body.hook_event_name === 'string' ? body.hook_event_name : '';
  const event = eventOf(body.hook_event_name);
  if (EVENTS[incoming] !== undefined) body.hook_event_name = EVENTS[incoming];
  if (host === 'cursor') {
    const workdir = shellWorkdir(body);
    if (typeof body.cwd !== 'string' || body.cwd === '') {
      const dir = workdir ?? cursorDir(body, env);
      if (dir === undefined) return { host, raw, event: event ?? 'PreToolUse', deny: 'seam guard could not tell which project this call is in, so it was blocked to be safe' };
      body.cwd = dir;
    } else if (workdir !== undefined) body.cwd = workdir;
    if (incoming === 'beforeShellExecution' && typeof body.command === 'string') {
      body.tool_name = 'Bash';
      body.tool_input = { command: body.command, ...(workdir === undefined ? {} : { working_directory: workdir }) };
    } else if (incoming === 'beforeReadFile' && typeof body.file_path === 'string') {
      body.tool_name = 'Read';
      body.tool_input = { file_path: body.file_path };
    }
  }
  const tool = typeof body.tool_name === 'string' ? body.tool_name : '';
  if (host === 'cursor' && tool === 'Delete') {
    return { host, raw, event: event ?? 'PreToolUse', deny: 'deleting a file is not a change the guard can check, so it was blocked' };
  }
  const input = isRecord(body.tool_input) ? argumentsOf(tool, body.tool_input) : {};
  if (tool === 'apply_patch') {
    const command = typeof input.command === 'string' ? input.command : '';
    const patch = fromPatch(command);
    if ('deny' in patch) return { host: 'codex', raw, event: event ?? 'PreToolUse', deny: patch.deny };
    body.tool_name = patch.tool_name;
    body.tool_input = patch.tool_input;
    return { host: 'codex', raw: JSON.stringify(body), event };
  }
  if (TOOLS[tool] !== undefined) body.tool_name = TOOLS[tool];
  if (Object.keys(input).length > 0) body.tool_input = input;
  return { host, raw: JSON.stringify(body), event };
}

function reasonOf(stdout: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (!isRecord(parsed)) return undefined;
    if (typeof parsed.reason === 'string' && parsed.reason !== '') return parsed.reason;
    const specific = isRecord(parsed.hookSpecificOutput) ? parsed.hookSpecificOutput : null;
    if (specific !== null && typeof specific.permissionDecisionReason === 'string' && specific.permissionDecisionReason !== '') {
      return specific.permissionDecisionReason;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** The guard's answer, in the shape `host` blocks on. Claude and Codex already use that shape. */
export function encodeForHost(host: Host, out: HookOutput): HookOutput {
  if (host !== 'gemini' && host !== 'grok' && host !== 'cursor') return out;
  if (out.stdout === '') return out;
  const reason = reasonOf(out.stdout);
  if (reason === undefined) return out;
  const stdout = host === 'cursor'
    ? JSON.stringify({ permission: 'deny', user_message: reason, agent_message: reason })
    : JSON.stringify({ decision: 'deny', reason });
  return { ...out, stdout };
}
