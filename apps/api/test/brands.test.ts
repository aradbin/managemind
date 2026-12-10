// Brand pages and comparing (theme-replacement-plan D4, D5): each brand
// label gets a slug, kept while the label stays and left as a redirect when
// it changes; /brands lists brands with active products and their logos;
// /brands/{slug} is a listing; /compare answers cards with specifications.
import {
  type Actor,
  createAttribute,
  createProduct,
  createTenant,
  getAttribute,
  listAttributes,
  setAttributeValues,
  systemActor,
  type TenantTx,
  withTenant,
} from '@managemind/core';
import { connect } from '@managemind/db/testing';
import { permissionsOf } from '@managemind/shared';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { appUrl, makeCtx, makeEnv } from './support';

// biome-ignore lint/suspicious/noExplicitAny: response bodies; the assertions check their shape
type Json = any;

const env = makeEnv();
let app: pg.Client;
beforeAll(async () => {
  app = await connect(appUrl);
});
afterAll(() => app.end());

let seq = 0;
async function store() {
  const slug = `b${Date.now().toString(36)}${seq++}`;
  const { id } = await createTenant(app, systemActor, {
    slug,
    name: `Store ${slug}`,
    defaultLocale: 'en',
    owner: { email: `${slug}@example.test`, name: 'Owner' },
  });
  const actor: Actor = {
    kind: 'user',
    userId: '0199d000-0000-7000-8000-0000000000ae',
    platformRole: null,
    permissions: permissionsOf('owner'),
    tenantId: id,
    storeRole: 'owner',
  };
  const run = <T>(fn: (tx: TenantTx) => Promise<T>) => withTenant(app, id, fn);
  return { host: `${slug}.${env.STORE_DOMAIN}`, actor, run };
}

async function get(path: string, host: string) {
  const res = await createApp().request(
    path,
    { headers: { 'x-forwarded-host': host } },
    env,
    makeCtx(),
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as Json };
}

describe('brands', () => {
  let s: Awaited<ReturnType<typeof store>>;
  let brandId: string;
  let values: { id: string; slug: Record<string, string> }[];
  let product: string;

  beforeAll(async () => {
    s = await store();
    const brand = (await s.run((tx) => listAttributes(tx, s.actor))).find((a) => a.key === 'brand');
    brandId = brand?.id as string;
    const set = await s.run((tx) =>
      setAttributeValues(tx, s.actor, brandId, [
        { label: { en: 'Aarong', bn: 'আড়ং' } },
        { label: { en: 'Pran Foods' } },
        { label: { en: 'Unused' } },
      ]),
    );
    values = set.values;
    const made = await s.run((tx) =>
      createProduct(tx, s.actor, {
        status: 'active',
        translations: { en: { title: 'Jamdani saree' } },
        variant: { price: 250_000 },
        attributes: [{ type: 'choice', attributeId: brandId, valueIds: [values[0]?.id as string] }],
      }),
    );
    product = made.id;
    await s.run((tx) =>
      createProduct(tx, s.actor, {
        status: 'active',
        translations: { en: { title: 'Mango juice' } },
        variant: { price: 5_000 },
        attributes: [{ type: 'choice', attributeId: brandId, valueIds: [values[1]?.id as string] }],
      }),
    );
  });

  it('gives each brand label a slug', () => {
    expect(values.map((v) => v.slug)).toEqual([
      { en: 'aarong', bn: 'আড়ং' },
      { en: 'pran-foods' },
      { en: 'unused' },
    ]);
  });

  it('lists brands with active products', async () => {
    const { status, body } = await get('/v1/store/pages/brands?locale=en', s.host);
    expect(status).toBe(200);
    expect(body.page.map((b: Json) => b.slug)).toEqual(['aarong', 'pran-foods']);
  });

  it('lists a brand’s products, in either language', async () => {
    const en = await get('/v1/store/pages/brands/aarong?locale=en', s.host);
    expect(en.body.page.entity.name).toBe('Aarong');
    expect(en.body.page.listing.items.map((c: Json) => c.title)).toEqual(['Jamdani saree']);
    const bn = await get(`/v1/store/pages/brands/${encodeURIComponent('আড়ং')}?locale=bn`, s.host);
    expect(bn.body.page.entity.name).toBe('আড়ং');
    expect((await get('/v1/store/pages/brands/unused?locale=en', s.host)).status).toBe(404);
    const listing = await get('/v1/store/listings/brand?slug=pran-foods&locale=en', s.host);
    expect(listing.body.listing.items).toHaveLength(1);
  });

  it('keeps a slug while the label stays, and redirects from an old one', async () => {
    const before = await s.run((tx) => getAttribute(tx, s.actor, brandId));
    await s.run((tx) =>
      setAttributeValues(
        tx,
        s.actor,
        brandId,
        before.values.map((v) =>
          v.label.en === 'Pran Foods'
            ? { id: v.id, label: { en: 'Pran' } }
            : { id: v.id, label: v.label },
        ),
      ),
    );
    const after = await s.run((tx) => getAttribute(tx, s.actor, brandId));
    expect(after.values.map((v) => v.slug.en)).toEqual(['aarong', 'pran', 'unused']);
    const old = await get('/v1/store/pages/brands/pran-foods?locale=en', s.host);
    expect(old.body.redirect).toBe('pran');
  });

  it('takes a logo for brands only', async () => {
    const other = await s.run((tx) =>
      createAttribute(tx, s.actor, {
        key: 'fabric',
        type: 'choice',
        translations: { en: { name: 'Fabric' } },
      }),
    );
    await expect(
      s.run((tx) =>
        setAttributeValues(tx, s.actor, other.id, [
          { label: { en: 'Cotton' }, mediaId: '0199d000-0000-7000-8000-000000000001' },
        ]),
      ),
    ).rejects.toThrow();
  });

  it('answers the compared products with their specifications', async () => {
    const ids = [product, '0199d000-0000-7000-8000-000000000009', 'not-an-id'].join(',');
    const { status, body } = await get(`/v1/store/compare?ids=${ids}&locale=en`, s.host);
    expect(status).toBe(200);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].card.title).toBe('Jamdani saree');
    expect(Array.isArray(body.items[0].specifications)).toBe(true);
  });
});
