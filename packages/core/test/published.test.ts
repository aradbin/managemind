// The storefront's catalog reads (phase-3-plan §3.5, §3.7, §9): published
// only, slugs and redirects, filters and facets, price sort, search with
// Bangla spelling variants, and the availability event.
import { permissionsOf } from '@managemind/shared';
import { type ListingQuery, parseListingQuery } from '@managemind/shared/storefront/listing';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Actor,
  addToCart,
  archiveProduct,
  brandAttributeId,
  bulkUpdateVariants,
  cancelOrder,
  categoriesPage,
  createCategory,
  createCollection,
  createProduct,
  createTenant,
  crossSellProducts,
  didYouMean,
  type Lang,
  listPublishedProducts,
  placeOrder,
  publishedCategoryBySlug,
  publishedCollectionBySlug,
  publishedProduct,
  publishedProductBySlug,
  receive,
  relatedProducts,
  sell,
  setAttributeValues,
  setCartArea,
  setCollectionProducts,
  setProductOptions,
  shopperActor,
  storeCategories,
  systemActor,
  type TenantTx,
  updateAttribute,
  updateCategory,
  updateProduct,
  updateVariant,
  upSellProducts,
  withTenant,
} from '../src';
import { connectApp } from './setup';

let app: pg.Client;
let store: string;
let owner: Actor;
const en: Lang = { locale: 'en', fallback: 'bn' };
const bn: Lang = { locale: 'bn', fallback: 'bn' };

beforeAll(async () => {
  app = await connectApp();
  const slug = `pub${Date.now().toString(36)}`;
  store = (
    await createTenant(app, systemActor, {
      slug,
      name: 'Published test',
      defaultLocale: 'bn',
      owner: { email: `${slug}@example.test`, name: 'Owner' },
    })
  ).id;
  owner = {
    kind: 'user',
    userId: '0199d000-0000-7000-8000-0000000000ab',
    platformRole: null,
    permissions: permissionsOf('owner'),
    tenantId: store,
    storeRole: 'owner',
  };
});
afterAll(() => app.end());

const run = <T>(fn: (tx: TenantTx) => Promise<T>) => withTenant(app, store, fn);
const query = (qs = '', kind: 'category' | 'collection' | 'search' = 'category'): ListingQuery =>
  parseListingQuery(new URLSearchParams(qs), kind);

let n = 0;
const product = (
  bnTitle: string,
  extra: { translations?: object } & Record<string, unknown> = {},
  price = 100_000,
  status: 'active' | 'draft' = 'active',
) => {
  const { translations, ...rest } = extra;
  return run((tx) =>
    createProduct(tx, owner, {
      status,
      translations: { bn: { title: bnTitle, slug: `p-${Date.now()}-${n++}` }, ...translations },
      variant: { price, sku: `SKU-${Date.now()}-${n++}` },
      ...rest,
    }),
  );
};

