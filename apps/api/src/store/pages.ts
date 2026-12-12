// The storefront's page endpoints (phase-3-plan §6.1): /v1/store/pages/*,
// /v1/store/sitemap/{part} and /v1/store/preview. Each returns everything one
// page shows, from one transaction, with its cache tags in x-cache-tags, which
// the storefront moves into Cache-Tag. The store comes only from
// X-Forwarded-Host, which the storefront sets from the request's real host,
// so a client can't choose another store. Responses are built for caching:
// stable URLs, an ETag (If-None-Match answers 304) and max-age=60.
import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import {
  brandPage,
  brandsPage,
  cartCrossSells,
  categoriesPage,
  categoryPage,
  collectionPage,
  compareProducts,
  homePage,
  MAX_COMPARE,
  MAX_CROSS_SELL_SOURCES,
  type PageResult,
  productPage,
  resolveHost,
  searchPage,
  searchSuggestions,
  shopFacts,
  sitemapPart,
  staticPage,
  storeLang,
  storeLayout,
  type TenantTx,
  tabProducts,
  withTenant,
} from '@managemind/core';
import { createDb } from '@managemind/db';
import { AppError } from '@managemind/shared';
import type { Locale } from '@managemind/shared/i18n';
import { type TabSource, verifyPreviewToken } from '@managemind/shared/storefront';
import { cacheTagHeader, legalTag } from '@managemind/shared/storefront/cache';
import { parseListingQuery } from '@managemind/shared/storefront/listing';
import { parseStorePath, SITEMAP_PARTS, type StoreRoute } from '@managemind/shared/storefront/urls';
import { captureException } from '@sentry/cloudflare';
import type { Context } from 'hono';
import { withClient } from '../db';
import type { AppEnv } from '../env';
import { createLimiter } from '../rate-limit/index';

const Host = z.object({
  'x-forwarded-host': z.string().min(1).max(253).openapi({ example: 'demo.localhost' }),
});
const LocaleQuery = z.object({ locale: z.enum(['bn', 'en']).optional() });
const Slug = z.object({ slug: z.string().min(1).max(400) });
/** Listing parameters pass through as they are; the API keeps only the known ones. */
const Listing = LocaleQuery.catchall(z.string());

const StorePage = z
  .object({
    layout: z
      .record(z.string(), z.unknown())
      .openapi({ description: 'Theme, menu, footer and settings' }),
    page: z.unknown().nullable().openapi({ description: 'The page’s data; null when not found' }),
    redirect: z
      .string()
      .nullable()
      .openapi({ description: 'The current slug, for an old one (301)' }),
  })
  .openapi('StorePage');
const StoreSitemap = z
  .object({
    defaultLocale: z.enum(['bn', 'en']),
    indexing: z.boolean(),
    entries: z.array(z.object({ slugs: z.record(z.string(), z.string()), updatedAt: z.string() })),
  })
  .openapi('StoreSitemap');

