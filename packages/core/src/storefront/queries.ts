// The storefront's page queries (phase-3-plan §5, §6.1): one call per page
// miss, returning everything the page shows plus the cache tags it touched.
// Read-only; the catalog is read through the catalog module's published-only
// functions, never its tables.
import { schema } from '@managemind/db';
import { AppError } from '@managemind/shared';
import type { Locale } from '@managemind/shared/i18n';
import { type StoreProfile, tenantSettings } from '@managemind/shared/settings';
import type {
  StorefrontSettings,
  TabSource,
  Theme,
  ThemeLink,
} from '@managemind/shared/storefront';
import { TAB_PRODUCTS, themeLinkTargets, themeMediaIds } from '@managemind/shared/storefront';
import {
  legalTag,
  listsTag,
  pageTag,
  productTag,
  storeTag,
} from '@managemind/shared/storefront/cache';
import { type ListingQuery, parseListingQuery } from '@managemind/shared/storefront/listing';
import { searchKey, searchKeyMatches, searchText } from '@managemind/shared/storefront/search-key';
import type { SitemapPart } from '@managemind/shared/storefront/urls';
import { eq, sql } from 'drizzle-orm';
import { type ShopFacts, shopFacts, takesOnlinePayment } from '../catalog/legal';
import {
  publishedPageBySlug,
  type StorePage,
  type StorePageLink,
  storePageLinks,
} from '../catalog/pages';
import {
  crossSellProducts,
  didYouMean,
  imageJson,
  type Lang,
  type Listing,
  type ListingScope,
  listPublishedProducts,
  type ProductCard,
  productCards,
  publishedBrandBySlug,
  publishedCategoryBySlug,
  publishedCollectionBySlug,
  publishedProduct,
  publishedProductBySlug,
  relatedProducts,
  type StoreBrand,
  type StoreCategory,
  type StoreCollection,
  type StoreImage,
  type StoreProduct,
  type StoreSpecification,
  slugsById,
  storeBrands,
  storeCategories,
  storeCollections,
  toImage,
  upSellProducts,
} from '../catalog/published';
import type { TenantTx } from '../tenant';
import { themeOf } from '../theme/service';

/** A page's data and the cache tags it carries (§3.2). */
export interface PageResult<T> {
  data: T;
  tags: string[];
}

export type LinkTargets = Record<
  'category' | 'collection' | 'product' | 'page',
  Record<string, string>
>;

export interface StoreLayout {
  locale: Locale;
  store: {
    name: string;
    slug: string;
    defaultLocale: Locale;
    profile: StoreProfile;
  };
  theme: Theme;
  /** The theme's images (logo, favicon, banners), by media ID. */
  images: Record<string, StoreImage>;
  /** Slugs of the records the theme links to, in this language; missing ones aren't published. */
  links: LinkTargets;
  categories: StoreCategory[];
  pages: StorePageLink[];
  storefront: StorefrontSettings;
  numerals: 'bengali' | 'latin' | null;
  /** What the shopper pages need to know (phase-4-plan §3.16). */
  shop: {
    accounts: boolean;
    termsCheckbox: boolean;
    email: 'optional' | 'required' | 'hidden';
    /** The ways to pay, for the footer: cash on delivery, and online (SSLCommerz: cards, bKash, Nagad, bank). */
    pay: { cod: boolean; online: boolean };
  };
  /**
   * Whether the browser pixel reports purchases. Not when the store reports
   * them to Meta from the server once confirmed (phase-9-plan §3.1.6, Q5).
   */
  pixelPurchase: boolean;
}

async function storeRow(tx: TenantTx) {
  const t = schema.tenants;
  const [row] = await tx.db
    .select({ name: t.name, slug: t.slug, defaultLocale: t.defaultLocale, settings: t.settings })
    .from(t)
    .where(eq(t.id, tx.tenantId));
  if (!row) throw new AppError('store_not_found');
  return { ...row, settings: tenantSettings.parse(row.settings) };
}

