import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { approveCore } from '../../src/cli/approve.ts';
import { draftReport } from '../../src/cli/draft.ts';
import { loadPending } from '../../src/cli/pending.ts';
import { routeFiles, surveyGaps } from '../../src/pipeline/survey.ts';
import { appIn, requested } from '../helpers/approving.ts';
import { ctxOf } from '../helpers/tamper.ts';

describe('existing app inventory', () => {
  test('a page cannot account for a layout or the API files beside it', () => {
    const routes = ['app/page.tsx', 'app/layout.tsx', 'src/pages/api/auth/[...auth].ts', 'src/pages/api/reading.ts'];
    expect(surveyGaps('App with app/page.tsx and an API', routes)).toEqual(routes.slice(1));
    expect(surveyGaps(routes.join('\n'), routes.map(path => path.replaceAll('/', '\\')))).toEqual([]);
    expect(surveyGaps('billing', ['app/billing/page.tsx', 'app/admin/billing/page.tsx'])).toHaveLength(2);
    expect(surveyGaps('preorders', ['app/orders/page.tsx'])).toHaveLength(1);
  });

  test('only a unique page may use a bare folder description, never a partial path', () => {
    const page = 'app/orders/page.tsx';
    const endpoint = 'src/pages/api/orders.ts';
    expect(surveyGaps('Orders screen', [page])).toEqual([]);
    expect(surveyGaps('orders', ['app/orders/route.ts'])).toEqual(['app/orders/route.ts']);
    expect(surveyGaps('orders', ['app/orders/layout.tsx'])).toEqual(['app/orders/layout.tsx']);
    for (const path of [page, endpoint]) {
      expect(surveyGaps('other/' + path, [path])).toEqual([path]);
      expect(surveyGaps(path + '.bak', [path])).toEqual([path]);
      expect(surveyGaps('See `' + path + '`.', [path])).toEqual([]);
    }
    expect(surveyGaps('app/orders/README.md', [page])).toEqual([page]);
  });

  test('a nested app route and its request gate have separate inventory obligations', async () => {
    const app = await appIn('setup');
    app.writeRaw('.seam/env.json', JSON.stringify({ dataDir: app.dataDir, appRoot: 'new', legacyRoot: 'old' }));
    const page = 'apps/web/src/app/dashboard/page.tsx';
    const gate = 'apps/web/src/proxy.ts';
    const api = 'apps/web/api/rooms/[id]/close.ts';
    const helpers = ['apps/web/api/_lib/room.ts', 'apps/web/api/close.test.ts',
      'apps/web/src/lib/api/client.ts', 'apps/tools/src/proxy.ts'];
    for (const file of [page, ...helpers]) app.writeRaw('old/' + file, 'export {};');
    app.writeRaw('plan/inventory.md', '- ' + page);
    const code = requested(app, 'features');
    for (const file of [gate, api]) app.writeRaw('old/' + file, 'export {};');
    expect(approveCore({ typed: code }, ctxOf(app))).toMatchObject({ ok: false });
    expect(() => requested(app, 'features')).toThrow(/proxy\.ts/);
    expect(() => requested(app, 'features')).toThrow(/close\.ts/);
    expect(draftReport(join(app.root, 'old'), 'survey')).toMatchObject({
      entryPoints: [page, gate, api].sort(), reviewManually: helpers.sort(),
    });
    app.writeRaw('plan/inventory.md', [page, gate, api].map(path => '- ' + path).join('\n'));
    expect(() => requested(app, 'features')).not.toThrow();
  });

  test('Next request gates are required only alongside a router in the same project', () => {
    const entries = ['middleware.js', 'pages/index.jsx', 'web/src/middleware.ts', 'web/src/app/(protected)/app/page.tsx',
      'api/services/rooms/update.ts', 'packages/admin/api/update.mjs', 'packages/admin/src/proxy.js', 'packages/admin/src/pages/home.tsx'];
    const helpers = ['lib/middleware.ts', 'web/src/utils/proxy.ts', 'packages/admin/api/_lib/schema.ts',
      'packages/admin/api/update.spec.mjs', 'packages/admin/api/schema.d.mts'];
    const files = [...entries, ...helpers].map(name => name.replaceAll('/', '\\'));
    expect(routeFiles(files)).toEqual(entries);
    expect(surveyGaps(entries.join('\n'), files)).toEqual([]);
  });

  test('SvelteKit needs distinct paths for screens, loaders, endpoints and request hooks', () => {
    const entries = [
      'src/hooks.server.ts', 'src/hooks.js', 'src/hooks.client.js',
      'src/routes/+layout.svelte', 'src/routes/+layout.server.js', 'src/routes/+layout.ts',
      'src/routes/+error.svelte', 'src/routes/+page.svelte', 'src/routes/+page.server.ts',
      'src/routes/(private)/meeting/[id]/+page.ts', 'src/routes/(private)/meeting/[id]/+page@.svelte',
      'src/routes/(private)/meeting/[id]/+layout@(private).svelte',
      'src/routes/meeting/[id]/share/+server.ts', 'app/src/routes/auth/callback/+server.js',
    ];
    const unrelated = ['src/routes/page.svelte.spec.ts', 'src/routes/+page.d.ts',
      'src/lib/+server.ts', 'src/routes/Card.svelte', 'test/hooks.server.ts'];
    expect(routeFiles([...entries, ...unrelated])).toEqual(entries);
    expect(surveyGaps('share callback hooks routes meeting', entries)).toEqual(entries);
    expect(surveyGaps(entries.join('\n'), entries.map(path => path.replaceAll('/', '\\')))).toEqual([]);
    expect(surveyGaps('other/src/routes/+page.svelte', ['src/routes/+page.svelte'])).toHaveLength(1);
    expect(surveyGaps('src/routes/+page.svelte.bak', ['src/routes/+page.svelte'])).toHaveLength(1);
  });

  test('a new SvelteKit endpoint blocks approval even when its page was inventoried', async () => {
    const app = await appIn('setup');
    app.writeRaw('.seam/env.json', JSON.stringify({ dataDir: app.dataDir, appRoot: 'new', legacyRoot: '.' }));
    for (const path of ['src', '.svelte-kit/types/src', 'new/src']) {
      app.writeRaw(path + '/routes/meeting/[id]/+page.svelte', '<main>Room</main>');
    }
    app.writeRaw('plan/inventory.md', 'Keep `src/routes/meeting/[id]/+page.svelte`.');
    const code = requested(app, 'features');
    app.writeRaw('src/routes/meeting/[id]/share/+server.ts', 'export const POST = () => {};');
    expect(approveCore({ typed: code }, ctxOf(app))).toMatchObject({ ok: false });
    expect(() => requested(app, 'features')).toThrow(/share\/\+server\.ts/);
  });

  test('only the legacy tree is surveyed and a changed inventory requires fresh approval', async () => {
    const app = await appIn('setup');
    app.writeRaw('.seam/env.json', JSON.stringify({ dataDir: app.dataDir, appRoot: 'new', legacyRoot: '.' }));
    app.writeRaw('src/pages/api/reading.ts', 'export default function reading() {}');
    for (const path of ['new', '.next', 'dist']) app.writeRaw(path + '/app/page.tsx', 'export default function home() {}');
    expect(() => requested(app, 'features')).toThrow(/inventory.md/);
    app.writeRaw('plan/inventory.md', 'The front page.');
    expect(() => requested(app, 'features')).toThrow(/reading.ts/);
    app.writeRaw('plan/inventory.md', 'src/pages/api/reading.ts draws cards.');
    const code = requested(app, 'features');
    expect(loadPending(app.root)?.summary).toContain('draws cards');
    app.writeRaw('plan/inventory.md', 'src/pages/api/reading.ts saves ratings.');
    expect(approveCore({ typed: code }, ctxOf(app))).toMatchObject({ ok: false });
    const again = requested(app, 'features');
    app.writeRaw('src/pages/api/extra.ts', 'export default function extra() {}');
    expect(approveCore({ typed: again }, ctxOf(app))).toMatchObject({ ok: false });
  });
});

