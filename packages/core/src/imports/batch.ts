// A chunk's products written together (generic-import-plan §4.3, F12). The
// one-at-a-time path (`writeProduct` in service.ts) makes about 36 database
// round trips per product, and each is about 190 ms from a Worker to Neon,
// so a 500-product file took close to an hour. Here a chunk:
//
// 1. loads what its products need in two queries: the store's products they
//    update (locked), their slugs, options, values and variants, the slugs
//    their names would take, their categories and attribute values;
// 2. works out each product in memory, by the same rules as `writeProduct`:
//    a product that breaks one is reported on its row and left out, alone;
// 3. writes each table once for the whole chunk.
//
// If the database refuses the batch (a constraint the plan didn't foresee),
// it is rolled back and the caller writes the products one at a time, which
// reports the refusal on the product's own row.
import { schema } from '@managemind/db';
import { uuidv7 } from '@managemind/shared';
import {
  CATALOG_LIMITS,
  isCatalogSlug,
  nextSlug,
  normalizeKey,
  optionsKey,
  type ProductAttributeInput,
  slugify,
} from '@managemind/shared/catalog';
import { type ImportProduct, importMessage } from '@managemind/shared/catalog/import';
import { sql } from 'drizzle-orm';
import type { Locale } from '../catalog/common';
import { refreshPriceRange } from '../catalog/prices';
import { emitMany } from '../outbox';
import type { TenantTx } from '../tenant';
import {
  attributeInputs,
  type ChunkContext,
  categoryLeaves,
  existingProduct,
  type ImportError,
  isRowHandle,
  productKeys,
  RowError,
  toRowError,
  variantValues,
} from './write-shared';

const LOCALES = ['bn', 'en'] as const;

type ProductRow = typeof schema.products.$inferInsert;
type TranslationRow = typeof schema.productTranslations.$inferInsert;
type VariantRow = typeof schema.variants.$inferInsert;

/** The store's side of a product the chunk updates. */
interface Current {
  status: 'draft' | 'active' | 'archived';
  slugs: Map<Locale, string>;
  options: { id: string; key: string; values: Map<string, string>; nextPosition: number }[];
  variants: {
    id: string;
    optionsKey: string;
    position: number;
    cost: number | null;
    price: number;
  }[];
}

/** Everything the chunk writes, table by table. */
interface Writes {
  newProducts: ProductRow[];
  productUpdates: { id: string; status: string; vat: string | null }[];
  translations: TranslationRow[];
  /** Slugs a product now has: a live slug wins over a redirect from it. */
  liveSlugs: { locale: Locale; slug: string }[];
  /** Old slugs that now redirect to their product. */
  redirects: { locale: Locale; from: string; entityId: string }[];
  options: (typeof schema.productOptions.$inferInsert)[];
  optionNames: (typeof schema.productOptionTranslations.$inferInsert)[];
  values: (typeof schema.productOptionValues.$inferInsert)[];
  valueLabels: (typeof schema.productOptionValueTranslations.$inferInsert)[];
  newVariants: VariantRow[];
  variantUpdates: Record<string, unknown>[];
  /** Variants whose option values are written again. */
  relinked: string[];
  links: { variantId: string; valueId: string }[];
  categories: { productId: string; categoryId: string }[];
  tagged: string[];
  tags: { productId: string; tag: string }[];
  attributes: { productId: string; inputs: ProductAttributeInput[] }[];
  images: (typeof schema.importImages.$inferInsert)[];
}

/** The batch can't plan this chunk: the caller writes it one product at a time. */
class OneAtATime extends Error {}

export interface BatchResult {
  written: { productId: string; created: boolean }[];
  /** Products left out, each with the error on its row. */
  failed: ImportError[];
}

/**
 * Writes the chunk's products together; null when the database refused the
 * batch and nothing was written (the caller then goes one at a time).
 */