describe('published products', () => {
  it('finds active products by slug, in either language, never drafts or archived ones', async () => {
    const shirt = await product('শার্ট', {
      translations: { en: { title: 'Shirt', slug: 'shirt-pub' } },
    });
    const draft = await product('খসড়া', {}, 100_000, 'draft');
    const bnSlug = shirt.translations.bn?.slug as string;

    const byBn = await run((tx) => publishedProductBySlug(tx, bn, bnSlug));
    expect(byBn && 'found' in byBn && byBn.found.title).toBe('শার্ট');
    const byEn = await run((tx) => publishedProductBySlug(tx, en, 'shirt-pub'));
    expect(byEn && 'found' in byEn && byEn.found).toMatchObject({
      title: 'Shirt',
      slugs: { bn: bnSlug, en: 'shirt-pub' },
    });
    // The default language's slug under the other language redirects to that language's own.
    const fallback = await run((tx) => publishedProductBySlug(tx, en, bnSlug));
    expect(fallback).toEqual({ redirect: 'shirt-pub' });

    expect(
      await run((tx) => publishedProductBySlug(tx, bn, draft.translations.bn?.slug as string)),
    ).toBeNull();
    await run((tx) => archiveProduct(tx, owner, shirt.id));
    expect(await run((tx) => publishedProductBySlug(tx, bn, bnSlug))).toBeNull();
  });

  it('redirects an old slug to the current one', async () => {
    const p = await product('পাঞ্জাবি');
    const old = p.translations.bn?.slug as string;
    await run((tx) =>
      updateProduct(tx, owner, p.id, {
        translations: { bn: { title: 'পাঞ্জাবি', slug: `panjabi-${n++}` } },
      }),
    );
    const hit = await run((tx) => publishedProductBySlug(tx, bn, old));
    expect(hit).toEqual({ redirect: expect.stringMatching(/^panjabi-/) });
  });

  it('shows variants as available or not, with no stock counts or costs', async () => {
    const p = await product('জুতা');
    const variant = p.variants[0]?.id as string;
    await run((tx) => updateVariant(tx, owner, variant, { costPrice: 50_000 }));
    let page = await run((tx) => publishedProduct(tx, bn, p.id));
    expect(page?.variants[0]).toEqual({
      id: variant,
      optionValueIds: [],
      sku: expect.any(String),
      price: 100_000,
      compareAtPrice: null,
      available: false,
      imageMediaId: null,
    });
    await run((tx) => receive(tx, owner, { variantId: variant, quantity: 2, reason: 'received' }));
    page = await run((tx) => publishedProduct(tx, bn, p.id));
    expect(page?.variants[0]?.available).toBe(true);
    expect(JSON.stringify(page)).not.toContain('50000');
  });
});

describe('price range', () => {
  it('keeps price_min and price_max through variant edits, options and bulk edits', async () => {
    const p = await product('শাড়ি দাম', {}, 200_000);
    const range = async () => {
      const { rows } = await app.query<{ price_min: string; price_max: string }>(
        'select price_min, price_max from store.products where id = $1',
        [p.id],
      );
      return rows[0];
    };
    // The app role reads through RLS only inside a tenant transaction.
    const read = () => run(async () => range());
    expect(await read()).toEqual({ price_min: '200000', price_max: '200000' });

    const withOptions = await run((tx) =>
      setProductOptions(tx, owner, p.id, [
        { name: { bn: 'সাইজ' }, values: [{ label: { bn: 'S' } }, { label: { bn: 'L' } }] },
      ]),
    );
    const [s, l] = withOptions.variants.map((v) => v.id) as [string, string];
    await run((tx) => updateVariant(tx, owner, l, { price: 300_000 }));
    expect(await read()).toEqual({ price_min: '200000', price_max: '300000' });
    await run((tx) => bulkUpdateVariants(tx, owner, [{ id: s, price: 150_000 }]));
    expect(await read()).toEqual({ price_min: '150000', price_max: '300000' });
  });
});