/** The shopper's language, with the store's default filling gaps. */
export async function storeLang(tx: TenantTx, locale: Locale | null): Promise<Lang> {
  const row = await storeRow(tx);
  return { locale: locale ?? row.defaultLocale, fallback: row.defaultLocale };
}

async function themeImages(
  tx: TenantTx,
  lang: Lang,
  theme: Theme,
): Promise<Record<string, StoreImage>> {
  const ids = themeMediaIds(theme);
  if (!ids.length) return {};
  const { rows } = await tx.db.execute<{ id: string; image: Parameters<typeof toImage>[0] }>(sql`
    select md.id, ${imageJson(sql`md`, lang)} as image from store.media md
     where md.id = any(${sql.param(ids)}::uuid[])`);
  return Object.fromEntries(
    rows
      .map((r) => [r.id, toImage(r.image)])
      .filter((e): e is [string, StoreImage] => e[1] !== null),
  );
}

/**
 * What every page shows: the store, its theme, the menu and the footer. The
 * shopper's language is `locale`, or the store's default when null; `lang`
 * is what the page's own query should use.
 */
export async function storeLayout(
  tx: TenantTx,
  locale: Locale | null,
  which: 'published' | 'draft' = 'published',
): Promise<PageResult<StoreLayout> & { lang: Lang }> {
  const row = await storeRow(tx);
  const lang: Lang = { locale: locale ?? row.defaultLocale, fallback: row.defaultLocale };
  const theme = themeOf(row.settings, which);
  const images = await themeImages(tx, lang, theme);
  const links = await slugsById(tx, lang, themeLinkTargets(theme));
  const categories = await storeCategories(tx, lang);
  const pages = await storePageLinks(tx, lang);
  return {
    lang,
    data: {
      locale: lang.locale,
      store: {
        name: row.name,
        slug: row.slug,
        defaultLocale: row.defaultLocale,
        profile: row.settings.profile,
      },
      theme,
      images,
      links,
      categories,
      pages,
      storefront: row.settings.storefront,
      numerals: row.settings.display.numerals ?? null,
      shop: {
        accounts: row.settings.checkout.accounts,
        termsCheckbox: row.settings.checkout.termsCheckbox,
        email: row.settings.checkout.email,
        pay: { cod: row.settings.cod.enabled, online: await takesOnlinePayment(tx) },
      },
      pixelPurchase: row.settings.meta.purchaseAt === 'placed',
    },
    tags: [storeTag(tx.tenantId)],
  };
}

const cardTags = (tenantId: string, cards: readonly ProductCard[]) =>
  cards.map((c) => productTag(tenantId, c.id));

export interface HomeData {
  /** Featured categories sections: their categories, each with its picture. */
  categories: Record<string, (StoreCategory & { image: StoreImage | null })[]>;
  /**
   * The first tab's products of each tab section, by section ID; featured
   * categories' first category's (theme-replacement-plan D3). Later tabs
   * load in the browser. Recently viewed tabs are drawn by the browser.
   */
  tabs: Record<string, ProductCard[]>;
  /**
   * Top brands sections: the brands chosen, in order, or every brand with a
   * logo when none are; only brands with a logo and active products.
   */
  brands: Record<string, StoreBrand[]>;
  /** The slugs of collections that product tabs show, by ID: a tab's "View all" link. */
  collections: Record<string, string>;
}

/** Where a product tab's products come from, as a listing. */
export function tabListing(source: TabSource): { scope: ListingScope; params: string } | null {
  switch (source.type) {
    case 'newest':
      return { scope: { type: 'all' }, params: 'sort=newest' };
    case 'best_selling':
      return { scope: { type: 'all' }, params: 'sort=best_selling' };
    case 'on_sale':
      return { scope: { type: 'all' }, params: 'sale=1&sort=newest' };
    case 'category':
      return { scope: { type: 'category', categoryId: source.id }, params: '' };
    case 'collection':
      return { scope: { type: 'collection', collectionId: source.id }, params: '' };
    case 'recently_viewed':
      return null;
  }
}