export async function writeProductsTogether(
  tx: TenantTx,
  ctx: ChunkContext,
  products: ImportProduct[],
): Promise<BatchResult | null> {
  // Everything planning changes in the context, to restore if the batch fails.
  const saved = {
    stock: ctx.stock.length,
    costs: ctx.costs.length,
    warnings: ctx.warnings.length,
    events: tx.events.length,
    productsLeft: ctx.productsLeft,
    categories: new Map(ctx.categories),
    attributeValues: new Map(ctx.attributeValues),
  };
  await tx.db.execute(sql`savepoint import_batch`);
  try {
    const result = await planAndWrite(tx, ctx, products);
    await tx.db.execute(sql`release savepoint import_batch`);
    return result;
  } catch (e) {
    await tx.db.execute(sql`rollback to savepoint import_batch`);
    ctx.stock.length = saved.stock;
    ctx.costs.length = saved.costs;
    ctx.warnings.length = saved.warnings;
    tx.events.length = saved.events;
    ctx.productsLeft = saved.productsLeft;
    ctx.categories = saved.categories;
    ctx.attributeValues = saved.attributeValues;
    // A product's own problem is never thrown here: anything else is the
    // chunk's, which one at a time writes or reports product by product.
    if (e instanceof RowError) throw e;
    return null;
  }
}

async function planAndWrite(
  tx: TenantTx,
  ctx: ChunkContext,
  products: ImportProduct[],
): Promise<BatchResult> {
  const lang = ctx.locale;
  const failed: ImportError[] = [];

  // Which product each is, and an ID for each new one.
  const matched: { product: ImportProduct; productId: string; isNew: boolean }[] = [];
  for (const product of products) {
    const match = existingProduct(ctx, productKeys(product, lang));
    if ('problem' in match) {
      const v = product.variants.find((x) => x.sku === match.sku);
      failed.push(
        toRowError(
          match.problem === 'skuOwners'
            ? new RowError(v?.row ?? product.row, 'sku', 'conflict', 'skuOwners')
            : new RowError(product.row, `title:${lang}`, 'conflict', 'sameNameInStore'),
          product,
        ),
      );
      continue;
    }
    matched.push({
      product,
      productId: match.productId ?? uuidv7(),
      isNew: !match.productId,
    });
  }
  // The same product twice in a chunk (by match or by SKU): the second must
  // see the first one's writes, which only one at a time gives.
  const seen = new Set<string>();
  for (const { product, productId, isNew } of matched) {
    const keys = [
      ...(isNew ? [] : [productId]),
      ...product.variants.flatMap((v) => (v.sku ? [`sku:${v.sku.toLowerCase()}`] : [])),
    ];
    for (const key of keys) {
      if (seen.has(key)) throw new OneAtATime();
      seen.add(key);
    }
  }

  const loaded = await load(tx, ctx, matched);
  const w: Writes = {
    newProducts: [],
    productUpdates: [],
    translations: [],
    liveSlugs: [],
    redirects: [],
    options: [],
    optionNames: [],
    values: [],
    valueLabels: [],
    newVariants: [],
    variantUpdates: [],
    relinked: [],
    links: [],
    categories: [],
    tagged: [],
    tags: [],
    attributes: [],
    images: [],
  };
  const written: BatchResult['written'] = [];
  const stock: { variantId: string; onHand: number; row: number }[] = [];
  const skus: [string, { variantId: string; productId: string }][] = [];
  const events: { created: string[]; updated: string[] } = { created: [], updated: [] };

  for (const m of matched) {
    // One product's writes, kept apart until it has passed every check.
    const own: Writes = {
      newProducts: [],
      productUpdates: [],
      translations: [],
      liveSlugs: [],
      redirects: [],
      options: [],
      optionNames: [],
      values: [],
      valueLabels: [],
      newVariants: [],
      variantUpdates: [],
      relinked: [],
      links: [],
      categories: [],
      tagged: [],
      tags: [],
      attributes: [],
      images: [],
    };
    const costsBefore = ctx.costs.length;
    const warningsBefore = ctx.warnings.length;
    try {
      const variantIds = await planProduct(tx, ctx, loaded, m, own);
      for (const key of Object.keys(w) as (keyof Writes)[]) {
        (w[key] as unknown[]).push(...(own[key] as unknown[]));
      }
      m.product.variants.forEach((v, i) => {
        const variantId = variantIds[i];
        if (!variantId) return;
        if (ctx.withStock && v.stock !== null)
          stock.push({ variantId, onHand: v.stock, row: v.row });
        if (v.sku) skus.push([v.sku.toLowerCase(), { variantId, productId: m.productId }]);
      });
      if (m.isNew && ctx.productsLeft !== null) ctx.productsLeft -= 1;
      (m.isNew ? events.created : events.updated).push(m.productId);
      written.push({ productId: m.productId, created: m.isNew });
    } catch (e) {
      ctx.costs.length = costsBefore;
      ctx.warnings.length = warningsBefore;
      failed.push(toRowError(e, m.product));
    }
  }

  await write(tx, ctx, w);
  for (const s of stock) {
    ctx.stock.push({
      variantId: s.variantId,
      onHand: s.onHand,
      reason: 'import',
      referenceType: 'import',
      referenceId: ctx.jobId,
      idempotencyKey: `import:${ctx.jobId}:${s.row}`,
    });
  }
  // A product seen again later in the file (by SKU) is this one.
  for (const [sku, owner] of skus) ctx.skus.set(sku, owner);
  await emitMany(
    tx,
    'catalog.product.created',
    events.created.map((id) => ({ aggregateType: 'product', aggregateId: id, payload: {} })),
  );
  await emitMany(
    tx,
    'catalog.product.updated',
    events.updated.map((id) => ({
      aggregateType: 'product',
      aggregateId: id,
      payload: { fields: ['import'] },
    })),
  );
  return { written, failed };
}

