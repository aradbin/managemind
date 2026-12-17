// What the import's two write paths share (generic-import-plan §4.3): the
// chunk's context, row errors, and how a file's product finds the store's.
// `service.ts` writes one product at a time; `batch.ts` writes a chunk's
// products together and falls back to the first when the database refuses.
import { schema } from '@managemind/db';
import { AppError, toLatinDigits, uuidv7 } from '@managemind/shared';
import {
  BRAND_ATTRIBUTE_KEY,
  CATALOG_LIMITS,
  isCatalogSlug,
  normalizeKey,
  type ProductAttributeInput,
} from '@managemind/shared/catalog';
import {
  type ImportMessageKey,
  type ImportProduct,
  type ImportVariant,
  importMessage,
  parseBooleanCell,
} from '@managemind/shared/catalog/import';
import { sql } from 'drizzle-orm';
import { ensureAttributeValue } from '../catalog/attributes';
import { writeNameTranslations } from '../catalog/collections';
import { invalid, type Locale, pgError } from '../catalog/common';
import type { OnHandTarget } from '../inventory/service';
import { emit } from '../outbox';
import type { CostChange } from '../purchasing/costs';
import type { TenantTx } from '../tenant';

export type ImportError = { row: number; field: string; code: string; message: string };
export interface ChunkContext {
  jobId: string;
  locale: Locale;
  vatCategories: string[];
  withCost: boolean;
  withStock: boolean;
  /** Live variants by lowercased SKU. */
  skus: Map<string, { variantId: string; productId: string }>;
  /** Products by their default-language slug: an exported handle finds its product again. */
  handles: Map<string, string>;
  /**
   * Products not archived, by their default-language name (`normalizeKey`):
   * a seller's sheet, with no handle or SKU, finds its products by name.
   */
  titles: Map<string, string[]>;
  /** Warnings the chunk's products gave, recorded with its errors. */
  warnings: ImportError[];
  attributes: Map<string, { id: string; type: string }>;
  /** Category IDs by parent and name (`categoryLeaves`). */
  categories: Map<string, string>;
  /** Attribute value IDs by attribute and label key (`attributeInputs`). */
  attributeValues: Map<string, string>;
  stock: OnHandTarget[];
  /** Costs the chunk set, for the cost history (phase-8-plan §3.3). */
  costs: CostChange[];
  /** New products the plan still allows (phase-5b-plan §3.5); null is unlimited. */
  productsLeft: number | null;
}

/**
 * An error in one product, reported on its row, in the words of
 * IMPORT_MESSAGES: the admin finds the key again and shows its own.
 */
export class RowError extends Error {
  constructor(
    readonly row: number,
    readonly field: string,
    readonly code: string,
    key: ImportMessageKey,
    params?: Record<string, string | number>,
  ) {
    super(importMessage(key, params));
  }
}

export const isRowHandle = (handle: string) => /^row-\d+$/.test(handle);

/** What identifies a file's product: its handle, its default-language name and its SKUs. */
export interface ProductKeys {
  handle: string;
  title: string;
  skus: string[];
}

export const productKeys = (product: ImportProduct, locale: Locale): ProductKeys => ({
  handle: product.handle,
  title: product.translations[locale]?.title ?? '',
  skus: product.variants.flatMap((v) => (v.sku ? [v.sku] : [])),
});

/** A product the file names only by its title: no handle, no SKU. */
export const byName = (keys: ProductKeys) => isRowHandle(keys.handle) && !keys.skus.length;

/** The store's products a file's products may be: by SKU, by handle, by name. */
export async function lookupProducts(
  tx: TenantTx,
  locale: Locale,
  products: ProductKeys[],
): Promise<Pick<ChunkContext, 'skus' | 'handles' | 'titles'>> {
  const skus = [...new Set(products.flatMap((p) => p.skus.map((s) => s.toLowerCase())))];
  // "row-12" is the dry run's name for a product without a handle, not a slug.
  const handles = products.map((p) => p.handle).filter((h) => isCatalogSlug(h) && !isRowHandle(h));
  const titles = [
    ...new Set(
      products
        .filter(byName)
        .map((p) => normalizeKey(p.title))
        .filter(Boolean),
    ),
  ];
  const [skuRows, handleRows, titleRows] = await Promise.all([
    skus.length
      ? tx.db.execute<{ variant_id: string; product_id: string; sku: string }>(sql`
          select id as variant_id, product_id, lower(sku) as sku from store.variants
           where archived_at is null and lower(sku) = any(${sql.param(skus)}::text[])`)
      : Promise.resolve({ rows: [] }),
    handles.length
      ? tx.db.execute<{ product_id: string; slug: string }>(sql`
          select product_id, slug from store.product_translations
           where locale = ${locale} and slug = any(${sql.param(handles)}::text[])`)
      : Promise.resolve({ rows: [] }),
    titles.length
      ? tx.db.execute<{ product_id: string; title: string }>(sql`
          select t.product_id, t.title from store.product_translations t
            join store.products p on p.id = t.product_id
           where t.locale = ${locale} and p.status <> 'archived'
             and lower(t.title) = any(${sql.param(titles)}::text[])`)
      : Promise.resolve({ rows: [] }),
  ]);
  const byTitle = new Map<string, string[]>();
  for (const r of titleRows.rows) {
    const key = normalizeKey(r.title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), r.product_id]);
  }
  return {
    skus: new Map(
      skuRows.rows.map((r) => [r.sku, { variantId: r.variant_id, productId: r.product_id }]),
    ),
    handles: new Map(handleRows.rows.map((r) => [r.slug, r.product_id])),
    titles: byTitle,
  };
}