describe('listings', () => {
  let category: string;
  let red: string;
  let cheap: string;
  let dear: string;
  let middle: string;

  beforeAll(async () => {
    category = (
      await run((tx) =>
        createCategory(tx, owner, { translations: { bn: { name: 'পোশাক', slug: `cloth-${n++}` } } }),
      )
    ).id;
    const brand = await run((tx) => brandAttributeId(tx));
    await run((tx) => updateAttribute(tx, owner, brand, { filterable: true }));
    const values = await run((tx) =>
      setAttributeValues(tx, owner, brand, [
        { label: { bn: 'আড়ং', en: 'Aarong' } },
        { label: { bn: 'ইয়েলো', en: 'Yellow' } },
      ]),
    );
    const [aarong, yellow] = values.values.map((v) => v.id) as [string, string];
    const make = async (title: string, price: number, brandValue: string, colour: string) => {
      const p = await product(
        title,
        {
          categoryIds: [category],
          attributes: [{ type: 'choice', attributeId: brand, valueIds: [brandValue] }],
        },
        price,
      );
      const withOptions = await run((tx) =>
        setProductOptions(tx, owner, p.id, [
          { name: { bn: 'রং', en: 'Colour' }, values: [{ label: { bn: colour } }] },
        ]),
      );
      await run((tx) =>
        updateVariant(tx, owner, withOptions.variants[0]?.id as string, {
          price,
          trackInventory: false,
        }),
      );
      return p.id;
    };
    cheap = await make('সস্তা জামা', 50_000, aarong, 'লাল');
    middle = await make('মাঝারি জামা', 100_000, yellow, 'নীল');
    dear = await make('দামি জামা', 300_000, aarong, 'লাল');
    red = 'লাল';
    // A draft in the category never shows.
    await product('খসড়া জামা', { categoryIds: [category] }, 10_000, 'draft');
  });

  const list = (qs = '', scope = { type: 'category' as const, categoryId: category }) =>
    run((tx) => listPublishedProducts(tx, bn, scope, query(qs)));

  it('lists active products with a total and pages', async () => {
    const page = await list();
    expect(page.items.map((i) => i.id).sort()).toEqual([cheap, middle, dear].sort());
    expect(page).toMatchObject({ total: 3, page: 1, pageCount: 1 });
    const second = await run((tx) =>
      listPublishedProducts(tx, bn, { type: 'category', categoryId: category }, query('page=2'), {
        pageSize: 2,
      }),
    );
    expect(second).toMatchObject({ total: 3, page: 2, pageCount: 2 });
    expect(second.items).toHaveLength(1);
  });

  it('sorts by price with price_min', async () => {
    expect((await list('sort=price_asc')).items.map((i) => i.id)).toEqual([cheap, middle, dear]);
    expect((await list('sort=price_desc')).items.map((i) => i.id)).toEqual([dear, middle, cheap]);
  });

  it('filters by price, brand and option, with facet counts', async () => {
    expect((await list('min=600&max=1000')).items.map((i) => i.id)).toEqual([middle]);
    const byBrand = await list('a.brand=আড়ং');
    expect(byBrand.items.map((i) => i.id).sort()).toEqual([cheap, dear].sort());
    // English labels filter too.
    expect((await list('a.brand=aarong')).total).toBe(2);
    expect((await list(`o.রং=${red}`)).total).toBe(2);
    expect((await list(`o.রং=${red}&a.brand=ইয়েলো`)).total).toBe(0);

    const facets = byBrand.facets;
    expect(facets?.price).toEqual({ min: 50_000, max: 300_000 });
    const brand = facets?.groups.find((g) => g.key === 'brand');
    expect(brand?.values).toEqual([
      { key: 'আড়ং', label: 'আড়ং', count: 2, selected: true },
      { key: 'ইয়েলো', label: 'ইয়েলো', count: 1, selected: false },
    ]);
    const colour = facets?.groups.find((g) => g.type === 'option');
    expect(colour).toMatchObject({ key: 'রং', name: 'রং' });
    expect(colour?.values.map((v) => [v.key, v.count])).toEqual(
      expect.arrayContaining([
        ['লাল', 2],
        ['নীল', 1],
      ]),
    );
  });

  it('sorts by units sold, leaving out cancelled orders', async () => {
    const variantOf = async (productId: string) =>
      (
        await run((tx) =>
          tx.db.execute<{ id: string }>(
            sql`select id from store.variants where product_id = ${productId} limit 1`,
          ),
        )
      ).rows[0]?.id as string;
    const buy = async (productId: string, quantity: number) => {
      const variantId = await variantOf(productId);
      const added = await run((tx) => addToCart(tx, null, { variantId, quantity }, 'bn'));
      const token = added.token;
      const cart = await run((tx) => setCartArea(tx, token, { areaId: 513 }));
      return run((tx) =>
        placeOrder(tx, shopperActor(), {
          channel: 'storefront',
          source: 'website',
          cartToken: token,
          contact: { name: 'Karim', phone: '+8801700000777' },
          address: { divisionId: 6, districtId: 47, areaId: 513, line: 'House 9' },
          payment: { kind: 'cod' },
          expectedTotal: cart.quote.totals.total,
          locale: 'bn',
        }),
      );
    };
    await buy(middle, 2);
    await buy(dear, 1);
    const big = await buy(cheap, 5);
    await run((tx) => cancelOrder(tx, owner, big.id, { reason: 'test' }));
    expect((await list('sort=best_selling')).items.map((i) => i.id)).toEqual([middle, dear, cheap]);
  });

  it('keeps values no product has under the other filters, counted 0', async () => {
    // Only the middle product (ইয়েলো, নীল) is in this price range, so আড়ং
    // counts 0 but stays, ticked, to be unticked.
    const facets = (await list('a.brand=আড়ং&min=600&max=1000')).facets;
    expect(facets?.groups.find((g) => g.key === 'brand')?.values).toEqual([
      { key: 'আড়ং', label: 'আড়ং', count: 0, selected: true },
      { key: 'ইয়েলো', label: 'ইয়েলো', count: 1, selected: false },
    ]);
    // One colour left to choose filters nothing: the group goes.
    expect(facets?.groups.find((g) => g.type === 'option')).toBeUndefined();
  });

  it('gives each card its only variant and its options', async () => {
    const card = (await list()).items.find((i) => i.id === cheap);
    expect(card?.variantId).toEqual(expect.any(String));
    expect(card?.options).toEqual([{ name: 'রং', keys: ['colour', 'রং'], values: ['লাল'] }]);
    const two = await product('দুই সাইজ', { categoryIds: [category] }, 20_000);
    await run((tx) =>
      setProductOptions(tx, owner, two.id, [
        {
          name: { bn: 'সাইজ', en: 'Size' },
          values: [{ label: { bn: 'এম', en: 'M' } }, { label: { bn: 'এল', en: 'L' } }],
        },
      ]),
    );
    const twoCard = (await list()).items.find((i) => i.id === two.id);
    expect(twoCard).toMatchObject({
      variantId: null,
      options: [{ name: 'সাইজ', keys: ['size', 'সাইজ'], values: ['m', 'l'] }],
    });
    await run((tx) => archiveProduct(tx, owner, two.id));
  });

  it('filters to products on sale, and counts price ranges, stock and sales', async () => {
    const variantId = (await list()).items.find((i) => i.id === middle)?.variantId as string;
    await run((tx) => updateVariant(tx, owner, variantId, { compareAtPrice: 120_000 }));
    expect((await list('sale=1')).items.map((i) => i.id)).toEqual([middle]);
    const all = await list();
    expect(all.facets).toMatchObject({ inStock: 3, onSale: 1 });
    // Prices of 500, 1,000 and 3,000 taka: steps of 250.
    expect(all.facets?.priceRanges).toEqual([
      { max: 250, count: 0, selected: false },
      { min: 250, max: 500, count: 1, selected: false },
      { min: 500, max: 1000, count: 2, selected: false },
      { min: 1000, count: 2, selected: false },
    ]);
    // The ranges ignore the price filter, the other counts don't.
    const chosen = await list('min=1000');
    expect(chosen.facets?.priceRanges.map((r) => [r.count, r.selected])).toEqual([
      [0, false],
      [1, false],
      [2, false],
      [2, true],
    ]);
    expect(chosen.facets).toMatchObject({ inStock: 2, onSale: 1 });
    await run((tx) => updateVariant(tx, owner, variantId, { compareAtPrice: null }));
  });

  it('filters to products in stock', async () => {
    const tracked = await product('স্টক জামা', { categoryIds: [category] }, 70_000);
    expect((await list('stock=1')).items.map((i) => i.id)).not.toContain(tracked.id);
    expect((await list()).items.map((i) => i.id)).toContain(tracked.id);
    await run((tx) => archiveProduct(tx, owner, tracked.id));
  });

  it('lists published collections only, in their order', async () => {
    const collection = await run((tx) =>
      createCollection(tx, owner, {
        kind: 'manual',
        published: true,
        translations: { bn: { name: 'বাছাই', slug: `picks-${n++}` } },
      }),
    );
    await run((tx) => setCollectionProducts(tx, owner, collection.id, [dear, cheap]));
    const page = await run((tx) =>
      listPublishedProducts(
        tx,
        bn,
        { type: 'collection', collectionId: collection.id },
        query('', 'collection'),
      ),
    );
    expect(page.items.map((i) => i.id)).toEqual([dear, cheap]);
    const slug = collection.translations.bn?.slug as string;
    expect(await run((tx) => publishedCollectionBySlug(tx, bn, slug))).toMatchObject({
      found: { id: collection.id },
    });

    const hidden = await run((tx) =>
      createCollection(tx, owner, {
        kind: 'manual',
        translations: { bn: { name: 'গোপন', slug: `hidden-${n++}` } },
      }),
    );
    expect(
      await run((tx) => publishedCollectionBySlug(tx, bn, hidden.translations.bn?.slug as string)),
    ).toBeNull();
    const none = await run((tx) =>
      listPublishedProducts(
        tx,
        bn,
        { type: 'collection', collectionId: hidden.id },
        query('', 'collection'),
      ),
    );
    expect(none.total).toBe(0);
  });

  it('finds categories by slug and related products', async () => {
    const { rows } = await run((tx) =>
      tx.db.execute<{ slug: string }>(
        sql`select slug from store.category_translations where category_id = ${category}`,
      ),
    );
    const hit = await run((tx) => publishedCategoryBySlug(tx, bn, rows[0]?.slug as string));
    expect(hit).toMatchObject({ found: { id: category, name: 'পোশাক' } });
    const related = await run((tx) =>
      relatedProducts(tx, bn, { id: cheap, categoryIds: [category] }),
    );
    expect(related.map((r) => r.id).sort()).toEqual([middle, dear].sort());
  });
});

