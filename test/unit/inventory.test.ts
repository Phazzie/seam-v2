import { describe, expect, test } from 'vitest';
import { approveCore } from '../../src/cli/approve.ts';
import { loadPending } from '../../src/cli/pending.ts';
import { surveyGaps } from '../../src/pipeline/survey.ts';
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