/**
 * Which of the store's products a file's product is: the one its SKUs belong
 * to, else the one with its handle as slug, else, for a product named only
 * by its title, the one with that name. Null for a new product.
 */
export function existingProduct(
  found: Pick<ChunkContext, 'skus' | 'handles' | 'titles'>,
  keys: ProductKeys,
): { productId: string | null } | { problem: 'skuOwners' | 'sameNameInStore'; sku?: string } {
  const owners = new Set<string>();
  let other: string | undefined;
  for (const sku of keys.skus) {
    const owner = found.skus.get(sku.toLowerCase())?.productId;
    if (!owner) continue;
    if (owners.size && !owners.has(owner)) other ??= sku;
    owners.add(owner);
  }
  if (owners.size > 1) return { problem: 'skuOwners', ...(other ? { sku: other } : {}) };
  const owner = [...owners][0] ?? found.handles.get(keys.handle);
  if (owner) return { productId: owner };
  if (!byName(keys)) return { productId: null };
  const same = found.titles.get(normalizeKey(keys.title)) ?? [];
  if (same.length > 1) return { problem: 'sameNameInStore' };
  return { productId: same[0] ?? null };
}

/** The variant columns an import sets; cost prices only for importers with catalog.cost. */
export function variantValues(ctx: ChunkContext, v: ImportVariant) {
  return {
    sku: v.sku,
    barcode: v.barcode,
    price: v.price,
    compareAtPrice: v.compareAtPrice,
    ...(ctx.withCost ? { costPrice: v.costPrice } : {}),
    weightGrams: v.weightGrams,
    ...(v.trackInventory !== null ? { trackInventory: v.trackInventory } : {}),
    ...(v.allowBackorder !== null ? { allowBackorder: v.allowBackorder } : {}),
    lowStockThreshold: v.lowStockThreshold,
  };
}

/** A product's failure as a row error; anything else is the chunk's and is thrown. */
export function toRowError(e: unknown, product: ImportProduct): ImportError {
  if (e instanceof RowError)
    return { row: e.row, field: e.field, code: e.code, message: e.message };
  if (e instanceof AppError) {
    const field = e.fields?.[0];
    return {
      row: product.row,
      field: field?.path ?? '',
      code: e.code,
      message: field?.message ?? e.detail ?? e.message,
    };
  }
  const { code, constraint } = pgError(e);
  if (code === '23505' && constraint === 'variants_sku_unique') {
    return {
      row: product.row,
      field: 'sku',
      code: 'sku_taken',
      message: importMessage('skuTaken'),
    };
  }
  if (code === '23503' && constraint === 'import_images_media_fk') {
    return {
      row: product.row,
      field: 'images',
      code: 'invalid',
      message: importMessage('photoUploadLost'),
    };
  }
  if (code?.startsWith('23')) {
    return {
      row: product.row,
      field: '',
      code: 'invalid',
      message: importMessage('databaseRefused', { reason: constraint ?? code }),
    };
  }
  throw e;
}

/**
 * The categories a product's paths name, leaf of each, created when missing
 * (at most 3 levels). `ctx.categories` remembers them for the chunk.
 */
