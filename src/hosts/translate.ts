// Each coding app sends a different JSON shape. This turns that shape into the one the guard
// already decides, and turns the guard's refusal back into the shape that app obeys.
// Claude and Codex share the permissionDecision denial. Gemini and Grok want decision/reason.
import type { HookEvent, HookOutput } from '../guard/output.ts';

export type Host = 'claude' | 'codex' | 'gemini' | 'grok';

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
};

const EVENTS: Record<string, string> = {
  BeforeTool: 'PreToolUse',
  AfterTool: 'PostToolUse',
};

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
  return next;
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
  const event = eventOf(body.hook_event_name);
  if (typeof body.hook_event_name === 'string' && EVENTS[body.hook_event_name] !== undefined) body.hook_event_name = EVENTS[body.hook_event_name];
  const tool = typeof body.tool_name === 'string' ? body.tool_name : '';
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

/** The guard's answer, in the shape `host` blocks on. Claude and Codex already use that shape. */
export function encodeForHost(host: Host, out: HookOutput): HookOutput {
  if (host !== 'gemini' && host !== 'grok') return out;
  if (out.stdout === '') return out;
  try {
    const parsed: unknown = JSON.parse(out.stdout);
    if (!isRecord(parsed)) return out;
    const specific = isRecord(parsed.hookSpecificOutput) ? parsed.hookSpecificOutput : null;
    const reason = typeof parsed.reason === 'string'
      ? parsed.reason
      : specific !== null && typeof specific.permissionDecisionReason === 'string'
        ? specific.permissionDecisionReason
        : '';
    if (reason === '') return out;
    return { ...out, stdout: JSON.stringify({ decision: 'deny', reason }) };
  } catch {
    return out;
  }
}