async function categoryImages(
  tx: TenantTx,
  lang: Lang,
  ids: string[],
): Promise<Record<string, StoreImage>> {
  if (!ids.length) return {};
  // The category's own picture, else its first product's.
  const { rows } = await tx.db.execute<{ id: string; image: Parameters<typeof toImage>[0] }>(sql`
    select k.id, coalesce(
                  (select ${imageJson(sql`md`, lang)} from store.media md where md.id = k.image_media_id),
                  (select ${imageJson(sql`md`, lang)}
                    from store.product_categories pc
                    join store.products p on p.id = pc.product_id and p.status = 'active'
                    join store.product_media pm on pm.product_id = p.id and pm.position = 0
                    join store.media md on md.id = pm.media_id
                   where pc.category_id = k.id order by pc.position, p.created_at desc limit 1)) as image
      from store.categories k where k.id = any(${sql.param(ids)}::uuid[])`);
  return Object.fromEntries(
    rows
      .map((r) => [r.id, toImage(r.image)])
      .filter((e): e is [string, StoreImage] => e[1] !== null),
  );
}

/** The homepage: the layout's sections, filled with their categories and first tabs' products. */
export async function homePage(
  tx: TenantTx,
  lang: Lang,
  theme: Theme,
): Promise<PageResult<HomeData>> {
  const data: HomeData = { categories: {}, tabs: {}, brands: {}, collections: {} };
  const tags = [storeTag(tx.tenantId), listsTag(tx.tenantId)];
  const products = async (sectionId: string, source: TabSource | undefined) => {
    const from = source ? tabListing(source) : null;
    if (!from) return;
    const listing = await listPublishedProducts(
      tx,
      lang,
      from.scope,
      parseListingQuery(
        new URLSearchParams(from.params),
        from.scope.type === 'all' ? 'collection' : from.scope.type,
      ),
      { pageSize: TAB_PRODUCTS, facets: false },
    );
    data.tabs[sectionId] = listing.items;
    tags.push(...cardTags(tx.tenantId, listing.items));
  };
  let categories: StoreCategory[] | null = null;
  let brands: StoreBrand[] | null = null;
  for (const section of theme.sections) {
    if (section.type === 'top_brands') {
      brands ??= (await storeBrands(tx, lang)).filter((b) => b.logo !== null);
      const all = brands;
      data.brands[section.id] = section.brandIds.length
        ? section.brandIds
            .map((id) => all.find((b) => b.id === id))
            .filter((b): b is StoreBrand => Boolean(b))
        : all;
    } else if (section.type === 'featured_categories') {
      categories ??= await storeCategories(tx, lang);
      const all = categories;
      const chosen = section.categories.length
        ? section.categories
            .map((c) => all.find((k) => k.id === c.id))
            .filter((c): c is StoreCategory => Boolean(c))
        : all.filter((c) => c.parentId === null).slice(0, 6);
      const pictures = new Map(section.categories.map((c) => [c.id, c.mediaId]));
      const images = await categoryImages(
        tx,
        lang,
        chosen.map((c) => c.id),
      );
      const media = await mediaImages(
        tx,
        lang,
        [...pictures.values()].filter((id): id is string => id !== null),
      );
      data.categories[section.id] = chosen.map((c) => {
        const own = pictures.get(c.id);
        return { ...c, image: (own ? media[own] : undefined) ?? images[c.id] ?? null };
      });
      const first = chosen[0];
      if (first) await products(section.id, { type: 'category', id: first.id });
    } else if (section.type === 'product_tabs' || section.type === 'product_grid') {
      await products(section.id, section.tabs[0]?.source);
    }
  }
  const collectionIds = theme.sections.flatMap((s) =>
    s.type === 'product_tabs' || s.type === 'product_grid'
      ? s.tabs.flatMap((t) => (t.source.type === 'collection' ? [t.source.id] : []))
      : [],
  );
  if (collectionIds.length)
    for (const c of await storeCollections(tx, lang, [...new Set(collectionIds)]))
      data.collections[c.id] = c.slug;
  return { data, tags };
}

