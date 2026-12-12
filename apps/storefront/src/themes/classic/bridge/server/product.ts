// The product page's data in the template's shapes (its data/product-pages
// JSON): FleetCart's product with its variations and variants, the gallery,
// the specification table and related cards. Server only.
//
// - Options become variations, and each option value's ID is its uid; a
//   variant's `uids` are its values' IDs sorted and joined by ".", as the
//   variations mixin looks them up.
// - Each variant's media is its own photo first, then the product's others,
//   so choosing a variant shows its photo without repeating it; the
//   product's own media is empty when it has options.
// - We keep no stock counts on the storefront: stock is in or out.
import type {
  ProductPageData,
  StoreImage,
  StoreProduct,
  StoreSpecification,
  StoreVariant,
} from '@managemind/core';
import { renderRichText } from '@managemind/shared/rich-text';
import { number } from '../../../../lib/format';
import type { PageContext } from '../../../../lib/page';
import { type FleetCard, fleetCard, fleetFile, money } from '../fleet';
import { serverFmt } from './home';

/** The gallery's photo width; thumbnails and zoom use their own. */
const PREVIEW = 800;
const THUMB = 200;

export interface GalleryImage {
  path: string;
  srcset: string;
  thumb: string;
  zoom: string;
}

const path = (image: StoreImage, width: number): string => {
  const file = fleetFile(image, width);
  return Array.isArray(file) ? '' : file.path;
};

const galleryImage = (image: StoreImage): GalleryImage => {
  const file = fleetFile(image, PREVIEW);
  return {
    path: Array.isArray(file) ? '' : file.path,
    srcset: Array.isArray(file) ? '' : file.srcset,
    thumb: path(image, THUMB),
    zoom: `/media/${image.files.at(-1)?.file}`,
  };
};

/** A specification's value as text: a number in the page's digits with its unit, yes or no. */
function specValue(ctx: PageContext, s: StoreSpecification): string {
  if (s.type === 'number' && s.number !== null)
    return `${number(s.number, ctx.d)}${s.unit ? ` ${s.unit}` : ''}`;
  if (s.type === 'boolean' && s.boolean !== null)
    return s.boolean ? ctx.t('product.yes') : ctx.t('product.no');
  return s.values.join(', ');
}

/** The variant a product page opens with: the first in stock, else the first. */
export const defaultVariant = (product: StoreProduct): StoreVariant | undefined =>
  product.variants.find((v) => v.available) ?? product.variants[0];

/** A variant's photos: its own first, then the product's others. */
function variantImages(product: StoreProduct, variant: StoreVariant | undefined) {
  const own = variant?.imageMediaId
    ? product.media.find((m) => m.id === variant.imageMediaId)
    : undefined;
  return own ? [own, ...product.media.filter((m) => m !== own)] : product.media;
}

export function productView(ctx: PageContext, data: ProductPageData) {
  const f = serverFmt(ctx);
  const { product } = data;
  const hasOptions = product.options.length > 0;
  const first = defaultVariant(product);

  const prices = (v: StoreVariant | undefined) => {
    const price = v?.price ?? 0;
    const onSale = v?.compareAtPrice != null && v.compareAtPrice > price;
    return {
      price: money(f, onSale ? (v?.compareAtPrice as number) : price),
      special_price: onSale ? money(f, price) : null,
      selling_price: money(f, price),
      has_percentage_special_price: false,
      is_in_stock: v?.available ?? false,
      is_out_of_stock: !(v?.available ?? false),
      does_manage_stock: false,
      qty: null,
      is_active: v !== undefined,
      sku: v?.sku ?? null,
    };
  };

  const variants = product.variants.map((v) => {
    const images = variantImages(product, v);
    return {
      id: v.id,
      uid: v.id,
      uids: [...v.optionValueIds].sort().join('.'),
      name: product.options
        .map((o) => o.values.find((x) => v.optionValueIds.includes(x.id))?.label)
        .filter(Boolean)
        .join(' / '),
      ...prices(v),
      media: images.map((m) => ({ path: path(m, PREVIEW) })),
      base_image: images[0] ? fleetFile(images[0]) : [],
    };
  });
  const variant = hasOptions ? (variants.find((v) => v.id === first?.id) ?? null) : null;

  const categories = product.categoryIds
    .map((id) => ctx.layout.categories.find((c) => c.id === id))
    .filter((c) => c !== undefined)
    .map((c) => ({ id: c.id, name: c.name, slug: c.slug }));

  const fleetProduct = {
    id: product.id,
    slug: product.slug,
    name: product.title,
    brand: product.brand,
    short_description: null,
    description: product.description ? renderRichText(product.description) : '',
    meta: { meta_title: product.seoTitle, meta_description: product.seoDescription },
    ...prices(first),
    variant,
    variants: hasOptions ? variants : [],
    variations: product.options.map((o, i) => ({
      id: o.id,
      uid: o.id,
      name: o.name,
      // The template's own colour dots for an option the store shows as colours.
      type: o.display === 'color' && o.values.every((v) => v.color) ? 'color' : 'text',
      position: i,
      values: o.values.map((v, j) => ({
        id: v.id,
        uid: v.id,
        label: v.label,
        color: v.color,
        position: j,
      })),
    })),
    // FleetCart's custom options (text fields, checkboxes): we have none.
    options: [],
    media: hasOptions ? [] : product.media.map((m) => ({ path: path(m, PREVIEW) })),
    base_image: product.media[0] ? fleetFile(product.media[0]) : [],
    categories,
    tags: [],
    attributes: product.specifications
      .map((s) => ({ name: s.name, value: specValue(ctx, s) }))
      .filter((s) => s.value)
      .map((s) => ({
        name: s.name,
        values: [{ value: s.value }],
        attribute: { attribute_set: { name: ctx.t('product.specifications') } },
      })),
    reviews: [],
    rating_percent: null,
    is_in_flash_sale: false,
    is_new: false,
  };

  // The product's card, for recently viewed and the cart's single variant.
  const live = product.variants.map((v) => v.price);
  const card: FleetCard = fleetCard(f, {
    id: product.id,
    slug: product.slug,
    title: product.title,
    priceMin: live.length ? Math.min(...live) : null,
    priceMax: live.length ? Math.max(...live) : null,
    compareAt: first?.compareAtPrice ?? null,
    available: product.variants.some((v) => v.available),
    brand: product.brand,
    image: product.media[0] ?? null,
    variantId: product.variants.length === 1 ? (product.variants[0]?.id ?? null) : null,
  });

  return {
    product: fleetProduct,
    item: variant ?? fleetProduct,
    gallery: variantImages(product, first).map(galleryImage),
    related: data.related.map((c) => fleetCard(f, c)),
    upSells: data.upSells.map((c) => fleetCard(f, c)),
    categories,
    card,
  };
}

export type ProductView = ReturnType<typeof productView>;