/** A tab's source: newest, best_selling, on_sale, or a category or collection by ID. */
const TAB_SOURCE =
  /^(newest|best_selling|on_sale|(category|collection):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const StoreTab = z
  .object({
    items: z.array(z.record(z.string(), z.unknown())).openapi({ description: 'Product cards' }),
  })
  .openapi('StoreTab');

function tabSourceOf(raw: string): TabSource {
  const [type, id] = raw.split(':') as [string, string | undefined];
  if (type === 'category' || type === 'collection') return { type, id: id as string };
  return { type: type as 'newest' | 'best_selling' | 'on_sale' };
}

const StoreListing = z
  .object({
    listing: z
      .record(z.string(), z.unknown())
      .nullable()
      .openapi({ description: 'Products, counts and facets' }),
    query: z.record(z.string(), z.unknown()),
  })
  .openapi('StoreListing');

const StoreSuggestions = z
  .object({
    categories: z.array(z.record(z.string(), z.unknown())),
    products: z.array(z.record(z.string(), z.unknown())).openapi({ description: 'Product cards' }),
    remaining: z.int(),
  })
  .openapi('StoreSuggestions');

const pageResponses = {
  200: {
    content: { 'application/json': { schema: StorePage } },
    description: 'The page, or a redirect',
  },
  304: { description: 'Not modified (If-None-Match)' },
  404: {
    content: { 'application/json': { schema: StorePage } },
    description: 'Not found; the layout is still there for the 404 page',
  },
};

const r = <const C extends Omit<Parameters<typeof createRoute>[0], 'tags'>>(config: C) =>
  createRoute({ ...config, tags: ['store'] } as C & { tags: string[] });

export const STORE_PAGE_ROUTES = {
  layout: r({
    method: 'get',
    path: '/v1/store/pages/layout',
    summary: 'The layout alone, for not-found pages',
    request: { headers: Host, query: LocaleQuery },
    responses: pageResponses,
  }),
  shop: r({
    method: 'get',
    path: '/v1/store/pages/shop',
    summary:
      'The layout and what the store promises (delivery, cash on delivery, returns), for the cart and checkout',
    request: { headers: Host, query: LocaleQuery },
    responses: pageResponses,
  }),
  home: r({
    method: 'get',
    path: '/v1/store/pages/home',
    summary: 'The homepage',
    request: { headers: Host, query: LocaleQuery },
    responses: pageResponses,
  }),
  product: r({
    method: 'get',
    path: '/v1/store/pages/products/{slug}',
    summary: 'A product page, or a redirect for an old slug',
    request: { headers: Host, params: Slug, query: LocaleQuery },
    responses: pageResponses,
  }),
  category: r({
    method: 'get',
    path: '/v1/store/pages/categories/{slug}',
    summary: 'A category with a page of products and facets',
    request: { headers: Host, params: Slug, query: Listing },
    responses: pageResponses,
  }),
  collection: r({
    method: 'get',
    path: '/v1/store/pages/collections/{slug}',
    summary: 'A collection with a page of products and facets',
    request: { headers: Host, params: Slug, query: Listing },
    responses: pageResponses,
  }),
  search: r({
    method: 'get',
    path: '/v1/store/pages/search',
    summary: 'Search results and facets (30 misses a minute per shopper)',
    request: { headers: Host, query: Listing },
    responses: pageResponses,
  }),
  categories: r({
    method: 'get',
    path: '/v1/store/pages/categories',
    summary: 'Every category, with a picture per top-level category',
    request: { headers: Host, query: LocaleQuery },
    responses: pageResponses,
  }),
  brands: r({
    method: 'get',
    path: '/v1/store/pages/brands',
    summary: 'Every brand with products, with its logo',
    request: { headers: Host, query: LocaleQuery },
    responses: pageResponses,
  }),
  brand: r({
    method: 'get',
    path: '/v1/store/pages/brands/{slug}',
    summary: 'A brand with a page of products and facets, or a redirect for an old slug',
    request: { headers: Host, params: Slug, query: Listing },
    responses: pageResponses,
  }),
  contact: r({
    method: 'get',
    path: '/v1/store/pages/contact',
    summary: 'The layout, for the contact page (its details are in the layout)',
    request: { headers: Host, query: LocaleQuery },
    responses: pageResponses,
  }),
  page: r({
    method: 'get',
    path: '/v1/store/pages/pages/{slug}',
    summary: 'A static page',
    request: { headers: Host, params: Slug, query: LocaleQuery },
    responses: pageResponses,
  }),
  tab: r({
    method: 'get',
    path: '/v1/store/tabs',
    summary: 'A homepage product tab’s products, for a tab opened in the browser',
    request: {
      headers: Host,
      query: LocaleQuery.extend({
        source: z
          .string()
          .regex(TAB_SOURCE)
          .openapi({ example: 'category:0b9a5ef0-6d1a-4c0e-9d8e-2f1f4f6f9a11' }),
      }),
    },
    responses: {
      200: { content: { 'application/json': { schema: StoreTab } }, description: 'The products' },
      304: { description: 'Not modified (If-None-Match)' },
    },
  }),
  listing: r({
    method: 'get',
    path: '/v1/store/listings/{kind}',
    summary:
      'A category, collection or search listing without the layout, for filters, sorts and pages changed in the browser',
    request: {
      headers: Host,
      params: z.object({ kind: z.enum(['category', 'collection', 'brand', 'search']) }),
      query: Listing.extend({ slug: z.string().min(1).max(400).optional() }),
    },
    responses: {
      200: {
        content: { 'application/json': { schema: StoreListing } },
        description: 'The listing',
      },
      304: { description: 'Not modified (If-None-Match)' },
      404: { description: 'No such category, collection or brand' },
    },
  }),
  compare: r({
    method: 'get',
    path: '/v1/store/compare',
    summary: 'The products a shopper compares (kept in their browser): cards and specifications',
    request: {
      headers: Host,
      query: LocaleQuery.extend({
        ids: z
          .string()
          .max(4 * 37)
          .openapi({
            example: '0199d000-0000-7000-8000-000000000001,0199d000-0000-7000-8000-000000000002',
          }),
      }),
    },
    responses: {
      200: {
        content: { 'application/json': { schema: z.object({ items: z.array(z.unknown()) }) } },
        description: 'The products that are still for sale, in the order asked',
      },
      304: { description: 'Not modified (If-None-Match)' },
    },
  }),
  crossSells: r({
    method: 'get',
    path: '/v1/store/cross-sells',
    summary:
      'The cross-sells of the products in a cart (kept in the browser), for the cart page: product cards, without those in the cart',
    request: {
      headers: Host,
      query: LocaleQuery.extend({
        ids: z
          .string()
          .max(50 * 37)
          .openapi({
            description: 'The cart’s product IDs, its first line first',
            example: '0199d000-0000-7000-8000-000000000001,0199d000-0000-7000-8000-000000000002',
          }),
      }),
    },
    responses: {
      200: {
        content: { 'application/json': { schema: z.object({ items: z.array(z.unknown()) }) } },
        description: 'Product cards, in the order the store set',
      },
      304: { description: 'Not modified (If-None-Match)' },
    },
  }),
  suggestions: r({
    method: 'get',
    path: '/v1/store/suggestions',
    summary:
      'Search suggestions under the search field: matching categories and the first products (30 misses a minute per shopper)',
    request: { headers: Host, query: Listing },
    responses: {
      200: {
        content: { 'application/json': { schema: StoreSuggestions } },
        description: 'Categories and products',
      },
      304: { description: 'Not modified (If-None-Match)' },
    },
  }),
  sitemap: r({
    method: 'get',
    path: '/v1/store/sitemap/{part}',
    summary: 'One sitemap’s entries, with each one’s slug in every language',
    request: { headers: Host, params: z.object({ part: z.enum(SITEMAP_PARTS) }) },
    responses: {
      200: { content: { 'application/json': { schema: StoreSitemap } }, description: 'Entries' },
      304: { description: 'Not modified (If-None-Match)' },
    },
  }),
  preview: r({
    method: 'get',
    path: '/v1/store/preview',
    summary: 'Any store page with the draft theme, for the theme editor (never cached)',
    request: {
      headers: Host,
      query: z
        .object({
          token: z.string().min(1).max(200),
          path: z.string().min(1).max(1000).openapi({ example: '/en/products/red-saree' }),
        })
        .catchall(z.string()),
    },
    responses: {
      200: {
        content: { 'application/json': { schema: StorePage } },
        description: 'The page with the draft theme',
      },
      401: { description: 'The token is missing, expired or for another store' },
      404: { content: { 'application/json': { schema: StorePage } }, description: 'Not found' },
    },
  }),
} as const;

type Which = 'published' | 'draft';

/** Resolves the forwarded host to its store, then runs `fn` in that store's transaction. */
async function inHostStore<T>(
  c: Context<AppEnv>,
  fn: (tx: TenantTx, tenantId: string) => Promise<T>,
  check?: (tenantId: string) => Promise<void>,
): Promise<T> {
  const host = c.req.header('x-forwarded-host') ?? '';
  return withClient(c.env, c.executionCtx, async (client) => {
    const record = await resolveHost(createDb(client), host, c.var.config.STORE_DOMAIN);
    if (!record) throw new AppError('store_not_found');
    if (record.status === 'closed') throw new AppError('tenant_closed');
    if (record.status !== 'active') throw new AppError('tenant_suspended');
    await check?.(record.tenantId);
    return withTenant(client, record.tenantId, (tx) => fn(tx, record.tenantId), {
      requestId: c.var.requestId,
    });
  });
}

/** A short, stable hash of the body: the ETag. */
async function etag(body: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const hex = [...new Uint8Array(digest).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0'));
  return `W/"${hex.join('')}"`;
}

async function respond(
  c: Context<AppEnv>,
  body: unknown,
  status: 200 | 404,
  tags: string[],
  which: Which,
): Promise<Response> {
  const text = JSON.stringify(body);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'x-cache-tags': cacheTagHeader(tags),
  };
  if (which === 'draft') {
    headers['Cache-Control'] = 'no-store';
    return new Response(text, { status, headers });
  }
  headers['Cache-Control'] = 'public, max-age=60';
  headers.ETag = await etag(text);
  if (status === 200 && c.req.header('if-none-match') === headers.ETag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(text, { status, headers });
}

/** The shopper's IP: the storefront forwards it over the service binding, which has no `cf`. */
const shopperIp = (c: Context<AppEnv>) =>
  ((c.req.raw as { cf?: unknown }).cf === undefined && c.req.header('x-shopper-ip')) ||
  c.req.header('cf-connecting-ip') ||
  'unknown';

async function limitSearch(c: Context<AppEnv>) {
  const limiter = createLimiter(c.env.RATE_LIMITER, (e) =>
    captureException(e, { tags: { request_id: c.var.requestId } }),
  );
  await limiter.check('search:ip', shopperIp(c));
}

/** One page: the layout, the route's own data, and the tags of both. */
async function render(
  c: Context<AppEnv>,
  tx: TenantTx,
  locale: Locale | null,
  route: StoreRoute | { kind: 'layout' } | { kind: 'shop' },
  params: URLSearchParams,
  which: Which,
): Promise<Response> {
  const layout = await storeLayout(tx, locale, which);
  const { lang } = layout;
  let result: PageResult<unknown> | null = null;
  switch (route.kind) {
    case 'layout':
      break;
    case 'shop':
      result = { data: { found: await shopFacts(tx) }, tags: [legalTag(tx.tenantId)] };
      break;
    case 'home':
      result = await homePage(tx, lang, layout.data.theme);
      break;
    case 'product':
      result = await productPage(tx, lang, route.slug, {
        related: layout.data.theme.pages.product.showRelated,
      });
      break;
    case 'category':
      result = await categoryPage(tx, lang, route.slug, parseListingQuery(params, 'category'));
      break;
    case 'collection':
      result = await collectionPage(tx, lang, route.slug, parseListingQuery(params, 'collection'));
      break;
    case 'search': {
      const query = parseListingQuery(params, 'search');
      if (query.q && which === 'published') await limitSearch(c);
      result = await searchPage(tx, lang, query);
      break;
    }
    case 'page':
      result = await staticPage(tx, lang, route.slug, c.var.config.PLATFORM_NAME);
      break;
    case 'brand':
      result = await brandPage(tx, lang, route.slug, parseListingQuery(params, 'brand'));
      break;
    case 'brands':
      result = await brandsPage(tx, lang);
      break;
    case 'categories':
      result = await categoriesPage(tx, lang);
      break;
    case 'contact':
      break;
  }
  const tags = [...layout.tags, ...(result?.tags ?? [])];
  if (!result)
    return respond(c, { layout: layout.data, page: null, redirect: null }, 200, tags, which);
  const data = result.data as { found: unknown } | { redirect: string } | null;
  // Home and search have no "found" wrapper.
  if (route.kind === 'home' || route.kind === 'search') {
    return respond(c, { layout: layout.data, page: data, redirect: null }, 200, tags, which);
  }
  if (data && 'redirect' in data) {
    return respond(
      c,
      { layout: layout.data, page: null, redirect: data.redirect },
      200,
      tags,
      which,
    );
  }
  if (data && 'found' in data) {
    return respond(c, { layout: layout.data, page: data.found, redirect: null }, 200, tags, which);
  }
  return respond(c, { layout: layout.data, page: null, redirect: null }, 404, tags, which);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const searchParams = (c: Context<AppEnv>) => new URL(c.req.url).searchParams;
const localeOf = (c: Context<AppEnv>): Locale | null => {
  const l = c.req.query('locale');
  return l === 'bn' || l === 'en' ? l : null;
};
/** A slug from the path, decoded and normalized like stored ones. */
const slugOf = (raw: string) => raw.normalize('NFC').toLowerCase();

export function registerStorePages(app: OpenAPIHono<AppEnv>): void {
  const R = STORE_PAGE_ROUTES;
  const page =
    (route: (c: Context<AppEnv>) => StoreRoute | { kind: 'layout' } | { kind: 'shop' }) =>
    (c: Context<AppEnv>) =>
      inHostStore(c, (tx) => render(c, tx, localeOf(c), route(c), searchParams(c), 'published'));

  app.openapi(R.layout, page(() => ({ kind: 'layout' })) as never);
  app.openapi(R.shop, page(() => ({ kind: 'shop' })) as never);
  app.openapi(R.home, page(() => ({ kind: 'home' })) as never);
  app.openapi(
    R.product,
    page((c) => ({ kind: 'product', slug: slugOf(c.req.param('slug') ?? '') })) as never,
  );
  app.openapi(
    R.category,
    page((c) => ({ kind: 'category', slug: slugOf(c.req.param('slug') ?? '') })) as never,
  );
  app.openapi(
    R.collection,
    page((c) => ({ kind: 'collection', slug: slugOf(c.req.param('slug') ?? '') })) as never,
  );
  app.openapi(R.search, page(() => ({ kind: 'search' })) as never);
  app.openapi(
    R.page,
    page((c) => ({ kind: 'page', slug: slugOf(c.req.param('slug') ?? '') })) as never,
  );
  app.openapi(R.categories, page(() => ({ kind: 'categories' })) as never);
  app.openapi(R.brands, page(() => ({ kind: 'brands' })) as never);
  app.openapi(
    R.brand,
    page((c) => ({ kind: 'brand', slug: slugOf(c.req.param('slug') ?? '') })) as never,
  );
  app.openapi(R.contact, page(() => ({ kind: 'contact' })) as never);

  app.openapi(R.tab, (async (c: Context<AppEnv>) => {
    const source = tabSourceOf(c.req.query('source') ?? '');
    return inHostStore(c, async (tx) => {
      const lang = await storeLang(tx, localeOf(c));
      const result = await tabProducts(tx, lang, source);
      return respond(c, { items: result?.data ?? [] }, 200, result?.tags ?? [], 'published');
    });
  }) as never);

  app.openapi(R.listing, (async (c: Context<AppEnv>) =>
    inHostStore(c, async (tx) => {
      const kind = c.req.param('kind') as 'category' | 'collection' | 'brand' | 'search';
      const params = searchParams(c);
      const lang = await storeLang(tx, localeOf(c));
      const slug = slugOf(params.get('slug') ?? '');
      if (kind === 'search') {
        const query = parseListingQuery(params, 'search');
        if (query.q) await limitSearch(c);
        const result = await searchPage(tx, lang, query);
        const { listing } = result.data;
        return respond(c, { listing, query }, 200, result.tags, 'published');
      }
      const query = parseListingQuery(params, kind);
      const result =
        kind === 'category'
          ? await categoryPage(tx, lang, slug, query)
          : kind === 'brand'
            ? await brandPage(tx, lang, slug, query)
            : await collectionPage(tx, lang, slug, query);
      const data = result.data;
      if (!data || !('found' in data)) throw new AppError('not_found');
      return respond(c, { listing: data.found.listing, query }, 200, result.tags, 'published');
    })) as never);

  app.openapi(R.compare, (async (c: Context<AppEnv>) => {
    const ids = (c.req.query('ids') ?? '')
      .split(',')
      .filter((id) => UUID.test(id))
      .slice(0, MAX_COMPARE);
    return inHostStore(c, async (tx) => {
      const lang = await storeLang(tx, localeOf(c));
      const result = await compareProducts(tx, lang, ids);
      return respond(c, { items: result.data }, 200, result.tags, 'published');
    });
  }) as never);

  app.openapi(R.crossSells, (async (c: Context<AppEnv>) => {
    const ids = (c.req.query('ids') ?? '')
      .split(',')
      .filter((id) => UUID.test(id))
      .slice(0, MAX_CROSS_SELL_SOURCES);
    return inHostStore(c, async (tx) => {
      const lang = await storeLang(tx, localeOf(c));
      const result = await cartCrossSells(tx, lang, ids);
      return respond(c, { items: result.data }, 200, result.tags, 'published');
    });
  }) as never);

  app.openapi(R.suggestions, (async (c: Context<AppEnv>) =>
    inHostStore(c, async (tx) => {
      const params = searchParams(c);
      if (params.get('q')) await limitSearch(c);
      const lang = await storeLang(tx, localeOf(c));
      const result = await searchSuggestions(tx, lang, params);
      return respond(c, result.data, 200, result.tags, 'published');
    })) as never);

  app.openapi(R.sitemap, (async (c: Context<AppEnv>) => {
    const part = c.req.param('part') as (typeof SITEMAP_PARTS)[number];
    return inHostStore(c, async (tx) => {
      const layout = await storeLayout(tx, null);
      const result = await sitemapPart(tx, part);
      return respond(
        c,
        {
          defaultLocale: layout.data.store.defaultLocale,
          indexing: layout.data.storefront.indexing,
          entries: result.data,
        },
        200,
        result.tags,
        'published',
      );
    });
  }) as never);

  app.openapi(R.preview, (async (c: Context<AppEnv>) => {
    const params = searchParams(c);
    const token = params.get('token') ?? '';
    const parsed = parseStorePath(params.get('path') ?? '/');
    const check = async (tenantId: string) => {
      const owner = await verifyPreviewToken(token, c.var.config.AUTH_SECRET);
      if (owner !== tenantId) throw new AppError('unauthorized');
    };
    return inHostStore(
      c,
      (tx) =>
        parsed.type === 'route'
          ? render(c, tx, parsed.locale, parsed.route, params, 'draft')
          : render(c, tx, null, { kind: 'layout' }, params, 'draft'),
      check,
    );
  }) as never);
}
