// Migration 0054: version 1 themes become the version 2 `general` preset,
// keeping the store's logo and favicon (theme-replacement-plan §10 step 1.8).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, ownerUrl, TENANT_A } from './helpers';

const migration = readFileSync(new URL('../migrations/0054_theme_v2.sql', import.meta.url), 'utf8');
const LOGO = '0b5e2a52-62f5-4b8a-9f61-0d1d8b0e3a11';
const FAVICON = '5d8a4c1e-2f6b-4e0a-8c3d-7a9b1e2f4c60';

/** A version 1 theme as the old presets saved it, trimmed to what the migration reads. */
const v1 = (preset: string) => ({
  version: 1,
  name: 'classic',
  preset,
  tokens: {
    colors: { primary: '#1f6f43', onPrimary: '#ffffff' },
    font: 'hind-siliguri',
    radius: 'small',
    logoMediaId: LOGO,
    faviconMediaId: FAVICON,
    card: { imageRatio: '3:4', showCompareAt: true, showBrand: false },
  },
  sections: [{ type: 'hero', id: 'hero1', size: 'large', slides: [] }],
  pages: { product: { showRelated: true, specifications: 'table' } },
});

interface Saved {
  version: number;
  preset: string;
  tokens: Record<string, unknown>;
  announcement: unknown;
  sections: { type: string }[];
  pages: { product: { banner: unknown } };
}
type Settings = { theme?: Saved; themeDraft?: Saved };

let owner: Awaited<ReturnType<typeof connect>>;
beforeAll(async () => {
  owner = await connect(ownerUrl);
});
afterAll(async () => {
  await owner.end();
});

/** Runs the migration on TENANT_A's settings in a transaction that is rolled back. */
async function migrate(settings: Record<string, unknown>) {
  await owner.query('begin');
  try {
    await owner.query(
      `update platform.tenants set settings = settings || $2::jsonb where id = $1`,
      [TENANT_A, JSON.stringify(settings)],
    );
    await owner.query(migration);
    const { rows } = await owner.query<{ settings: Settings }>(
      'select settings from platform.tenants where id = $1',
      [TENANT_A],
    );
    return rows[0]?.settings ?? {};
  } finally {
    await owner.query('rollback');
  }
}

describe('migration 0054: theme version 2', () => {
  for (const preset of ['general', 'fashion', 'grocery']) {
    it(`replaces a theme saved from the ${preset} preset, keeping the logo and favicon`, async () => {
      const after = await migrate({ theme: v1(preset), themeDraft: v1(preset) });
      for (const key of ['theme', 'themeDraft'] as const) {
        const theme = after[key] as Saved;
        expect(theme.version).toBe(2);
        expect(theme.preset).toBe('general');
        expect(theme.tokens).toEqual({
          primary: '#0068e1',
          font: 'poppins',
          logoMediaId: LOGO,
          faviconMediaId: FAVICON,
        });
        expect(theme.announcement).toBeNull();
        expect(theme.sections.map((s) => s.type)).toEqual([
          'slider',
          'features',
          'featured_categories',
          'banners',
          'product_tabs',
          'top_brands',
          'banners',
          'product_grid',
          'banners',
          'product_tabs',
          'banners',
        ]);
        expect(theme.pages.product.banner).toBeNull();
      }
    });
  }

  it('leaves a store with no saved theme without one', async () => {
    const before = await migrate({});
    expect(before.theme).toBeUndefined();
    expect(before.themeDraft).toBeUndefined();
  });

  it('replaces only the draft when nothing was published', async () => {
    const after = await migrate({
      themeDraft: { ...v1('fashion'), tokens: { ...v1('fashion').tokens, logoMediaId: null } },
    });
    expect(after.theme).toBeUndefined();
    expect(after.themeDraft?.version).toBe(2);
    expect(after.themeDraft?.tokens.logoMediaId).toBeNull();
    expect(after.themeDraft?.tokens.faviconMediaId).toBe(FAVICON);
  });

  it('leaves a version 2 theme as it is', async () => {
    const v2 = { version: 2, name: 'classic', preset: 'general', tokens: { primary: '#123456' } };
    const after = await migrate({ theme: v2, themeDraft: v2 });
    expect(after.theme).toEqual(v2);
    expect(after.themeDraft).toEqual(v2);
  });
});