test('a React mount cannot stand in for an omitted phase, API or synchronization service', async () => {
  const { rebuildIssues } = await import('../../src/cli/inventory.ts');
  const app = await appIn('tests');
  const entries = ['src/index.tsx','src/components/phases/PhaseSteelman.tsx','src/services/DataService.ts',
    'src/state/problemMachine.ts','seam-app/api/wombat.ts','seam-app/src/ui/Desks.tsx'];
  for (const key of [...entries,'src/services/ai.test.ts','seam-app/api/_lib/prompts.ts']) app.writeRaw('original/' + key, 'export {};');
  const ctx = { ...ctxOf(app), legacyRoot: 'original' };
  app.writeRaw('plan/FEATURES.md','- P-pricing-1 handles a price.');
  app.writeRaw('plan/inventory.md',entries.join('\n'));
  expect(rebuildIssues(ctx)).toEqual([expect.stringContaining("inventory bullets")]);
  app.writeRaw("plan/inventory.md","- src/index.tsx P-pricing-1");
  expect(rebuildIssues(ctx)).toHaveLength(entries.length - 1);
  app.writeRaw('plan/inventory.md',entries.map(key => '- ' + key + ' P-pricing-1').join('\n'));
  expect(rebuildIssues(ctx)).toEqual([]);
  const { showFreezePage } = await import('../../src/cli/pipeplan.ts');
  const page = showFreezePage(ctx);
  expect(page).toContain('Review unmapped source files (2)');
  expect(page).toContain('seam-app/api/_lib/prompts.ts');
  expect(page).toContain('Promises without source links (2)');
  expect(page).toContain('Original tests awaiting review (1)');
  const strict = { ...ctx, plan: { ...ctx.plan!, behaviorReview: {
    version: 1 as const, items: ['P-pricing-1', 'P-pricing-2', 'P-greeting-1'].map(promise => ({
      promise, source: entries[0], action: 'Sign in', outcome: 'Show price', failure: 'Hide history', test: 'Reload',
    })), exclusions: [] as { source: string, reason: string }[],
  } } };
  app.writeRaw('plan/FEATURES.md', '- P-pricing-1 P-pricing-2 P-greeting-1 display');
  app.writeRaw('plan/inventory.md', entries.map(key => '- ' + key + ' P-pricing-1 P-pricing-2 P-greeting-1').join('\n'));
  expect(rebuildIssues(strict)).toEqual([expect.stringContaining('src/services/ai.test.ts')]);
  strict.plan.behaviorReview.exclusions.push({ source: 'src/services/ai.test.ts', reason: 'Demo fixture' });
  expect(rebuildIssues(strict)).toEqual([]);
  expect(showFreezePage(strict)).toContain('Demo fixture');
  expect(showFreezePage(strict)).toContain('Hide history');
  app.writeRaw('original/src/services/new.ts','export {};');
  expect(rebuildIssues(ctx).join(' ')).toContain('new.ts');
});