// ---- Loading ------------------------------------------------------------------------

interface Loaded {
  current: Map<string, Current>;
  /** Taken slugs, `${locale} ${slug}` -> the product that has it. */
  slugs: Map<string, string>;
}

const slugKey = (locale: Locale, slug: string) => `${locale}\u0000${slug}`;
const pattern = (base: string) => `^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(-[0-9]+)?$`;

/** A translation's generated slug base: from its title, the other language's, or its ID. */
const slugBase = (product: ImportProduct, lang: Locale, productId: string) => {
  const other = lang === 'bn' ? 'en' : 'bn';
  return (
    slugify(product.translations[lang]?.title ?? '') ||
    slugify(product.translations[other]?.title ?? '') ||
    `product-${productId.slice(-8)}`
  );
};

/** The handle a new product asks for as its default-language slug, if it can be one. */
const handleSlug = (product: ImportProduct) =>
  isCatalogSlug(product.handle) && !isRowHandle(product.handle) ? product.handle : undefined;

async function load(
  tx: TenantTx,
  ctx: ChunkContext,
  matched: { product: ImportProduct; productId: string; isNew: boolean }[],
): Promise<Loaded> {
  const lang = ctx.locale;
  const existing = [...new Set(matched.filter((m) => !m.isNew).map((m) => m.productId))];

  // Slugs the chunk may take: asked for exactly, or generated as base or base-N.
  const exact: Record<Locale, string[]> = { bn: [], en: [] };
  const patterns: Record<Locale, string[]> = { bn: [], en: [] };
  for (const { product, productId, isNew } of matched) {
    for (const l of LOCALES) {
      const t = product.translations[l];
      if (!t) continue;
      if (t.slug) exact[l].push(t.slug);
      const asked = isNew && l === lang ? handleSlug(product) : undefined;
      if (asked) exact[l].push(asked);
      patterns[l].push(pattern(slugBase(product, l, productId)));
    }
  }
  // Category names and attribute labels the chunk uses.
  const categoryNames = [
    ...new Set(matched.flatMap((m) => m.product.categories.flat().map(normalizeKey))),
  ];
  const attributeIds = [...ctx.attributes.values()].map((a) => a.id);
  const labels = [
    ...new Set(
      matched.flatMap((m) => [
        ...(m.product.brand ? [normalizeKey(m.product.brand)] : []),
        ...m.product.attributes.flatMap((a) => a.values.map(normalizeKey)),
      ]),
    ),
  ];

  const locked = existing.length
    ? (
        await tx.db.execute<{ id: string; status: Current['status'] }>(sql`
          select id, status from store.products where id = any(${sql.param(existing)}::uuid[])
             for update`)
      ).rows
    : [];

  const { rows } = await tx.db.execute<{
    translations: { productId: string; locale: Locale; slug: string }[];
    options: {
      productId: string;
      optionId: string;
      nameKey: string;
      valueId: string | null;
      labelKey: string | null;
      valuePosition: number | null;
    }[];
    variants: (Current['variants'][number] & { productId: string })[];
    slugs: { locale: Locale; slug: string; owner: string }[];
    categories: { id: string; parent: string | null; key: string }[];
    values: { attributeId: string; key: string; valueId: string; locale: Locale }[];
  }>(sql`
    select
      (select coalesce(json_agg(json_build_object(
                'productId', product_id, 'locale', locale, 'slug', slug)), '[]')
         from store.product_translations
        where product_id = any(${sql.param(existing)}::uuid[])) as translations,
      (select coalesce(json_agg(x order by x.position, x."valuePosition"), '[]') from (
         select o.product_id as "productId", o.id as "optionId", o.position,
                ot.name_key as "nameKey", ov.id as "valueId", vt.label_key as "labelKey",
                ov.position as "valuePosition"
           from store.product_options o
           join store.product_option_translations ot on ot.option_id = o.id and ot.locale = ${lang}
           left join store.product_option_values ov on ov.option_id = o.id
           left join store.product_option_value_translations vt
                  on vt.value_id = ov.id and vt.locale = ${lang}
          where o.product_id = any(${sql.param(existing)}::uuid[])) x) as options,
      (select coalesce(json_agg(json_build_object(
                'id', id, 'productId', product_id, 'optionsKey', options_key,
                'position', position, 'cost', cost_price, 'price', price)), '[]')
         from store.variants
        where product_id = any(${sql.param(existing)}::uuid[]) and archived_at is null) as variants,
      (select coalesce(json_agg(json_build_object(
                'locale', locale, 'slug', slug, 'owner', product_id)), '[]')
         from store.product_translations
        where (locale = 'bn' and (slug = any(${sql.param(exact.bn)}::text[])
                                  or slug ~ any(${sql.param(patterns.bn)}::text[])))
           or (locale = 'en' and (slug = any(${sql.param(exact.en)}::text[])
                                  or slug ~ any(${sql.param(patterns.en)}::text[])))) as slugs,
      (select coalesce(json_agg(json_build_object(
                'id', k.id, 'parent', k.parent_id, 'key', lower(t.name)) order by k.position), '[]')
         from store.categories k
         join store.category_translations t on t.category_id = k.id and t.locale = ${lang}
        where lower(t.name) = any(${sql.param(categoryNames)}::text[])) as categories,
      (select coalesce(json_agg(json_build_object(
                'attributeId', attribute_id, 'key', label_key, 'valueId', value_id,
                'locale', locale)), '[]')
         from store.attribute_value_translations
        where attribute_id = any(${sql.param(attributeIds)}::uuid[])
          and label_key = any(${sql.param(labels)}::text[])) as values`);
  const data = rows[0];
  if (!data) throw new Error('the import’s load query returned no row');

  const current = new Map<string, Current>();
  for (const row of locked) {
    current.set(row.id, { status: row.status, slugs: new Map(), options: [], variants: [] });
  }
  for (const t of data.translations) current.get(t.productId)?.slugs.set(t.locale, t.slug);
  for (const r of data.options) {
    const c = current.get(r.productId);
    if (!c) continue;
    let option = c.options.find((o) => o.id === r.optionId);
    if (!option) {
      option = { id: r.optionId, key: r.nameKey, values: new Map(), nextPosition: 0 };
      c.options.push(option);
    }
    if (r.valueId && r.labelKey) option.values.set(r.labelKey, r.valueId);
    option.nextPosition = Math.max(option.nextPosition, (r.valuePosition ?? -1) + 1);
  }
  for (const v of data.variants) {
    current.get(v.productId)?.variants.push({
      id: v.id,
      optionsKey: v.optionsKey,
      position: v.position,
      cost: v.cost,
      price: v.price,
    });
  }

  // The first category by position wins for a name under a parent, as one at a time.
  for (const k of data.categories) {
    const key = `${k.parent ?? ''}/${normalizeKey(k.key)}`;
    if (!ctx.categories.has(key)) ctx.categories.set(key, k.id);
  }
  // A label in the store's language wins over the same label in the other.
  for (const v of [...data.values].sort(
    (a, b) => Number(b.locale === lang) - Number(a.locale === lang),
  )) {
    const key = `${v.attributeId}\u0000${v.key}`;
    if (!ctx.attributeValues.has(key)) ctx.attributeValues.set(key, v.valueId);
  }

  return {
    current,
    slugs: new Map(data.slugs.map((s) => [slugKey(s.locale, s.slug), s.owner])),
  };
}