/**
 * One product tab's products, for a tab the browser opens after the page
 * (theme-replacement-plan §5, D3): the same listing the homepage sends for a
 * first tab. Null for a source the browser draws itself.
 */
export async function tabProducts(
  tx: TenantTx,
  lang: Lang,
  source: TabSource,
): Promise<PageResult<ProductCard[]> | null> {
  const from = tabListing(source);
  if (!from) return null;
  const listing = await listPublishedProducts(
    tx,
    lang,
    from.scope,
    parseListingQuery(
      new URLSearchParams(from.params),
      from.scope.type === 'all' ? 'collection' : from.scope.type,
    ),
    { pageSize: TAB_PRODUCTS, facets: false },
  );
  return {
    data: listing.items,
    tags: [storeTag(tx.tenantId), listsTag(tx.tenantId), ...cardTags(tx.tenantId, listing.items)],
  };
}

export interface Suggestions {
  /** Categories whose name matches, by spelling or by sound (searchKey). */
  categories: StoreCategory[];
  products: ProductCard[];
  /** Matching products beyond those shown. */
  remaining: number;
}

/** Products shown under the search field; the rest are behind "more results". */
export const SUGGESTED_PRODUCTS = 5;

/**
 * Search suggestions (theme-replacement-plan D4, T1): the categories whose
 * names match the query, and the first products the search page would
 * list, within a category when one is chosen.
 */
export async function searchSuggestions(
  tx: TenantTx,
  lang: Lang,
  params: URLSearchParams,
): Promise<PageResult<Suggestions>> {
  const query = parseListingQuery(params, 'search');
  const tags = [storeTag(tx.tenantId), listsTag(tx.tenantId)];
  if (!query.q) return { data: { categories: [], products: [], remaining: 0 }, tags };
  const key = searchKey(query.q);
  const typed = searchText(query.q).split(/\s+/).filter(Boolean);
  // By spelling (every typed word starts a word of the name) or by sound.
  const spelled = (name: string) => {
    const words = searchText(name).split(/\s+/);
    return typed.every((t) => words.some((w) => w.startsWith(t)));
  };
  const categories = (await storeCategories(tx, lang))
    .filter((c) => spelled(c.name) || searchKeyMatches(searchKey(c.name), key))
    .slice(0, 5);
  const listing = await listPublishedProducts(
    tx,
    lang,
    { type: 'search', q: query.q },
    { ...query, page: 1 },
    { pageSize: SUGGESTED_PRODUCTS, facets: false },
  );
  return {
    data: {
      categories,
      products: listing.items,
      remaining: Math.max(0, listing.total - listing.items.length),
    },
    tags: [...tags, ...cardTags(tx.tenantId, listing.items)],
  };
}

/** Images by media ID, in the page's language. */
async function mediaImages(
  tx: TenantTx,
  lang: Lang,
  ids: string[],
): Promise<Record<string, StoreImage>> {
  if (!ids.length) return {};
  const { rows } = await tx.db.execute<{ id: string; image: Parameters<typeof toImage>[0] }>(sql`
    select md.id, ${imageJson(sql`md`, lang)} as image from store.media md
     where md.id = any(${sql.param(ids)}::uuid[])`);
  return Object.fromEntries(
    rows
      .map((r) => [r.id, toImage(r.image)])
      .filter((e): e is [string, StoreImage] => e[1] !== null),
  );
}

export type Found<T> = { found: T } | { redirect: string } | null;

export interface ProductPageData {
  product: StoreProduct;
  related: ProductCard[];
  /** The store's picks for this product ("You might also like"), in its order. */
  upSells: ProductCard[];
  /** Delivery, cash on delivery and returns, for the box beside the buy buttons. */
  facts: ShopFacts;
}