describe('search', () => {
  const search = (q: string, lang = bn) =>
    run((tx) =>
      listPublishedProducts(
        tx,
        lang,
        { type: 'search', q },
        query(`q=${encodeURIComponent(q)}`, 'search'),
      ),
    );

  it('finds Bangla spelling variants, English titles, SKUs and tags', async () => {
    const saree = await product('লাল জামদানি শাড়ি', {
      translations: { en: { title: 'Red Jamdani Saree', slug: `red-saree-${n++}` } },
      tags: ['উৎসব'],
    });
    const draft = await product('নীল শাড়ি খসড়া', {}, 100_000, 'draft');
    const ids = async (q: string) => (await search(q)).items.map((i) => i.id);

    expect(await ids('শাড়ী')).toContain(saree.id); // long ī for short i
    expect(await ids('জামদানী শাড়ী')).toContain(saree.id);
    expect(await ids('saree')).toContain(saree.id);
    expect(await ids('উৎসব')).toContain(saree.id);
    const sku = saree.variants[0]?.sku as string;
    expect(await ids(sku.slice(0, 8).toLowerCase())).toContain(saree.id);
    expect(await ids('শাড়ি')).not.toContain(draft.id);
    expect(await ids('কম্পিউটার')).toEqual([]);
  });

  it('finds a Bangla title from Banglish, however it is spelled', async () => {
    const korai = await product('লোহার কড়াই');
    const peyaj = await product('দেশি পেঁয়াজ');
    const ids = async (q: string) => (await search(q)).items.map((i) => i.id);
    for (const q of ['korai', 'karai', 'kadai', 'kodai', 'lohar korai', 'লোহার কড়াই'])
      expect(await ids(q), q).toContain(korai.id);
    for (const q of ['peyaj', 'piaj', 'peaj', 'deshi piyaj', 'পিঁয়াজ'])
      expect(await ids(q), q).toContain(peyaj.id);
    // Two letters must be a whole word: "ko" is not the start of everything with k.
    expect(await ids('ko')).not.toContain(korai.id);
    expect(await ids('chal')).not.toContain(korai.id);
  });

  it('offers the store’s closest word when nothing is found', async () => {
    await product('জামদানি শাড়ি');
    const suggest = (q: string) => run((tx) => didYouMean(tx, bn, q));
    expect((await search('jamdanee sharee')).total).toBeGreaterThan(0);
    expect(await suggest('জামদনি')).toBe('জামদানি');
    expect(await suggest('কম্পিউটার')).toBeNull();
  });

  it('caps results at 48', async () => {
    const marker = `zx${Date.now().toString(36)}`;
    for (let i = 0; i < 50; i++) await product(`${marker} item ${i}`);
    const page = await search(marker);
    expect(page.total).toBe(48);
    expect(page.pageCount).toBe(3);
    const second = await run((tx) =>
      listPublishedProducts(
        tx,
        bn,
        { type: 'search', q: marker },
        query(`q=${marker}&page=2`, 'search'),
      ),
    );
    expect(second.items).toHaveLength(20);
    const third = await run((tx) =>
      listPublishedProducts(
        tx,
        bn,
        { type: 'search', q: marker },
        query(`q=${marker}&page=3`, 'search'),
      ),
    );
    expect(third.items).toHaveLength(8);
    const fourth = await run((tx) =>
      listPublishedProducts(
        tx,
        bn,
        { type: 'search', q: marker },
        query(`q=${marker}&page=4`, 'search'),
      ),
    );
    expect(fourth.items).toHaveLength(0);
  });
});