// ---- Planning one product ------------------------------------------------------------

/** Plans one product's writes into `w`; throws a RowError for a problem of its own. */
async function planProduct(
  tx: TenantTx,
  ctx: ChunkContext,
  loaded: Loaded,
  m: { product: ImportProduct; productId: string; isNew: boolean },
  w: Writes,
): Promise<string[]> {
  const { product, productId, isNew } = m;
  const lang = ctx.locale;
  if (product.vatCategory && !ctx.vatCategories.includes(product.vatCategory)) {
    throw new RowError(product.row, 'vatCategory', 'invalid', 'vatUnknown');
  }
  if (!product.translations[lang]) {
    throw new RowError(product.row, `title:${lang}`, 'required', 'titleRequired');
  }
  const current = loaded.current.get(productId);
  if (!isNew && !current) throw new RowError(product.row, 'handle', 'not_found', 'productDeleted');
  if (isNew && ctx.productsLeft !== null && ctx.productsLeft <= 0) {
    throw new RowError(product.row, 'handle', 'plan_limit', 'planLimit');
  }

  // Slugs, as chooseSlug would give them, the chunk's own included.
  const taken: string[] = [];
  for (const l of LOCALES) {
    const t = product.translations[l];
    if (!t) continue;
    const owner = (slug: string) => loaded.slugs.get(slugKey(l, slug));
    const free = (slug: string) => {
      const o = owner(slug);
      return o === undefined || o === productId;
    };
    const had = current?.slugs.get(l);
    let slug: string | undefined;
    if (t.slug) {
      if (!free(t.slug))
        throw new RowError(product.row, `slug:${l}`, 'catalog_slug_taken', 'slugTaken');
      slug = t.slug;
    } else if (had) {
      slug = had;
    } else {
      const asked = isNew && l === lang ? handleSlug(product) : undefined;
      if (asked && free(asked)) slug = asked;
      else {
        const base = slugBase(product, l, productId);
        slug = base;
        for (let n = 2; !free(slug); n++) slug = nextSlug(base, n);
      }
    }
    taken.push(slugKey(l, slug));
    w.translations.push({
      productId,
      locale: l,
      title: t.title,
      slug,
      ...(t.description ? { description: t.description } : {}),
      ...(t.seoTitle ? { seoTitle: t.seoTitle } : {}),
      ...(t.seoDescription ? { seoDescription: t.seoDescription } : {}),
    });
    w.liveSlugs.push({ locale: l, slug });
    if (had && had !== slug) w.redirects.push({ locale: l, from: had, entityId: productId });
  }

  const variantIds = planVariants(ctx, product, productId, current, w);

  // Status: the file's, or the product's own when the file gave none; then
  // the publish rule (F9): live needs a price above zero, and no ৳0 variant.
  let status: string = isNew || product.statusGiven ? product.status : (current?.status ?? 'draft');
  if (status === 'active') {
    const prices = new Map((current?.variants ?? []).map((v) => [v.id, v.price]));
    product.variants.forEach((v, i) => {
      const id = variantIds[i];
      if (id) prices.set(id, v.price);
    });
    const priced = [...prices.values()].some((p) => p > 0);
    if (!priced || product.variants.some((v) => v.price === 0)) {
      status = 'draft';
      ctx.warnings.push({
        row: product.row,
        field: 'price',
        code: 'warning',
        message: importMessage('publishNeedsPrice'),
      });
    }
  }
  if (isNew) {
    w.newProducts.push({
      id: productId,
      status: status as ProductRow['status'],
      vatCategory: product.vatCategory,
    });
  } else {
    w.productUpdates.push({ id: productId, status, vat: product.vatCategory });
  }

  // Attributes first: their problems are the product's, and nothing is created yet
  // for a product that has one, except values it names (as one at a time).
  const inputs = await attributeInputs(tx, ctx, product);
  if (inputs.length) w.attributes.push({ productId, inputs });
  if (product.categories.length) {
    for (const categoryId of await categoryLeaves(tx, ctx, product.categories)) {
      w.categories.push({ productId, categoryId });
    }
  }
  if (product.tags.length) {
    w.tagged.push(productId);
    for (const tag of [...new Set(product.tags)].slice(0, CATALOG_LIMITS.tagsPerProduct)) {
      w.tags.push({ productId, tag });
    }
  }
  w.images.push(
    ...product.images.map((url, position) => ({
      jobId: ctx.jobId,
      productId,
      url,
      position,
      variantId: null,
      row: product.row,
    })),
    ...product.variants.flatMap((v, i) =>
      v.image
        ? [
            {
              jobId: ctx.jobId,
              productId,
              url: v.image,
              position: 0,
              variantId: variantIds[i] ?? null,
              row: v.row,
            },
          ]
        : [],
    ),
  );
  // Only now, with every check passed, do its slugs count as taken.
  for (const key of taken) loaded.slugs.set(key, productId);
  return variantIds;
}

