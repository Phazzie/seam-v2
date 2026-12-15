// The survey check: routes and entry files of the old app that the inventory never mentions.
// The caller lists the old app's files, so this does not walk a disk.

const ROUTE = /(?:^|\/)(?:page|route|layout)\.(?:tsx|ts|jsx|js)$/;

/** Files that look like screens or routes. */
export function routeFiles(files: readonly string[]): string[] {
  return files.map((file) => file.replace(/\\/g, '/')).filter((file) => ROUTE.test(file));
}

/**
 * Route files whose last directory name is not mentioned in the inventory. `page.tsx` itself is
 * not the name; the folder it sits in is (`orders/page.tsx` is covered by the word orders).
 */
export function surveyGaps(inventory: string, files: readonly string[]): string[] {
  const lower = inventory.toLowerCase();
  return routeFiles(files).filter((file) => {
    const parts = file.split('/');
    const folder = parts.length > 1 ? parts[parts.length - 2] : parts[0];
    return folder !== undefined && folder.length > 0 && !lower.includes(folder.toLowerCase());
  });
}
