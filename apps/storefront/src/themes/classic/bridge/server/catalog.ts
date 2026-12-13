// The listing page's data in the template's shapes (its data/catalog.json):
// the category tree for the sidebar, and what the bridge's /products route
// needs to answer the first request from the page (D3).
import type { Listing, ProductCard, StoreCategory } from '@managemind/core';
import type { ListingQuery } from '@managemind/shared/storefront/listing';
import { fileFor, type PageContext } from '../../../../lib/page';
import { fleetCard, fleetListing } from '../fleet';
import { serverFmt } from './home';

/** FleetCart's category banner: a file, or Laravel's empty file [] for none. */
export type FleetBanner = { path: string; width: number; height: number } | never[];

/** A category's banner at the listing's width (the results column, up to about 1000 px). */
export const fleetBanner = (c: StoreCategory): FleetBanner =>
  c.banner ? { path: fileFor(c.banner, 1000), width: c.banner.width, height: c.banner.height } : [];

export interface TreeNode {
  id: string;
  name: string;
  slug: string;
  banner: FleetBanner;
  items: TreeNode[];
}

/** The store's categories as the sidebar's tree. */
export function categoryTree(ctx: PageContext): TreeNode[] {
  const all = ctx.layout.categories;
  const node = (c: StoreCategory): TreeNode => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    banner: fleetBanner(c),
    items: all.filter((x) => x.parentId === c.id).map(node),
  });
  return all.filter((c) => c.parentId === null).map(node);
}

/** What FleetCart.data.mm carries for the bridge's /products route. */
export interface ListingSeed {
  kind: 'category' | 'collection' | 'brand' | 'search';
  /** The category, collection or brand page's own slug. */
  slug: string | null;
  /** The parameters the page was rendered with, and its answer. */
  query: ListingQuery;
  first: ReturnType<typeof fleetListing>;
}

export function listingSeed(
  ctx: PageContext,
  kind: ListingSeed['kind'],
  slug: string | null,
  listing: Listing | null,
  query: ListingQuery,
  perPage: number,
): ListingSeed {
  return { kind, slug, query, first: fleetListing(serverFmt(ctx), listing, perPage) };
}

export const latestCards = (ctx: PageContext, cards: ProductCard[]) =>
  cards.map((c) => fleetCard(serverFmt(ctx), c));