/**
 * Options, values and variants, as `writeVariants` does them: a new product
 * gets the rows' options and variants; an existing one must have the same
 * option names, gains new values, and its variants are matched by SKU, then
 * by combination. Returns each row's variant ID.
 */
function planVariants(
  ctx: ChunkContext,
  product: ImportProduct,
  productId: string,
  current: Current | undefined,
  w: Writes,
): string[] {
  const lang = ctx.locale;
  const nameKey = (name: Partial<Record<Locale, string>>) => normalizeKey(name[lang] ?? '');
  // A copy: a product that fails leaves the loaded state as it was.
  const options = (current?.options ?? []).map((o) => ({ ...o, values: new Map(o.values) }));
  if (current) {
    const same =
      options.length === product.options.length &&
      options.every((o, i) => o.key === nameKey(product.options[i]?.name ?? {}));
    if (!same) throw new RowError(product.row, 'option1Name', 'conflict', 'optionsDiffer');
  } else {
    for (const [i, option] of product.options.entries()) {
      const id = uuidv7();
      w.options.push({ id, productId, position: i });
      for (const [locale, name] of Object.entries(option.name)) {
        w.optionNames.push({
          optionId: id,
          locale: locale as Locale,
          name: name as string,
          nameKey: normalizeKey(name as string),
        });
      }
      options.push({ id, key: nameKey(option.name), values: new Map(), nextPosition: 0 });
    }
  }

  const valueIdsByRow: string[][] = [];
  for (const variant of product.variants) {
    const ids: string[] = [];
    for (const [i, label] of variant.values.entries()) {
      const option = options[i];
      if (!option) {
        throw new RowError(variant.row, `option${i + 1}Value`, 'invalid', 'valueWithoutOption');
      }
      const key = normalizeKey(label[lang] ?? '');
      let id = option.values.get(key);
      if (!id) {
        if (option.values.size >= CATALOG_LIMITS.valuesPerOption) {
          throw new RowError(variant.row, `option${i + 1}Value`, 'too_many', 'tooManyValues');
        }
        id = uuidv7();
        w.values.push({ id, optionId: option.id, position: option.nextPosition++ });
        for (const [locale, text] of Object.entries(label)) {
          w.valueLabels.push({
            valueId: id,
            locale: locale as Locale,
            label: text as string,
            labelKey: normalizeKey(text as string),
          });
        }
        option.values.set(key, id);
      }
      ids.push(id);
    }
    valueIdsByRow.push(ids);
  }

  const live = current?.variants ?? [];
  const costs = new Map(live.map((v) => [v.id, v.cost]));
  const byKey = new Map(live.map((v) => [v.optionsKey, v.id]));
  let position = Math.max(-1, ...live.map((v) => v.position)) + 1;
  const result: string[] = [];
  for (const [i, row] of product.variants.entries()) {
    const ids = valueIdsByRow[i] ?? [];
    const key = optionsKey(ids);
    const bySku = row.sku ? ctx.skus.get(row.sku.toLowerCase()) : undefined;
    let id = bySku?.productId === productId ? bySku.variantId : byKey.get(key);
    const values = variantValues(ctx, row);
    if (id) {
      if (bySku && current) {
        // Matched by SKU: the row may move it to another combination.
        const holder = byKey.get(key);
        if (holder && holder !== id) {
          throw new RowError(row.row, 'sku', 'conflict', 'combinationTaken');
        }
      }
      if (ctx.withCost && costs.has(id) && costs.get(id) !== row.costPrice) {
        ctx.costs.push({ variantId: id, oldCost: costs.get(id) ?? null, newCost: row.costPrice });
      }
      w.variantUpdates.push({
        id,
        sku: row.sku,
        barcode: row.barcode,
        price: row.price,
        compare_at_price: row.compareAtPrice,
        cost_price: row.costPrice,
        weight_grams: row.weightGrams,
        track_inventory: row.trackInventory,
        allow_backorder: row.allowBackorder,
        low_stock_threshold: row.lowStockThreshold,
        options_key: key,
      });
      w.relinked.push(id);
    } else {
      id = uuidv7();
      w.newVariants.push({ id, productId, optionsKey: key, position: position++, ...values });
      if (ctx.withCost && row.costPrice !== null) {
        ctx.costs.push({ variantId: id, oldCost: null, newCost: row.costPrice });
      }
    }
    byKey.set(key, id);
    for (const valueId of ids) w.links.push({ variantId: id, valueId });
    result.push(id);
  }
  return result;
}

