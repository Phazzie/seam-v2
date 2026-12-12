// A design pass may change class names and style values, and nothing else. CSS files are all style.
// Anything else that differs is sent back.

/** The same text with className and style values blanked, so only those may differ. */
export function stripStyle(text: string): string {
  return text
    .replace(/className\s*=\s*(?:"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})/g, 'className=""')
    .replace(/\bstyle\s*=\s*\{\{(?:[^{}]|\{[^{}]*\})*\}\}/g, 'style={{}}');
}

/** Null when `after` differs from `before` only in styling. A reason otherwise. */
export function styleProblems(path: string, before: string, after: string): string | null {
  if (path.endsWith('.css') || path.endsWith('.scss')) return null;
  if (stripStyle(before) === stripStyle(after)) return null;
  return `${path} changed more than class names and style values`;
}
