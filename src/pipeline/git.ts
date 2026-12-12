// The git commands the main AI is not allowed to run itself. The script builds the argument list;
// it never hands git a shell string.
const MESSAGE = /^[\w .,'!:?-]{1,200}$/;

/** `git commit -m <message> -- <paths>`, or a refusal when the message or a path is not plain. */
export function commitArgv(message: string, paths: readonly string[]): string[] {
  if (!MESSAGE.test(message)) throw new Error('The commit message may only use plain words and simple punctuation.');
  if (paths.length === 0) throw new Error('Name at least one path to commit.');
  for (const path of paths) {
    if (path.startsWith('-') || path.includes('..') || path.startsWith('/') || path.includes('\\')) {
      throw new Error(`"${path}" is not a plain path inside the project, so it cannot be committed this way.`);
    }
  }
  return ['commit', '-m', message, '--', ...paths];
}