// ---- Writing --------------------------------------------------------------------------

const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;

/** Each table once, parents before children. */
async function write(tx: TenantTx, ctx: ChunkContext, w: Writes): Promise<void> {
  const db = tx.db;
  const s = schema;
  if (w.newProducts.length) await db.insert(s.products).values(w.newProducts);
  if (w.productUpdates.length) {
    await db.execute(sql`
      update store.products p
         set status = x.status, vat_category = coalesce(x.vat, p.vat_category)
        from jsonb_to_recordset(${json(w.productUpdates)}) as x(id uuid, status text, vat text)
       where p.id = x.id`);
  }
  if (w.translations.length) {
    const pt = s.productTranslations;
    await db
      .insert(pt)
      .values(w.translations)
      .onConflictDoUpdate({
        target: [pt.tenantId, pt.productId, pt.locale],
        set: {
          title: sql`excluded.title`,
          slug: sql`excluded.slug`,
          description: sql`coalesce(excluded.description, ${pt.description})`,
          seoTitle: sql`coalesce(excluded.seo_title, ${pt.seoTitle})`,
          seoDescription: sql`coalesce(excluded.seo_description, ${pt.seoDescription})`,
          updatedAt: sql`now()`,
        },
      });
  }
  if (w.liveSlugs.length) {
    await db.execute(sql`
      delete from store.slug_redirects r
       using jsonb_to_recordset(${json(w.liveSlugs)}) as x(locale text, slug text)
       where r.entity_type = 'product' and r.locale = x.locale and r.from_slug = x.slug`);
  }
  if (w.redirects.length) {
    await db.execute(sql`
      insert into store.slug_redirects (entity_type, locale, from_slug, entity_id)
      select 'product', x.locale, x."from", x."entityId"
        from jsonb_to_recordset(${json(w.redirects)}) as x(locale text, "from" text, "entityId" uuid)
      on conflict (tenant_id, entity_type, locale, from_slug)
      do update set entity_id = excluded.entity_id, created_at = now()`);
  }
  if (w.options.length) await db.insert(s.productOptions).values(w.options);
  if (w.optionNames.length) await db.insert(s.productOptionTranslations).values(w.optionNames);
  if (w.values.length) await db.insert(s.productOptionValues).values(w.values);
  if (w.valueLabels.length) await db.insert(s.productOptionValueTranslations).values(w.valueLabels);
  if (w.newVariants.length) await db.insert(s.variants).values(w.newVariants);
  if (w.variantUpdates.length) {
    await db.execute(sql`
      update store.variants v
         set sku = x.sku, barcode = x.barcode, price = x.price,
             compare_at_price = x.compare_at_price,
             cost_price = case when ${ctx.withCost} then x.cost_price else v.cost_price end,
             weight_grams = x.weight_grams,
             track_inventory = coalesce(x.track_inventory, v.track_inventory),
             allow_backorder = coalesce(x.allow_backorder, v.allow_backorder),
             low_stock_threshold = x.low_stock_threshold,
             options_key = x.options_key, updated_at = now()
        from jsonb_to_recordset(${json(w.variantUpdates)}) as x(
               id uuid, sku text, barcode text, price bigint, compare_at_price bigint,
               cost_price bigint, weight_grams integer, track_inventory boolean,
               allow_backorder boolean, low_stock_threshold integer, options_key text)
       where v.id = x.id`);
  }
  if (w.relinked.length) {
    await db.execute(sql`
      delete from store.variant_option_values
       where variant_id = any(${sql.param(w.relinked)}::uuid[])`);
  }
  if (w.links.length) {
    await db.insert(s.variantOptionValues).values(w.links).onConflictDoNothing();
  }
  const productIds = [
    ...new Set([...w.newProducts.map((p) => p.id as string), ...w.productUpdates.map((p) => p.id)]),
  ];
  await refreshPriceRange(tx, productIds);
  if (w.categories.length) {
    // At the end of each category's listing, in file order.
    await db.execute(sql`
      insert into store.product_categories (product_id, category_id, position)
      select x."productId", x."categoryId",
             coalesce((select max(position) + 1 from store.product_categories pc
                        where pc.category_id = x."categoryId"), 0)
             + (row_number() over (partition by x."categoryId" order by x.n))::int - 1
        from jsonb_to_recordset(${json(w.categories.map((c, n) => ({ ...c, n })))})
             as x("productId" uuid, "categoryId" uuid, n integer)
      on conflict do nothing`);
  }
  if (w.tagged.length) {
    await db.execute(
      sql`delete from store.product_tags where product_id = any(${sql.param(w.tagged)}::uuid[])`,
    );
  }
  if (w.tags.length) await db.insert(s.productTags).values(w.tags);
  if (w.attributes.length) await writeAttributes(tx, w.attributes);
  if (w.images.length) await db.insert(s.importImages).values(w.images);
}

