// Storefront URLs (phase-3-plan §3.3). The store's default language is at the
// root and the other under a prefix: /products/লাল-শাড়ি and
// /en/products/red-saree. No zod here: the storefront runs this on every
// request.
import { normalizeKey } from '../catalog/text';
import type { Locale } from '../money';

export type StoreRoute =
  | { kind: 'home' }
  | { kind: 'product'; slug: string }
  | { kind: 'category'; slug: string }
  | { kind: 'collection'; slug: string }
  | { kind: 'page'; slug: string }
  | { kind: 'brand'; slug: string }
  | { kind: 'search' }
  | { kind: IndexKind }
  | { kind: ShellKind };
export type RouteKind = StoreRoute['kind'];
export type SlugRouteKind = Exclude<RouteKind, 'home' | 'search' | IndexKind | ShellKind>;

/**
 * Store pages with no slug that are cached and indexed like the others
 * (theme-replacement-plan D5): every category, every brand, the contact page.
 */
export const INDEX_PATHS = {
  categories: 'categories',
  brands: 'brands',
  contact: 'contact',
} as const;
export type IndexKind = keyof typeof INDEX_PATHS;
const INDEX_BY_PATH = Object.fromEntries(
  Object.entries(INDEX_PATHS).map(([kind, path]) => [path, kind]),
) as Record<string, IndexKind>;
export const isIndex = (route: StoreRoute): route is { kind: IndexKind } =>
  route.kind in INDEX_PATHS;

/**
 * Shopper pages (phase-4-plan §3.16): cached shells with no personal data,
 * whose scripts call /api/*. noindex, and disallowed in robots.txt.
 */
export const SHELL_PATHS = {
  cart: 'cart',
  checkout: 'checkout',
  thanks: 'orders/thanks',
  track: 'track',
  account: 'account',
  /** The SMS link to confirm or cancel an order (phase-6-plan §3.7); its code is the fragment. */
  confirm: 'c',
  /** Meta Shops' checkout URL (phase-9-plan §3.1.5): the cart in the query, then checkout. */
  metaCheckout: 'checkout/meta',
  /** The products a shopper compares, kept in their browser (theme-replacement-plan D4). */
  compare: 'compare',
} as const;
export type ShellKind = keyof typeof SHELL_PATHS;

/**
 * The account's pages (theme-replacement-plan D5): /account/<tab>, and one of
 * the shopper's orders at /account/orders/<number>. All are the account
 * shell; its script reads the tab from the path.
 */
/** The account's pages after /account; sign-in is the signed-out shopper's screen. */
export const ACCOUNT_TABS = ['orders', 'addresses', 'profile', 'wishlist', 'sign-in'] as const;
export type AccountTab = 'dashboard' | (typeof ACCOUNT_TABS)[number] | 'order';

/** Which account page a path is (after the language prefix), or null. */
export function accountTab(pathname: string): AccountTab | null {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[0] === 'bn' || segments[0] === 'en') segments.shift();
  if (segments[0] !== SHELL_PATHS.account) return null;
  const tab = ACCOUNT_TABS.find((t) => t === segments[1]);
  if (segments.length === 1) return 'dashboard';
  if (tab && segments.length === 2) return tab;
  if (tab === 'orders' && segments.length === 3 && segments[2]) return 'order';
  return null;
}
const SHELL_BY_PATH = Object.fromEntries(
  Object.entries(SHELL_PATHS).map(([kind, path]) => [path, kind]),
) as Record<string, ShellKind>;
export const isShell = (route: StoreRoute): route is { kind: ShellKind } =>
  route.kind in SHELL_PATHS;

/** Path segment of each slug route. */
export const ROUTE_SEGMENTS: Record<SlugRouteKind, string> = {
  product: 'products',
  category: 'categories',
  collection: 'collections',
  page: 'pages',
  brand: 'brands',
};
const KIND_BY_SEGMENT = Object.fromEntries(
  Object.entries(ROUTE_SEGMENTS).map(([kind, segment]) => [segment, kind]),
) as Record<string, SlugRouteKind>;

/** Listing pages: their filters, sort and page are query parameters (§3.3). */
export const LISTING_KINDS: readonly RouteKind[] = ['category', 'collection', 'brand', 'search'];

export const SITEMAP_PARTS = ['products', 'categories', 'collections', 'brands', 'pages'] as const;
export type SitemapPart = (typeof SITEMAP_PARTS)[number];