export async function categoryLeaves(
  tx: TenantTx,
  ctx: ChunkContext,
  paths: string[][],
): Promise<string[]> {
  const ids: string[] = [];
  for (const path of paths) {
    let parent: string | null = null;
    for (const [depth, name] of path.entries()) {
      const cacheKey = `${parent ?? ''}/${normalizeKey(name)}`;
      let id = ctx.categories.get(cacheKey);
      if (!id) {
        const { rows }: { rows: { id: string }[] } = await tx.db.execute<{ id: string }>(sql`
          select k.id from store.categories k
          join store.category_translations t on t.category_id = k.id and t.locale = ${ctx.locale}
          where k.parent_id is not distinct from ${parent}::uuid and lower(t.name) = ${normalizeKey(name)}
          order by k.position limit 1`);
        id = rows[0]?.id;
        if (!id) {
          id = uuidv7();
          const { rows: pos } = await tx.db.execute<{ position: number }>(
            sql`select coalesce(max(position) + 1, 0)::int as position from store.categories where parent_id is not distinct from ${parent}::uuid`,
          );
          await tx.db
            .insert(schema.categories)
            .values({ id, parentId: parent, depth, position: pos[0]?.position ?? 0 });
          await writeNameTranslations(tx, 'category', id, { [ctx.locale]: { name } }, ctx.locale);
          await emit(tx, 'catalog.category.changed', {
            aggregateType: 'category',
            aggregateId: id,
            payload: { change: 'created' },
          });
        }
        ctx.categories.set(cacheKey, id);
      }
      parent = id;
    }
    if (parent) ids.push(parent);
  }
  return [...new Set(ids)];
}

/** An attribute's value by its label, created when missing; remembered for the chunk. */
async function attributeValue(
  tx: TenantTx,
  ctx: ChunkContext,
  attributeId: string,
  locale: Locale,
  label: string,
): Promise<string> {
  const key = `${attributeId}\u0000${normalizeKey(label)}`;
  const known = ctx.attributeValues.get(key);
  if (known) return known;
  const id = await ensureAttributeValue(tx, attributeId, locale, label);
  ctx.attributeValues.set(key, id);
  return id;
}

/**
 * A product's brand and "Attribute: <key>" columns, typed by each attribute
 * (§3.7). Every column is checked before any value is created, so a product
 * with a bad column leaves no new value behind.
 */
export async function attributeInputs(
  tx: TenantTx,
  ctx: ChunkContext,
  product: ImportProduct,
): Promise<ProductAttributeInput[]> {
  type Planned =
    | { type: 'choice' | 'multi_choice'; attributeId: string; locale: Locale; labels: string[] }
    | Exclude<ProductAttributeInput, { type: 'choice' | 'multi_choice' }>;
  const planned: Planned[] = [];
  if (product.brand) {
    const brand = ctx.attributes.get(BRAND_ATTRIBUTE_KEY);
    if (!brand) throw new AppError('internal', { detail: 'no brand attribute' });
    planned.push({
      type: 'choice',
      attributeId: brand.id,
      locale: ctx.locale,
      labels: [product.brand],
    });
  }
  for (const column of product.attributes) {
    const attribute = ctx.attributes.get(column.key);
    const field = `attribute:${column.key}${column.locale ? `:${column.locale}` : ''}`;
    if (!attribute)
      throw new RowError(product.row, field, 'not_found', 'attributeUnknown', { key: column.key });
    const locale = column.locale ?? ctx.locale;
    const type = attribute.type;
    if (type === 'choice' || type === 'multi_choice') {
      if (type === 'choice' && column.values.length > 1) {
        throw new RowError(product.row, field, 'invalid', 'oneValueOnly');
      }
      planned.push({ type, attributeId: attribute.id, locale, labels: column.values });
    } else if (type === 'number') {
      const text = toLatinDigits(column.values[0] ?? '').replace(/,/g, '');
      const value = Number(text);
      if (column.values.length !== 1 || !text || !Number.isFinite(value)) {
        throw new RowError(product.row, field, 'invalid', 'notNumber');
      }
      planned.push({ type: 'number', attributeId: attribute.id, number: value });
    } else if (type === 'boolean') {
      const value = parseBooleanCell(column.values[0] ?? '');
      if (value === undefined || column.values.length !== 1) {
        throw new RowError(product.row, field, 'invalid', 'yesNo');
      }
      planned.push({ type: 'boolean', attributeId: attribute.id, value });
    } else {
      planned.push({
        type: 'text',
        attributeId: attribute.id,
        text: { [locale]: column.values.join(', ') },
      });
    }
  }

  // One input per attribute: a later column of the same attribute adds to it
  // (choices, texts in another language) or replaces it (number, yes/no).
  const inputs = new Map<string, ProductAttributeInput>();
  for (const p of planned) {
    const before = inputs.get(p.attributeId);
    if (p.type === 'choice' || p.type === 'multi_choice') {
      const valueIds: string[] = [];
      for (const label of p.labels)
        valueIds.push(await attributeValue(tx, ctx, p.attributeId, p.locale, label));
      const merged =
        before && 'valueIds' in before ? [...new Set([...before.valueIds, ...valueIds])] : valueIds;
      inputs.set(p.attributeId, { type: p.type, attributeId: p.attributeId, valueIds: merged });
    } else if (p.type === 'text') {
      const text = before?.type === 'text' ? before.text : {};
      inputs.set(p.attributeId, { ...p, text: { ...text, ...p.text } });
    } else if (p.type === 'number' || p.type === 'boolean') {
      inputs.set(p.attributeId, p);
    }
  }
  const result = [...inputs.values()];
  // As `replaceProductAttributes`: a text needs the store's language.
  for (const input of result) {
    if (
      input.type === 'text' &&
      Object.values(input.text).some(Boolean) &&
      !input.text[ctx.locale]
    ) {
      throw invalid('attributes', 'text values need the store’s default language', 'required');
    }
  }
  return result;
}