/** A product page: the product and related products, or a redirect for an old slug. */
export async function productPage(
  tx: TenantTx,
  lang: Lang,
  slug: string,
  options: { related: boolean } = { related: true },
): Promise<PageResult<Found<ProductPageData>>> {
  const hit = await publishedProductBySlug(tx, lang, slug);
  if (!hit || 'redirect' in hit)
    return { data: hit, tags: [storeTag(tx.tenantId), listsTag(tx.tenantId)] };
  const related = options.related ? await relatedProducts(tx, lang, hit.found) : [];
  const upSells = await upSellProducts(tx, lang, hit.found.id);
  const facts = await shopFacts(tx);
  return {
    data: { found: { product: hit.found, related, upSells, facts } },
    // Related products' tags too, so an archived one never stays linked for a day;
    // the legal tag for the delivery, COD and returns box.
    tags: [
      storeTag(tx.tenantId),
      legalTag(tx.tenantId),
      productTag(tx.tenantId, hit.found.id),
      ...cardTags(tx.tenantId, related),
      ...cardTags(tx.tenantId, upSells),
    ],
  };
}

export interface ListingPageData<T> {
  entity: T;
  listing: Listing;
  query: ListingQuery;
  /** The store's newest products, for the listing's sidebar. */
  latest: ProductCard[];
}

/** Products beside a listing: the newest few. */
export const LATEST_PRODUCTS = 5;

async function latestCards(tx: TenantTx, lang: Lang): Promise<ProductCard[]> {
  const listing = await listPublishedProducts(
    tx,
    lang,
    { type: 'all' },
    parseListingQuery(new URLSearchParams('sort=newest'), 'collection'),
    { pageSize: LATEST_PRODUCTS, facets: false },
  );
  return listing.items;
}

const listingTags = (tenantId: string, listing: Listing) => [
  storeTag(tenantId),
  listsTag(tenantId),
  ...cardTags(tenantId, listing.items),
];

/** A category page: the category, its children's links come from the layout's menu. */
export async function categoryPage(
  tx: TenantTx,
  lang: Lang,
  slug: string,
  query: ListingQuery,
): Promise<PageResult<Found<ListingPageData<StoreCategory>>>> {
  const hit = await publishedCategoryBySlug(tx, lang, slug);
  if (!hit || 'redirect' in hit)
    return { data: hit, tags: [storeTag(tx.tenantId), listsTag(tx.tenantId)] };
  const listing = await listPublishedProducts(
    tx,
    lang,
    { type: 'category', categoryId: hit.found.id },
    query,
  );
  const latest = await latestCards(tx, lang);
  return {
    data: { found: { entity: hit.found, listing, query, latest } },
    tags: [...listingTags(tx.tenantId, listing), ...cardTags(tx.tenantId, latest)],
  };
}

export async function collectionPage(
  tx: TenantTx,
  lang: Lang,
  slug: string,
  query: ListingQuery,
): Promise<PageResult<Found<ListingPageData<StoreCollection>>>> {
  const hit = await publishedCollectionBySlug(tx, lang, slug);
  if (!hit || 'redirect' in hit)
    return { data: hit, tags: [storeTag(tx.tenantId), listsTag(tx.tenantId)] };
  const listing = await listPublishedProducts(
    tx,
    lang,
    { type: 'collection', collectionId: hit.found.id },
    query,
  );
  const latest = await latestCards(tx, lang);
  return {
    data: { found: { entity: hit.found, listing, query, latest } },
    tags: [...listingTags(tx.tenantId, listing), ...cardTags(tx.tenantId, latest)],
  };
}