export type ParsedPath =
  | { type: 'route'; locale: Locale | null; route: StoreRoute }
  | { type: 'sitemap'; part: SitemapPart | null }
  | { type: 'robots' }
  | { type: 'not_found' };

/** A path segment, decoded and normalized like stored slugs (NFC, lowercase), or null. */
function decodeSlug(segment: string): string | null {
  try {
    const slug = normalizeKey(decodeURIComponent(segment));
    return slug && !slug.includes('/') && [...slug].length <= 120 ? slug : null;
  } catch {
    return null;
  }
}

/**
 * The route a path asks for, with its language prefix, if any (`locale`
 * null means no prefix: the store's default language). Works without
 * knowing the store, so the cache can be checked before anything else.
 */
export function parseStorePath(pathname: string): ParsedPath {
  if (pathname === '/robots.txt') return { type: 'robots' };
  if (pathname === '/sitemap.xml') return { type: 'sitemap', part: null };
  const sitemap = /^\/sitemap-([a-z]+)\.xml$/.exec(pathname);
  if (sitemap) {
    const part = SITEMAP_PARTS.find((p) => p === sitemap[1]);
    return part ? { type: 'sitemap', part } : { type: 'not_found' };
  }

  const segments = pathname.split('/').filter(Boolean);
  let locale: Locale | null = null;
  if (segments[0] === 'bn' || segments[0] === 'en') {
    locale = segments[0];
    segments.shift();
  }
  if (segments.length === 0) return { type: 'route', locale, route: { kind: 'home' } };
  if (segments.length === 1 && segments[0] === 'search') {
    return { type: 'route', locale, route: { kind: 'search' } };
  }
  if (segments[0] === SHELL_PATHS.account && segments.length > 1) {
    return accountTab(pathname)
      ? { type: 'route', locale, route: { kind: 'account' } }
      : { type: 'not_found' };
  }
  const index = segments.length === 1 ? INDEX_BY_PATH[segments[0] ?? ''] : undefined;
  if (index) return { type: 'route', locale, route: { kind: index } };
  const shell = SHELL_BY_PATH[segments.join('/')];
  if (shell) return { type: 'route', locale, route: { kind: shell } };
  const kind = KIND_BY_SEGMENT[segments[0] ?? ''];
  if (kind && segments.length === 2) {
    const slug = decodeSlug(segments[1] ?? '');
    if (slug) return { type: 'route', locale, route: { kind, slug } as StoreRoute };
  }
  return { type: 'not_found' };
}

/** A route's path under a language prefix ('' for none). */
function withPrefix(route: StoreRoute, prefix: string): string {
  switch (route.kind) {
    case 'home':
      return prefix || '/';
    case 'search':
      return `${prefix}/search`;
    case 'cart':
    case 'checkout':
    case 'thanks':
    case 'track':
    case 'account':
    case 'confirm':
    case 'metaCheckout':
    case 'compare':
      return `${prefix}/${SHELL_PATHS[route.kind]}`;
    case 'categories':
    case 'brands':
    case 'contact':
      return `${prefix}/${INDEX_PATHS[route.kind]}`;
    default:
      return `${prefix}/${ROUTE_SEGMENTS[route.kind]}/${encodeURIComponent(route.slug)}`;
  }
}

/** The path of a route in a language: no prefix for the store's default language. */
export const storePath = (route: StoreRoute, locale: Locale, defaultLocale: Locale): string =>
  withPrefix(route, locale === defaultLocale ? '' : `/${locale}`);

/**
 * The canonical form of a path, keeping its prefix as requested: slugs
 * decoded, normalized and re-encoded, no trailing slash. Null for paths
 * that aren't store pages. The cache keys on it.
 */
export function canonicalPath(pathname: string): string | null {
  const parsed = parseStorePath(pathname);
  if (parsed.type === 'robots') return '/robots.txt';
  if (parsed.type === 'sitemap')
    return parsed.part ? `/sitemap-${parsed.part}.xml` : '/sitemap.xml';
  if (parsed.type !== 'route') return null;
  return withPrefix(parsed.route, parsed.locale ? `/${parsed.locale}` : '');
}

export const absoluteUrl = (host: string, path: string): string => `https://${host}${path}`;

/** A product image's URL on the store's host; files are `<sha256>.<ext>` (Phase 2). */
export const mediaPath = (file: string): string => `/media/${file}`;
