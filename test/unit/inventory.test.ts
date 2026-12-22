import { describe, expect, test } from 'vitest';
import { approveCore } from '../../src/cli/approve.ts';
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