describe('inventory.availability.changed', () => {
  it('fires only when a variant’s available stock crosses zero', async () => {
    const p = await product('ঘড়ি');
    const variant = p.variants[0]?.id as string;
    const events = async (fn: (tx: TenantTx) => Promise<unknown>) =>
      run(async (tx) => {
        await fn(tx);
        return tx.events
          .filter((e) => e.eventType === 'inventory.availability.changed')
          .map((e) => e.payload);
      });
    expect(
      await events((tx) =>
        receive(tx, owner, { variantId: variant, quantity: 3, reason: 'received' }),
      ),
    ).toEqual([{ productIds: [p.id] }]);
    expect(
      await events((tx) =>
        receive(tx, owner, { variantId: variant, quantity: 1, reason: 'received' }),
      ),
    ).toEqual([]);
    expect(
      await events((tx) => sell(tx, owner, { variantId: variant, quantity: 3, reason: 'sale' })),
    ).toEqual([]);
    expect(
      await events((tx) => sell(tx, owner, { variantId: variant, quantity: 1, reason: 'sale' })),
    ).toEqual([{ productIds: [p.id] }]);
  });

  it('never fires for untracked or backordered variants', async () => {
    const p = await product('ছাতা');
    const variant = p.variants[0]?.id as string;
    await run((tx) => updateVariant(tx, owner, variant, { trackInventory: false }));
    const fired = await run(async (tx) => {
      await receive(tx, owner, { variantId: variant, quantity: 3, reason: 'received' });
      return tx.events.some((e) => e.eventType === 'inventory.availability.changed');
    });
    expect(fired).toBe(false);
  });
});

