// Cursor's own fields, turned into the cwd, tool, and call id the guard already uses.
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

/** Where a Cursor shell command runs, when that is named apart from cwd. */
function shellWorkdir(body: Record<string, unknown>): string | undefined {
  const input = isRecord(body.tool_input) ? body.tool_input : null;
  return text(input?.working_directory) ?? text(body.working_directory);
}

/** One directory Cursor named. Several workspace roots, and no single directory, is not a guess. */
function cursorDir(body: Record<string, unknown>, env: Readonly<Record<string, string | undefined>>): string | undefined {
  const named = text(env.CURSOR_PROJECT_DIR);
  if (named !== undefined) return named;
  const roots = (Array.isArray(body.workspace_roots) ? body.workspace_roots : []).filter((item): item is string => text(item) !== undefined);
  return roots.length === 1 ? roots[0] : undefined;
}

function rememberId(body: Record<string, unknown>): void {
  if (text(body.tool_use_id) !== undefined) return;
  const id = text(body.toolUseId) ?? text(body.tool_call_id);
  if (id !== undefined) body.tool_use_id = id;
}

/**
 * Fill cwd, tool name, and call id for a Cursor event. Returns a denial when the project cannot be told,
 * or when the call is a delete the guard cannot check.
 */
export function applyCursor(body: Record<string, unknown>, incoming: string, env: Readonly<Record<string, string | undefined>>): string | undefined {
  const workdir = shellWorkdir(body);
  if (typeof body.cwd !== 'string' || body.cwd === '') {
    const dir = workdir ?? cursorDir(body, env);
    if (dir === undefined) return 'seam guard could not tell which project this call is in, so it was blocked to be safe';
    body.cwd = dir;
  } else if (workdir !== undefined) body.cwd = workdir;
  rememberId(body);
  if (incoming === 'beforeShellExecution' && text(body.command) !== undefined) {
    body.tool_name = 'Bash';
    body.tool_input = { command: body.command };
  } else if (incoming === 'beforeReadFile' && text(body.file_path) !== undefined) {
    body.tool_name = 'Read';
    body.tool_input = { file_path: body.file_path };
  } else if (incoming === 'afterFileEdit' && text(body.file_path) !== undefined) {
    const edits = Array.isArray(body.edits) ? body.edits : undefined;
    body.tool_name = edits === undefined ? 'Write' : 'MultiEdit';
    body.tool_input = { file_path: body.file_path, ...(edits === undefined ? {} : { edits }) };
  } else if (incoming === 'afterShellExecution' && text(body.command) !== undefined) {
    body.tool_name = 'Bash';
    body.tool_input = { command: body.command };
  }
  if (body.tool_name === 'Delete') return 'deleting a file is not a change the guard can check, so it was blocked';
  return undefined;
}