export async function brandPage(
  tx: TenantTx,
  lang: Lang,
  slug: string,
  query: ListingQuery,
): Promise<PageResult<Found<ListingPageData<StoreBrand>>>> {
  const hit = await publishedBrandBySlug(tx, lang, slug);
  if (!hit || 'redirect' in hit)
    return { data: hit, tags: [storeTag(tx.tenantId), listsTag(tx.tenantId)] };
  const listing = await listPublishedProducts(
    tx,
    lang,
    { type: 'brand', valueId: hit.found.id },
    query,
  );
  const latest = await latestCards(tx, lang);
  return {
    data: { found: { entity: hit.found, listing, query, latest } },
    tags: [...listingTags(tx.tenantId, listing), ...cardTags(tx.tenantId, latest)],
  };
}

/** The most products a shopper compares at once (theme-replacement-plan D4, T3). */
export const MAX_COMPARE = 4;

export interface CompareItem {
  card: ProductCard;
  specifications: StoreSpecification[];
}

/**
 * The products a shopper compares, kept in their browser: each active one's
 * card and specifications, in the order asked. Unknown or inactive ones are
 * left out, so the browser can forget them.
 */
export async function compareProducts(
  tx: TenantTx,
  lang: Lang,
  ids: readonly string[],
): Promise<PageResult<CompareItem[]>> {
  const wanted = [...new Set(ids)].slice(0, MAX_COMPARE);
  const cards = await productCards(tx, lang, wanted);
  const items: CompareItem[] = [];
  for (const card of cards) {
    const product = await publishedProduct(tx, lang, card.id);
    if (product) items.push({ card, specifications: product.specifications });
  }
  return { data: items, tags: [storeTag(tx.tenantId), ...cardTags(tx.tenantId, cards)] };
}

/** At most this many cart lines ask for cross-sells. */
export const MAX_CROSS_SELL_SOURCES = 50;

/** The cross-sells of the products in a cart, for the cart page's "You might also like". */
export async function cartCrossSells(
  tx: TenantTx,
  lang: Lang,
  productIds: readonly string[],
): Promise<PageResult<ProductCard[]>> {
  const ids = [...new Set(productIds)].slice(0, MAX_CROSS_SELL_SOURCES);
  const cards = await crossSellProducts(tx, lang, ids);
  return {
    data: cards,
    tags: [
      storeTag(tx.tenantId),
      ...ids.map((id) => productTag(tx.tenantId, id)),
      ...cardTags(tx.tenantId, cards),
    ],
  };
}

/** Every brand with active products, for the brands page (theme-replacement-plan D5). */
export async function brandsPage(
  tx: TenantTx,
  lang: Lang,
): Promise<PageResult<Found<StoreBrand[]>>> {
  return {
    data: { found: await storeBrands(tx, lang) },
    tags: [storeTag(tx.tenantId), listsTag(tx.tenantId)],
  };
}

/** A picture per category for the categories page: from its products, like the homepage's. */
export async function categoriesPage(
  tx: TenantTx,
  lang: Lang,
): Promise<PageResult<Found<Record<string, StoreImage | null>>>> {
  const top = (await storeCategories(tx, lang)).filter((c) => c.parentId === null);
  return {
    data: {
      found: await categoryImages(
        tx,
        lang,
        top.map((c) => c.id),
      ),
    },
    tags: [storeTag(tx.tenantId), listsTag(tx.tenantId)],
  };
}

/** Search results; an empty query lists nothing (the page shows the search box). */
export async function searchPage(
  tx: TenantTx,
  lang: Lang,
  query: ListingQuery,
): Promise<
  PageResult<{
    listing: Listing | null;
    query: ListingQuery;
    suggestion: string | null;
    latest: ProductCard[];
  }>
> {
  const latest = await latestCards(tx, lang);
  const latestTags = cardTags(tx.tenantId, latest);
  if (!query.q)
    return {
      data: { listing: null, query, suggestion: null, latest },
      tags: [storeTag(tx.tenantId), listsTag(tx.tenantId), ...latestTags],
    };
  const listing = await listPublishedProducts(tx, lang, { type: 'search', q: query.q }, query);
  // Nothing found: "Did you mean" from the store's own words.
  const suggestion = listing.total === 0 ? await didYouMean(tx, lang, query.q) : null;
  return {
    data: { listing, query, suggestion, latest },
    tags: [...listingTags(tx.tenantId, listing), ...latestTags],
  };
}