test('a new app cannot claim coverage for an absent, empty or prose-only feature list', async () => {
  const { checkPlan, showFreezePage } = await import('../../src/cli/pipeplan.ts');
  const { requestApproval } = await import('../../src/cli/request.ts');
  const app = await appIn('tests');
  rmSync(app.abs('plan/FEATURES.md'));
  expect(() => requestApproval(ctxOf(app), 'freeze')).toThrow(/FEATURES.md is missing/);
  for (const value of ['', '# Prices\nAdd two prices.', '- P-removed-1 Price']) {
    app.writeRaw('plan/FEATURES.md', value);
    const ctx = ctxOf(app);
    expect(() => checkPlan(ctx)).toThrow(/feature bullets|no such promise/i);
    expect(showFreezePage(ctx)).not.toContain('Every feature line has a promise.');
    expect(() => requestApproval(ctx, 'freeze')).toThrow(/feature bullets|no such promise/i);
    expect(loadPending(app.root)).toBeNull();
  }
});

test('session contexts and providers are inventoried independently of the visible UI', () => {
  const entries = ['src/context/AppContext.tsx', 'apps/web/src/contexts/SessionContext.ts', 'src/providers/AuthProvider.jsx'];
  expect(routeFiles([...entries, 'src/context/AppContext.test.tsx', 'src/context/types.ts', 'src/providers/Chart.stories.tsx'])).toEqual(entries);
  expect(surveyGaps('src/App.tsx', entries)).toEqual(entries);
});

test('omitting the legacy root cannot hide an inventory from guarded planning or approval', async () => {
  const { checkPlan } = await import('../../src/cli/pipeplan.ts');
  const { requestApproval } = await import('../../src/cli/request.ts');
  const app = await appIn('tests');
  app.writeRaw('legacy/src/App.tsx', 'export {};');
  const check = () => checkPlan(ctxOf(app));
  expect(check).toThrow(/legacyRoot/);
  app.writeRaw('plan/inventory.md', '- src/App.tsx P-removed-1');
  expect(() => requestApproval(ctxOf(app), 'freeze')).toThrow(/legacyRoot/);
  app.writeRaw('.seam/env.json', JSON.stringify({ dataDir: app.dataDir, legacyRoot: 'legacy' }));
  expect(check).toThrow(/P-removed-1.*no such promise/);
  app.writeRaw('plan/inventory.md', '- src/App.tsx P-pricing-1');
  expect(check).not.toThrow();
});