/** A photo the browser already uploaded (§4.5): `media:<id>`. */
const uploadedPhoto = (ref: string) => (ref.startsWith('media:') ? ref.slice(6) : null);

/**
 * The image step's work list for one product. A link waits for the browser
 * to fetch it; a photo the browser uploaded with the sheet is already done,
 * and `attachUploadedPhotos` puts it on the product.
 */
export function importImageRows(
  jobId: string,
  productId: string,
  product: ImportProduct,
  variantIds: readonly (string | undefined)[],
): (typeof schema.importImages.$inferInsert)[] {
  const row = (url: string, position: number, variantId: string | null, at: number) => {
    const mediaId = uploadedPhoto(url);
    return {
      jobId,
      productId,
      url,
      position,
      variantId,
      row: at,
      ...(mediaId ? { status: 'done' as const, mediaId } : {}),
    };
  };
  return [
    ...product.images.map((url, position) => row(url, position, null, product.row)),
    ...product.variants.flatMap((v, i) =>
      v.image ? [row(v.image, 0, variantIds[i] ?? null, v.row)] : [],
    ),
  ];
}

/**
 * Puts the photos uploaded with the sheet on their products, after the
 * product's own images and at most 10 in all, then on their variants, as
 * `completeImportImage` does for a fetched one.
 */
export async function attachUploadedPhotos(
  tx: TenantTx,
  jobId: string,
  productIds: readonly string[],
): Promise<void> {
  if (!productIds.length) return;
  const ids = sql.param([...productIds]);
  const [any] = (
    await tx.db.execute<{ n: number }>(sql`
      select count(*)::int as n from store.import_images
       where job_id = ${jobId} and product_id = any(${ids}::uuid[])
         and status = 'done' and media_id is not null`)
  ).rows;
  if (!any?.n) return;
  await tx.db.execute(sql`
    with src as (
      select distinct on (i.product_id, i.media_id)
             i.product_id, i.media_id, i.variant_id is not null as for_variant, i.position, i.row, i.id
        from store.import_images i
       where i.job_id = ${jobId} and i.product_id = any(${ids}::uuid[])
         and i.status = 'done' and i.media_id is not null
         and not exists (select 1 from store.product_media pm
                          where pm.product_id = i.product_id and pm.media_id = i.media_id)
       order by i.product_id, i.media_id, for_variant, i.position, i.row, i.id
    ), placed as (
      select s.product_id, s.media_id,
             coalesce((select max(pm.position) + 1 from store.product_media pm
                        where pm.product_id = s.product_id), 0)
             + (row_number() over (partition by s.product_id
                                       order by s.for_variant, s.position, s.row, s.id))::int - 1 as position
        from src s
    )
    insert into store.product_media (product_id, media_id, position)
    select product_id, media_id, position from placed where position < ${CATALOG_LIMITS.imagesPerProduct}
    on conflict do nothing`);
  await tx.db.execute(sql`
    update store.variants v set image_media_id = i.media_id
      from store.import_images i
     where i.job_id = ${jobId} and i.product_id = any(${ids}::uuid[])
       and i.status = 'done' and i.variant_id = v.id
       and exists (select 1 from store.product_media pm
                    where pm.product_id = i.product_id and pm.media_id = i.media_id)`);
  await tx.db.execute(sql`
    update store.media m set unused_since = null
     where m.unused_since is not null
       and m.id in (select media_id from store.import_images
                     where job_id = ${jobId} and product_id = any(${ids}::uuid[])
                       and status = 'done' and media_id is not null)
       and exists (select 1 from store.product_media pm where pm.media_id = m.id)`);
}