/** `replaceProductAttributes` for many products: their inputs are typed by `attributeInputs`. */
async function writeAttributes(
  tx: TenantTx,
  products: { productId: string; inputs: ProductAttributeInput[] }[],
): Promise<void> {
  const pa = schema.productAttributes;
  const pairs = products.flatMap((p) =>
    p.inputs.map((i) => ({ productId: p.productId, attributeId: i.attributeId })),
  );
  await tx.db.execute(sql`
    delete from store.product_attributes a
     using jsonb_to_recordset(${json(pairs)}) as x("productId" uuid, "attributeId" uuid)
     where a.product_id = x."productId" and a.attribute_id = x."attributeId"`);
  const rows: (typeof pa.$inferInsert)[] = [];
  const texts: (typeof schema.productAttributeTranslations.$inferInsert)[] = [];
  for (const { productId, inputs } of products) {
    for (const input of inputs) {
      const base = { productId, attributeId: input.attributeId, attributeType: input.type };
      switch (input.type) {
        case 'choice':
        case 'multi_choice':
          for (const valueId of new Set(input.valueIds)) rows.push({ ...base, valueId });
          break;
        case 'number':
          if (input.number !== null) rows.push({ ...base, numberValue: input.number });
          break;
        case 'boolean':
          if (input.value !== null) rows.push({ ...base, booleanValue: input.value });
          break;
        case 'text': {
          // `attributeInputs` made sure a text has the store's language.
          if (!Object.values(input.text).some(Boolean)) break;
          const id = uuidv7();
          rows.push({ ...base, id });
          for (const [lang, text] of Object.entries(input.text)) {
            if (text) texts.push({ productAttributeId: id, locale: lang as Locale, text });
          }
          break;
        }
      }
    }
  }
  if (rows.length) await tx.db.insert(pa).values(rows);
  if (texts.length) await tx.db.insert(schema.productAttributeTranslations).values(texts);
}
