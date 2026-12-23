// Existing apps can mix Next.js App Router screens with Pages Router API endpoints.
const APP = /(?:^|\/)(?:page|route|layout)\.[jt]sx?$/;
const PAGES = /(?:^|\/)pages\/.+\.[jt]sx?$/;

// Conventional SvelteKit routes, including route groups and layout resets.
const KIT_ROUTE = /(?:^|\/)routes\/(?:[^/]+\/)*\+(?:(?:page|layout)(?:@[^/]*)?\.svelte|error\.svelte|(?:(?:page|layout)(?:\.server)?|server)\.[jt]s)$/;
const KIT_HOOK = /(?:^|\/)src\/hooks(?:\.(?:client|server))?\.[jt]s$/;

function isKitEntry(file: string): boolean {
  return KIT_ROUTE.test(file) || KIT_HOOK.test(file);
}

// React SPAs can hide many screens behind one mount point. Include their named
// phase components, service boundaries and state machines alongside API handlers.
function isSpaEntry(file: string): boolean {
  if (/\.(?:test|spec|stories)\.[jt]sx?$/.test(file)) return false;
  return /(?:^|\/)src\/(?:(?:index|main|App)|(?:components\/phases|services|state|ui|core)\/.+)\.[jt]sx?$/.test(file) ||
    /^(?:[^/]+\/)?api\/(?!_)[\w./[\]-]+\.[jt]s$/.test(file);
}

/** A path in prose, a markdown list or a code span must name the whole file. */
export function mentionsPath(text: string, file: string): boolean {
  let offset = text.indexOf(file);
  while (offset !== -1) {
    const before = text[offset - 1] ?? '';
    const after = text.slice(offset + file.length, offset + file.length + 2);
    if (!/[\w./-]/.test(before) && !/^(?:[\w/-]|\.\w)/.test(after)) return true;
    offset = text.indexOf(file, offset + 1);
  }
  return false;
}

/** Source entry points, with a consistent separator for the inventory. */
export function routeFiles(files: readonly string[]): string[] {
  return files.map(file => file.replace(/\\/g, '/')).filter(file =>
    !file.endsWith('.d.ts') && (APP.test(file) || PAGES.test(file) || isKitEntry(file) || isSpaEntry(file)));
}

/** Existing screen descriptions can still name a unique folder. Pages routes need the actual path. */
export function surveyGaps(inventory: string, files: readonly string[]): string[] {
  const text = inventory.replace(/\\/g, '/');
  const routes = routeFiles(files);
  const folder = (file: string) => file.split('/').at(-2) ?? '';
  const counts = new Map<string, number>();
  for (const file of routes) counts.set(folder(file), (counts.get(folder(file)) ?? 0) + 1);
  const words = new Set(text.toLowerCase().split(/[^a-z0-9_-]+/));
  return routes.filter(file => {
    if (isKitEntry(file) || isSpaEntry(file)) return !mentionsPath(text, file);
    if (text.includes(file)) return false;
    const name = folder(file);
    return PAGES.test(file) || !name || name === 'app' || counts.get(name) !== 1 || !words.has(name.toLowerCase());
  });
}