export async function staticPage(
  tx: TenantTx,
  lang: Lang,
  slug: string,
  platformName = 'managemind',
): Promise<PageResult<Found<StorePage>>> {
  const hit = await publishedPageBySlug(tx, lang, slug, { platformName });
  const tags = [storeTag(tx.tenantId)];
  if (hit && 'found' in hit) {
    tags.push(pageTag(tx.tenantId, hit.found.id));
    if (hit.found.followsTemplate) tags.push(legalTag(tx.tenantId));
  } else tags.push(listsTag(tx.tenantId));
  return { data: hit, tags };
}

export interface SitemapEntry {
  slugs: Partial<Record<Locale, string>>;
  updatedAt: string;
}

/** One sitemap's entries, with each entity's slug in every language (§3.6); at most 50,000. */
export async function sitemapPart(
  tx: TenantTx,
  part: SitemapPart,
): Promise<PageResult<SitemapEntry[]>> {
  const sources: Record<SitemapPart, ReturnType<typeof sql>> = {
    products: sql`select json_object_agg(t.locale, t.slug) as slugs, max(p.updated_at) as "updatedAt"
      from store.products p join store.product_translations t on t.product_id = p.id
     where p.status = 'active' group by p.id order by max(p.updated_at) desc`,
    categories: sql`select json_object_agg(t.locale, t.slug) as slugs, max(k.updated_at) as "updatedAt"
      from store.categories k join store.category_translations t on t.category_id = k.id
     group by k.id order by max(k.updated_at) desc`,
    collections: sql`select json_object_agg(t.locale, t.slug) as slugs, max(c.updated_at) as "updatedAt"
      from store.collections c join store.collection_translations t on t.collection_id = c.id
     where c.published group by c.id order by max(c.updated_at) desc`,
    brands: sql`select json_object_agg(t.locale, t.slug) as slugs,
        (select max(p.updated_at) from store.product_attributes pa
           join store.products p on p.id = pa.product_id and p.status = 'active'
          where pa.value_id = v.id) as "updatedAt"
      from store.attribute_values v
      join store.attributes a on a.id = v.attribute_id and a.key = 'brand' and a.visible
      join store.attribute_value_translations t on t.value_id = v.id and t.slug is not null
     where exists (select 1 from store.product_attributes pa
                     join store.products p on p.id = pa.product_id and p.status = 'active'
                    where pa.value_id = v.id)
     group by v.id order by v.position`,
    pages: sql`select json_object_agg(t.locale, t.slug) as slugs, max(pg.updated_at) as "updatedAt"
      from store.pages pg join store.page_translations t on t.page_id = pg.id
     where pg.published group by pg.id order by max(pg.updated_at) desc`,
  };
  const { rows } = await tx.db.execute<{ slugs: SitemapEntry['slugs']; updatedAt: string }>(
    sql`${sources[part]} limit 50000`,
  );
  return {
    data: rows.map((r) => ({ slugs: r.slugs, updatedAt: new Date(r.updatedAt).toISOString() })),
    tags: [storeTag(tx.tenantId), listsTag(tx.tenantId)],
  };
}

/** A theme link as the storefront needs it: a route and slug, a search, a URL, or nothing. */
export type ResolvedLink =
  | { kind: 'product' | 'category' | 'collection' | 'page'; slug: string }
  | { kind: 'search'; q: string }
  | { kind: 'url'; url: string };

export function resolveLink(
  link: ThemeLink | null | undefined,
  links: LinkTargets,
): ResolvedLink | null {
  if (!link) return null;
  if (link.type === 'url') return { kind: 'url', url: link.url };
  if (link.type === 'search') return { kind: 'search', q: link.q };
  const slug = links[link.type][link.id];
  return slug ? { kind: link.type, slug } : null;
}
