/** A Write or Edit can represent one addition or one contiguous update. Never flatten
 * separate hunks into one replacement, drop a move destination, or model deletion as a write. */
export function fromPatch(command: string): { tool_name: string; tool_input: Record<string, unknown> } | { deny: string } {
  const lines = command.trimEnd().split(/\r?\n/);
  const headers = lines.filter((line) => /^\*\*\* (?:Add|Update|Delete) File:/.test(line));
  if (headers.length !== 1) return { deny: 'a patch may change one file at a time, so it was blocked to be safe' };
  const malformed = { deny: 'the patch format could not be checked, so it was blocked to be safe' };
  if (lines.shift() !== '*** Begin Patch' || lines.pop() !== '*** End Patch') return malformed;
  const header = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(lines.shift() ?? '');
  if (header === null || header[2].trim() === '') return malformed;
  const file = header[2].trim();
  if (header[1] === 'Delete' || lines.some((line) => line.startsWith('*** Move to:'))) {
    return { deny: 'the guard cannot check a file move or deletion, so it was blocked to be safe' };
  }
  if (header[1] === 'Add') {
    if (!lines.length || !lines.every((line) => line.startsWith('+'))) return malformed;
    const content = lines.map((line) => line.slice(1) + '\n').join('');
    return { tool_name: 'Write', tool_input: { file_path: file, content } };
  }
  if (lines[0]?.startsWith('@@')) lines.shift();
  if (lines.at(-1) === '*** End of File') lines.pop();
  const oldLines: string[] = [];
  const newLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith('@@')) return { deny: 'a patch may change one hunk at a time, so it was blocked to be safe' };
    if (line.startsWith('+')) newLines.push(line.slice(1));
    else if (line.startsWith('-')) oldLines.push(line.slice(1));
    else if (line === '' || line.startsWith(' ')) {
      oldLines.push(line.slice(1));
      newLines.push(line.slice(1));
    } else return malformed;
  }
  if (!oldLines.join('\n').trim() || !newLines.length) {
    return { deny: 'the patch needs surrounding context for this edit, so it was blocked to be safe' };
  }
  return { tool_name: 'Edit', tool_input: { file_path: file, old_string: oldLines.join('\n'), new_string: newLines.join('\n') } };
}

export function patchTargets(command: string): string[] | undefined {
  // A user-installed hook also sees unrelated projects. Check every source and destination
  // before refusing unsupported operations. Never skip an unrecognized directive.
  const targets: string[] = [];
  for (const line of command.split(/\r?\n/)) {
    if (!line.startsWith('***') || /^\*\*\* (?:Begin Patch|End Patch|End of File)$/.test(line)) continue;
    const header = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/.exec(line);
    if (!header?.[1].trim()) return undefined;
    targets.push(header[1].trim());
  }
  return targets.length ? targets : undefined;
}