describe('colour options', () => {
  it('shows an option marked as colours with each value’s colour, and requires one per value', async () => {
    const p = await product('রঙিন শার্ট');
    const options = [
      {
        name: { bn: 'রং' },
        display: 'color',
        values: [
          { label: { bn: 'লাল' }, color: '#C0392B' },
          { label: { bn: 'নীল' }, color: '#2e86c1' },
        ],
      },
    ];
    await run((tx) => setProductOptions(tx, owner, p.id, options));
    const page = await run((tx) => publishedProduct(tx, bn, p.id));
    expect(page?.options[0]).toMatchObject({
      display: 'color',
      values: [
        { label: 'লাল', color: '#c0392b' },
        { label: 'নীল', color: '#2e86c1' },
      ],
    });
    await expect(
      run((tx) =>
        setProductOptions(tx, owner, p.id, [
          { name: { bn: 'রং' }, display: 'color', values: [{ label: { bn: 'সবুজ' } }] },
        ]),
      ),
    ).rejects.toMatchObject({ code: 'validation_failed' });
  });
});

describe('up-sells and cross-sells', () => {
  it('suggests active products in the store’s order: up-sells on the page, cross-sells for a cart', async () => {
    const made = [];
    for (const t of ['মূল', 'ক', 'খ', 'গ', 'বাদ']) made.push(await product(t));
    const [main, a, b, c, gone] = made as [(typeof made)[0], ...typeof made];
    const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
    const [mainId, aId, bId, cId, goneId] = ids([main, a, b, c, gone]) as string[];
    await run((tx) =>
      updateProduct(tx, owner, mainId, { upSellIds: [bId, aId, goneId], crossSellIds: [cId, aId] }),
    );
    await run((tx) => updateProduct(tx, owner, aId, { crossSellIds: [cId, bId] }));
    await run((tx) => archiveProduct(tx, owner, goneId));

    expect(ids(await run((tx) => upSellProducts(tx, bn, mainId)))).toEqual([bId, aId]);
    // The cart's first product's picks first, each once, never one already in the cart.
    expect(ids(await run((tx) => crossSellProducts(tx, bn, [mainId])))).toEqual([cId, aId]);
    expect(ids(await run((tx) => crossSellProducts(tx, bn, [mainId, aId])))).toEqual([cId, bId]);
    expect(await run((tx) => crossSellProducts(tx, bn, []))).toEqual([]);

    await expect(
      run((tx) => updateProduct(tx, owner, mainId, { upSellIds: [mainId] })),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(
      run((tx) =>
        updateProduct(tx, owner, mainId, {
          crossSellIds: ['0199d000-0000-7000-8000-00000000dead'],
        }),
      ),
    ).rejects.toMatchObject({ code: 'validation_failed' });
  });
});

describe('category pictures', () => {
  it('shows a category’s own picture and banner, and its own picture before a product’s', async () => {
    const media = async (tag: string) =>
      run(async (tx) => {
        const { rows } = await tx.db.execute<{ id: string }>(sql`
          insert into store.media (sha256, mime, width, height, files)
          values (encode(sha256(${`${tag}-${Date.now()}`}::bytea), 'hex'), 'image/webp', 800, 400,
                  '[{"width": 800, "sha256": "abc", "bytes": 1}]')
          returning id`);
        return rows[0]?.id as string;
      });
    const [image, banner] = [await media('image'), await media('banner')];
    const category = await run((tx) =>
      createCategory(tx, owner, { translations: { bn: { name: 'ছবির ধরন' } } }),
    );
    await run((tx) =>
      updateCategory(tx, owner, category.id, { imageMediaId: image, bannerMediaId: banner }),
    );
    const shown = (await run((tx) => storeCategories(tx, bn))).find((k) => k.id === category.id);
    expect(shown?.image?.files).toEqual([{ width: 800, file: 'abc.webp' }]);
    expect(shown?.banner?.width).toBe(800);
    const page = await run((tx) => categoriesPage(tx, bn));
    expect(page.data && 'found' in page.data && page.data.found[category.id]?.files[0]?.file).toBe(
      'abc.webp',
    );

    await run((tx) => updateCategory(tx, owner, category.id, { bannerMediaId: null }));
    const cleared = (await run((tx) => storeCategories(tx, bn))).find((k) => k.id === category.id);
    expect(cleared?.banner).toBeNull();
    await expect(
      run((tx) =>
        updateCategory(tx, owner, category.id, {
          imageMediaId: '0199d000-0000-7000-8000-00000000dead',
        }),
      ),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});
