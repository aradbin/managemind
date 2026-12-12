// Our data in FleetCart's shapes (theme-replacement-plan §5): product cards,
// the cart and Money, as the template's scripts and components read them.
// No DOM and no request state, so the server (first products sent with the
// page, D3) and the browser (the bridge's answers) map them the same way.
// Amounts: ours are poisha; FleetCart's Money amounts are taka.
import type { Cart, CartLine } from '../../../lib/client/cart';
import type { Localized } from '../../../lib/client/format';

/** What a mapper needs from the page: digits and language. */
export interface Fmt {
  /** Poisha as "৳1,499" in the page's digits. */
  money: (poisha: number) => string;
  /** A localized text in the page's language, else the store's default. */
  pick: (text: Localized | null | undefined) => string;
}

export interface Money {
  amount: number;
  formatted: string;
  currency: string;
  inCurrentCurrency: { amount: number; formatted: string; currency: string };
}

export const money = (f: Fmt, poisha: number): Money => {
  const amount = poisha / 100;
  const formatted = f.money(poisha);
  return {
    amount,
    formatted,
    currency: 'BDT',
    inCurrentCurrency: { amount, formatted, currency: 'BDT' },
  };
};

export interface ImageFiles {
  files: { width: number; file: string }[];
}

/** FleetCart's media file: `[]` when there is none, as Laravel serializes it. */
export type FleetFile = { path: string; srcset: string } | never[];

export function fleetFile(image: ImageFiles | null | undefined, width = 400): FleetFile {
  if (!image?.files.length) return [];
  const file = image.files.find((x) => x.width >= width) ?? image.files[image.files.length - 1];
  return {
    path: `/media/${file?.file}`,
    srcset: image.files.map((x) => `/media/${x.file} ${x.width}w`).join(', '),
  };
}

/** Our product card (packages/core ProductCard), as the fields the cards use. */
export interface OurCard {
  id: string;
  slug: string;
  title: string;
  priceMin: number | null;
  priceMax: number | null;
  compareAt: number | null;
  available: boolean;
  brand: string | null;
  image: ImageFiles | null;
  variantId: string | null;
}

/** FleetCart's ProductCardData, plus our variant for "Add to cart". */
export function fleetCard(f: Fmt, card: OurCard) {
  const min = card.priceMin ?? 0;
  const onSale = card.compareAt !== null && card.compareAt > min;
  const regular = onSale ? (card.compareAt as number) : min;
  const range = card.priceMax !== null && card.priceMax !== min;
  return {
    id: card.id,
    slug: card.slug,
    name: card.title,
    // Cards add a product straight to the cart only when it has one variant;
    // otherwise they lead to the product page to choose (options_count > 0).
    variant: null,
    options_count: card.variantId ? 0 : 1,
    mm_variant_id: card.variantId,
    media: [],
    base_image: fleetFile(card.image),
    price: money(f, regular),
    special_price: onSale ? money(f, min) : null,
    selling_price: money(f, min),
    formatted_price: range ? `${f.money(min)} – ${f.money(card.priceMax as number)}` : f.money(min),
    has_percentage_special_price: false,
    is_in_stock: card.available,
    is_out_of_stock: !card.available,
    does_manage_stock: false,
    is_new: false,
    is_in_flash_sale: false,
    attributes: [],
    rating_percent: null,
    reviews_count: 0,
    brand: card.brand,
  };
}
export type FleetCard = ReturnType<typeof fleetCard>;

function fleetCartItem(f: Fmt, line: CartLine) {
  const image = fleetFile(line.image, 200);
  const manages = line.maxQuantity !== null;
  const product = {
    id: line.productId,
    slug: f.pick(line.slugs),
    name: f.pick(line.title),
    variant: null,
    base_image: image,
    media: [],
    is_in_stock: line.problem !== 'unavailable',
    is_out_of_stock: line.problem === 'unavailable',
    does_manage_stock: manages,
    qty: line.maxQuantity,
  };
  const variations = Object.fromEntries(
    line.optionLabels.map((label, i) => [
      String(i),
      { id: i, name: f.pick(line.optionNames?.[i]), values: [{ label: f.pick(label) }] },
    ]),
  );
  return {
    id: line.variantId,
    qty: line.quantity,
    product,
    variant: null,
    item: product,
    variations,
    options: {},
    unitPrice: money(f, line.unitPrice),
    total: money(f, line.total),
    /** Why the line can't be ordered as it is (ours: unavailable, stock, limit). */
    problem: line.problem,
    /** That reason as a sentence, set by the bridge's cart route (it has the messages). */
    problem_message: null as string | null,
  };
}

