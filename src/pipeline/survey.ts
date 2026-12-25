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
  if (/\.(?:test|spec|stories)\.[cm]?[jt]sx?$/.test(file)) return false;
  if (/(?:^|\/)src\/(?:(?:index|main|App)|(?:components\/phases|services|state|ui|core)\/.+)\.[jt]sx?$/.test(file)) return true;

  // A session owner may never render a route of its own.
  if (/(?:^|\/)src\/(?:contexts?|providers)\/(?:[^/]+\/)*[^/]*(?:Context|Provider)\.[jt]sx?$/.test(file)) return true;

  // Allow standalone APIs and workspace API directories, but keep helpers
  // under src/lib/api/ or api/_lib/ on the manual review list.
  const api = /(?:^|\/)api\/(?!_).+\.[cm]?[jt]s$/.exec(file);
  if (!api) return false;
  const root = file.slice(0, api.index);
  return !root.includes('/') || /(?:^|\/)(?:apps|packages|sites|services)\/[^/]+(?:\/src)?$/.test(root);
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

// Request gates can decide who reaches a page. Only require a proxy or
// middleware beside its own app/ or pages/ router, never from a sibling app.
function isRequestGate(file: string, routes: readonly string[]): boolean {
  if (!/(?:^|\/)(?:middleware|proxy)\.[jt]s$/.test(file)) return false;
  const root = file.slice(0, file.lastIndexOf('/') + 1);
  return routes.some(route => route.startsWith(root + 'app/') || route.startsWith(root + 'pages/'));
}

/** Source entry points, with a consistent separator for the inventory. */
export function routeFiles(files: readonly string[]): string[] {
  const sources = files.map(file => file.replace(/\\/g, '/')).filter(file => !/\.d\.[cm]?ts$/.test(file));
  const nextRoutes = sources.filter(file => APP.test(file) || PAGES.test(file));
  return sources.filter(file =>
    APP.test(file) || PAGES.test(file) || isRequestGate(file, nextRoutes) || isKitEntry(file) || isSpaEntry(file));
}

/** Only a unique App Router page can use a bare folder description at feature approval. */
export function surveyGaps(inventory: string, files: readonly string[]): string[] {
  const text = inventory.replace(/\\/g, '/');
  const routes = routeFiles(files);
  const folder = (file: string) => file.split('/').at(-2) ?? '';
  const counts = new Map<string, number>();
  for (const file of routes) counts.set(folder(file), (counts.get(folder(file)) ?? 0) + 1);
  const lower = text.toLowerCase();
  return routes.filter(file => {
    if (mentionsPath(text, file)) return false;
    if (!/\/page\.[jt]sx?$/.test(file) || PAGES.test(file) || isSpaEntry(file)) return true;
    const name = folder(file);
    return !/^[\w-]+$/.test(name) || name === 'app' || counts.get(name) !== 1 || !mentionsPath(lower, name.toLowerCase());
  });
}