/**
 * FleetCart's CartResponse. Its total is worked out in the browser as
 * subtotal − coupon + taxes + shipping, so every discount of ours (codes,
 * automatic promotions, the delivery discount, rounding) goes into the
 * coupon's value, and the totals still add up to our total.
 */
export function fleetCart(f: Fmt, cart: Cart) {
  const t = cart.totals;
  const taxes =
    !t.vatIncluded && t.vatTotal > 0 ? [{ name: 'VAT', amount: money(f, t.vatTotal) }] : [];
  const tax = taxes.length ? t.vatTotal : 0;
  // The delivery discount stays with delivery, as FleetCart's free shipping.
  const shipping = Math.max(0, t.deliveryFee - t.deliveryDiscount);
  const freeShipping = t.deliveryFee > 0 && shipping === 0;
  const discount = t.subtotal + tax + shipping - t.total;
  const code = cart.code?.status === 'applied' ? cart.code.code : null;
  // The chosen area's delivery zone is the one shipping method.
  const zone = cart.zone
    ? {
        name: 'zone',
        label: [f.pick(cart.zone.name), f.pick(cart.zone.estimate)].filter(Boolean).join(' · '),
        cost: money(f, freeShipping ? t.deliveryFee : shipping),
      }
    : null;
  return {
    items: Object.fromEntries(cart.lines.map((l) => [l.variantId, fleetCartItem(f, l)])),
    quantity: cart.itemCount,
    availableShippingMethods: zone ? { zone } : {},
    subTotal: money(f, t.subtotal),
    shippingMethodName: zone ? 'zone' : null,
    shippingCost: money(f, shipping),
    coupon:
      code || discount !== 0 || freeShipping
        ? { code: code ?? '', value: money(f, discount), free_shipping: freeShipping }
        : {},
    taxes,
    total: money(f, t.total),
    /** Ours, for what FleetCart's cart has no place for. */
    mm: cart,
  };
}
export type FleetCartResponse = ReturnType<typeof fleetCart>;

/** Our listing (packages/core Listing), as the fields the products page uses. */
export interface OurListing {
  items: OurCard[];
  total: number;
  page: number;
  pageCount: number;
  facets: {
    price: { min: number; max: number } | null;
    groups: {
      type: 'attribute' | 'option';
      key: string;
      name: string;
      values: { key: string; label: string }[];
    }[];
  } | null;
}

/** A listing's facets as FleetCart's filters: `a.`/`o.` keys, labels shown. */
export function fleetFilters(listing: OurListing | null) {
  return (listing?.facets?.groups ?? []).map((g) => ({
    id: `${g.type === 'attribute' ? 'a' : 'o'}.${g.key}`,
    name: g.name,
    slug: `${g.type === 'attribute' ? 'a' : 'o'}.${g.key}`,
    values: g.values.map((v) => ({ id: v.key, value: v.label })),
  }));
}

/** FleetCart's GET /products answer: a page of cards, the price range and the filters. */
export function fleetListing(fmt: Fmt, listing: OurListing | null, perPage: number) {
  const items = listing?.items ?? [];
  const total = listing?.total ?? 0;
  const page = listing?.page ?? 1;
  const from = items.length ? (page - 1) * perPage + 1 : null;
  const price = listing?.facets?.price ?? null;
  return {
    products: {
      data: items.map((c) => fleetCard(fmt, c)),
      total,
      current_page: page,
      last_page: listing?.pageCount ?? 1,
      per_page: perPage,
      from,
      to: from === null ? null : from + items.length - 1,
    },
    price_range: price
      ? { min: Math.floor(price.min / 100), max: Math.ceil(price.max / 100) }
      : { min: 0, max: 0 },
    attributes: fleetFilters(listing),
  };
}
