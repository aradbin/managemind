// Spreadsheet imports (phase-2-plan §3.7). The browser parses the file, dry-
// runs it and stages chunks of whole products in R2; the queue consumer
// processes one chunk per message, one chunk per job at a time, each in one
// transaction. Every product is written inside a savepoint, so a product
// that fails (a SKU of another product, a taken slug, a bad value) becomes a
// row error and the rest of the chunk still lands. Stock goes through the
// inventory service's setOnHand with an idempotency key per row.
import { schema } from '@managemind/db';
import { AppError, uuidv7 } from '@managemind/shared';
import {
  CATALOG_LIMITS,
  isCatalogSlug,
  normalizeKey,
  optionsKey,
} from '@managemind/shared/catalog';
import {
  type ImportProduct,
  importMessage,
  stagedProduct,
} from '@managemind/shared/catalog/import';
import {
  ADDRESSES_PER_CUSTOMER,
  groupCustomers,
  type ImportCustomer,
  importCustomer,
} from '@managemind/shared/orders/customer-import';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Actor, auditActor, authorize, systemActor } from '../access';
import { recordAudit } from '../audit';
import { storeEntitlements } from '../billing/entitlements';
import { replaceProductAttributes, replaceProductTags } from '../catalog/attributes';
import { type Locale, parseInput, storeCatalogContext } from '../catalog/common';
import { refreshPriceRange } from '../catalog/prices';
import { countProducts } from '../catalog/products';
import { chooseSlug, recordSlugChange } from '../catalog/slugs';
import { setOnHand } from '../inventory/service';
import { emit } from '../outbox';
import { recordCostCorrections } from '../purchasing/costs';
import { type DbClient, type TenantTx, type WithTenantOptions, withTenant } from '../tenant';
import { writeProductsTogether } from './batch';
import { processOrderChunk } from './orders';
import {
  attachUploadedPhotos,
  attributeInputs,
  type ChunkContext,
  categoryLeaves,
  existingProduct,
  type ImportError,
  importImageRows,
  lookupProducts,
  productKeys,
  RowError,
  toRowError,
  variantValues,
} from './write-shared';

export type { ImportError } from './write-shared';

const j = schema.importJobs;
const MAX_STORED_ERRORS = 1_000;

/** One queue message: process this chunk of this job. */
export interface ImportMessage {
  tenantId: string;
  jobId: string;
  chunk: number;
}

export type ImportJob = {
  id: string;
  /** Products (Phase 2), customers (phase-4-plan §3.10) or past orders (generic-import-plan §4.7). */
  kind: 'products' | 'customers' | 'orders';
  status: 'staging' | 'running' | 'images' | 'done' | 'failed' | 'cancelled';
  fileName: string;
  chunkCount: number;
  nextChunk: number;
  total: number;
  processed: number;
  created: number;
  updated: number;
  failed: number;
  errorCount: number;
  withStock: boolean;
  withCost: boolean;
  lastError: string | null;
  images: { pending: number; done: number; failed: number };
  createdAt: string;
  finishedAt: string | null;
};

const jobSql = (where: ReturnType<typeof sql>) => sql`
  select j.id, j.kind, j.status, j.file_name as "fileName", j.chunk_count as "chunkCount",
    j.next_chunk as "nextChunk", j.total, j.processed, j.created, j.updated, j.failed,
    j.error_count as "errorCount", j.with_stock as "withStock", j.with_cost as "withCost",
    j.last_error as "lastError", j.created_at as "createdAt", j.finished_at as "finishedAt",
    json_build_object(
      'pending', (select count(*)::int from store.import_images i where i.job_id = j.id and i.status = 'pending'),
      'done', (select count(*)::int from store.import_images i where i.job_id = j.id and i.status = 'done'),
      'failed', (select count(*)::int from store.import_images i where i.job_id = j.id and i.status = 'failed')
    ) as images
  from store.import_jobs j where ${where}
  order by j.created_at desc`;

const toJob = (row: ImportJob): ImportJob => ({
  ...row,
  createdAt: new Date(row.createdAt).toISOString(),
  finishedAt: row.finishedAt ? new Date(row.finishedAt).toISOString() : null,
});

/** What reading and writing each kind of import needs. */
/** Products one "X new, Y updated" call may ask about: the wizard sends a big file in parts. */
export const MATCH_LIMIT = 1000;

const KIND_PERMISSIONS = {
  products: { read: 'catalog.read', write: 'catalog.write' },
  customers: { read: 'customers.read', write: 'customers.write' },
  orders: { read: 'orders.read', write: 'orders.write' },
} as const;

export async function getImportJob(tx: TenantTx, actor: Actor, id: string): Promise<ImportJob> {
  const { rows } = await tx.db.execute<ImportJob>(jobSql(sql`j.id = ${id}`));
  const job = rows[0];
  if (!job) throw new AppError('not_found');
  authorize(actor, KIND_PERMISSIONS[job.kind].read);
  return toJob(job);
}

/** The store's latest imports of one kind. */
export async function listImportJobs(
  tx: TenantTx,
  actor: Actor,
  kind: ImportJob['kind'] = 'products',
): Promise<ImportJob[]> {
  authorize(actor, KIND_PERMISSIONS[kind].read);
  const { rows } = await tx.db.execute<ImportJob>(sql`${jobSql(sql`j.kind = ${kind}`)} limit 20`);
  return rows.map(toJob);
}

const createInput = z.object({
  kind: z.enum(['products', 'customers', 'orders']).default('products'),
  fileName: z.string().trim().min(1).max(255),
  chunkCount: z.int().min(1).max(1_000),
  total: z.int().min(1).max(100_000),
  /** The file has a stock column: needs inventory.write. */
  stock: z.boolean().default(false),
});

/** Creates a job in `staging`; the browser then uploads its chunks and starts it. */
export async function createImportJob(
  tx: TenantTx,
  actor: Actor,
  input: unknown,
): Promise<ImportJob> {
  const data = parseInput(createInput, input);
  authorize(actor, KIND_PERMISSIONS[data.kind].write);
  // Past orders bring their customers with them.
  if (data.kind === 'orders') authorize(actor, 'customers.write');
  if (data.stock) authorize(actor, 'inventory.write');
  const [row] = await tx.db
    .insert(j)
    .values({
      kind: data.kind,
      fileName: data.fileName,
      chunkCount: data.chunkCount,
      total: data.total,
      withStock: data.stock,
      withCost: actor.permissions.has('catalog.cost'),
      createdBy: actor.userId,
    })
    .returning({ id: j.id });
  if (!row) throw new AppError('internal', { detail: 'import job insert returned no row' });
  await recordAudit(tx, {
    ...auditActor(actor, 'staff'),
    action: 'import.created',
    entityType: 'import_job',
    entityId: row.id,
    after: data,
  });
  return getImportJob(tx, actor, row.id);
}

async function lockJob(tx: TenantTx, id: string) {
  const [row] = await tx.db.select().from(j).where(eq(j.id, id)).for('update');
  if (!row) throw new AppError('not_found');
  return row;
}

/** Puts a job back to `staging` when its first chunk couldn't be queued, so it can be started again. */
export async function unstartImport(tx: TenantTx, id: string): Promise<void> {
  await tx.db
    .update(j)
    .set({ status: 'staging', updatedAt: sql`now()` })
    .where(and(eq(j.id, id), eq(j.status, 'running'), eq(j.nextChunk, 0)));
}

/** Starts a staged job: the caller queues its first chunk after commit. */
export async function startImport(tx: TenantTx, actor: Actor, id: string): Promise<ImportJob> {
  const job = await lockJob(tx, id);
  authorize(actor, KIND_PERMISSIONS[job.kind].write);
  if (job.status !== 'staging')
    throw new AppError('illegal_transition', { detail: `the import is ${job.status}` });
  await tx.db.update(j).set({ status: 'running', updatedAt: sql`now()` }).where(eq(j.id, id));
  return getImportJob(tx, actor, id);
}

/** Stops a job: chunks not yet processed are skipped, pending images dropped. */
export async function cancelImport(tx: TenantTx, actor: Actor, id: string): Promise<ImportJob> {
  const job = await lockJob(tx, id);
  authorize(actor, KIND_PERMISSIONS[job.kind].write);
  if (['done', 'failed', 'cancelled'].includes(job.status)) {
    throw new AppError('illegal_transition', { detail: `the import is ${job.status}` });
  }
  await tx.db
    .update(j)
    .set({ status: 'cancelled', finishedAt: sql`now()`, updatedAt: sql`now()` })
    .where(eq(j.id, id));
  await recordAudit(tx, {
    ...auditActor(actor, 'staff'),
    action: 'import.cancelled',
    entityType: 'import_job',
    entityId: id,
    before: { status: job.status, nextChunk: job.nextChunk },
  });
  return getImportJob(tx, actor, id);
}

/** Marks a job failed (the dead-letter consumer: a chunk kept failing). */
export async function failImport(tx: TenantTx, id: string, error: string): Promise<void> {
  await tx.db
    .update(j)
    .set({
      status: 'failed',
      lastError: error.slice(0, 1000),
      finishedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(j.id, id), sql`${j.status} in ('staging', 'running', 'images')`));
}

export async function listImportErrors(
  tx: TenantTx,
  actor: Actor,
  id: string,
  page: { afterRow?: number | undefined; limit?: number | undefined } = {},
): Promise<{ items: ImportError[]; total: number }> {
  const job = await getImportJob(tx, actor, id);
  const limit = Math.min(Math.max(page.limit ?? 200, 1), 1_000);
  const { rows } = await tx.db.execute<ImportError>(sql`
    select row, field, code, message from store.import_errors
     where job_id = ${id} ${page.afterRow !== undefined ? sql`and row > ${page.afterRow}` : sql``}
     order by row, id limit ${limit}`);
  return { items: rows, total: job.errorCount };
}

export type ImportImage = {
  id: string;
  row: number;
  productId: string;
  variantId: string | null;
  url: string;
  position: number;
  status: 'pending' | 'done' | 'failed';
};

/** The image step's work list: pending images first, in row order. */
export async function listImportImages(
  tx: TenantTx,
  actor: Actor,
  id: string,
  page: { status?: 'pending' | 'done' | 'failed' | undefined; limit?: number | undefined } = {},
): Promise<ImportImage[]> {
  await getImportJob(tx, actor, id);
  const limit = Math.min(Math.max(page.limit ?? 50, 1), 200);
  const { rows } = await tx.db.execute<ImportImage>(sql`
    select id, row, product_id as "productId", variant_id as "variantId", url, position, status
      from store.import_images
     where job_id = ${id} and status = ${page.status ?? 'pending'}
     order by row, position, id limit ${limit}`);
  return rows;
}

const imageResult = z.discriminatedUnion('status', [
  z.object({ status: z.literal('done'), mediaId: z.uuid() }),
  z.object({ status: z.literal('failed'), error: z.string().trim().min(1).max(500) }),
]);

/**
 * Records the browser's result for one image: attached to its product (and
 * variant), or a row error. The job is done once no image is pending.
 */
export async function completeImportImage(
  tx: TenantTx,
  actor: Actor,
  jobId: string,
  imageId: string,
  input: unknown,
): Promise<ImportJob> {
  authorize(actor, 'catalog.write');
  const result = parseInput(imageResult, input);
  const job = await lockJob(tx, jobId);
  const ii = schema.importImages;
  const [image] = await tx.db
    .select()
    .from(ii)
    .where(and(eq(ii.id, imageId), eq(ii.jobId, jobId)))
    .for('update');
  if (!image) throw new AppError('not_found');
  if (image.status !== 'pending' || job.status === 'cancelled')
    return getImportJob(tx, actor, jobId);

  if (result.status === 'done') {
    const [media] = await tx.db
      .select({ id: schema.media.id })
      .from(schema.media)
      .where(eq(schema.media.id, result.mediaId));
    if (!media)
      throw new AppError('validation_failed', {
        fields: [{ path: 'mediaId', code: 'not_found', message: 'unknown image' }],
      });
    // Appended after the product's images, unless it has 10 already or this one.
    await tx.db.execute(sql`
      insert into store.product_media (product_id, media_id, position)
      select ${image.productId}, ${result.mediaId},
             coalesce((select max(position) + 1 from store.product_media where product_id = ${image.productId}), 0)
       where (select count(*) from store.product_media where product_id = ${image.productId}) < ${CATALOG_LIMITS.imagesPerProduct}
      on conflict do nothing`);
    if (image.variantId) {
      await tx.db.execute(sql`
        update store.variants set image_media_id = ${result.mediaId}
         where id = ${image.variantId}
           and exists (select 1 from store.product_media where product_id = ${image.productId} and media_id = ${result.mediaId})`);
    }
    await tx.db.execute(sql`
      update store.media set unused_since = null
       where id = ${result.mediaId}
         and exists (select 1 from store.product_media where media_id = ${result.mediaId})`);
    await tx.db
      .update(ii)
      .set({ status: 'done', mediaId: result.mediaId, updatedAt: sql`now()` })
      .where(eq(ii.id, imageId));
  } else {
    await tx.db
      .update(ii)
      .set({ status: 'failed', error: result.error, updatedAt: sql`now()` })
      .where(eq(ii.id, imageId));
    await recordErrors(tx, jobId, [
      {
        row: image.row,
        field: image.variantId ? 'variantImage' : 'images',
        code: 'image_failed',
        message: `${image.url}: ${result.error}`,
      },
    ]);
  }
  if (job.status === 'images') {
    const [pending] = await tx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(ii)
      .where(and(eq(ii.jobId, jobId), eq(ii.status, 'pending')));
    if (!pending?.n) {
      await tx.db
        .update(j)
        .set({ status: 'done', finishedAt: sql`now()`, updatedAt: sql`now()` })
        .where(eq(j.id, jobId));
    }
  }
  await emit(tx, 'catalog.product.updated', {
    aggregateType: 'product',
    aggregateId: image.productId,
    payload: { fields: ['media'] },
  });
  return getImportJob(tx, actor, jobId);
}

/** Stores row errors, keeping at most 1,000 per job; error_count counts them all. */
export async function recordErrors(
  tx: TenantTx,
  jobId: string,
  errors: ImportError[],
): Promise<void> {
  if (!errors.length) return;
  const { rows } = await tx.db.execute<{ n: number }>(
    sql`select count(*)::int as n from store.import_errors where job_id = ${jobId}`,
  );
  const room = Math.max(MAX_STORED_ERRORS - (rows[0]?.n ?? 0), 0);
  const kept = errors.slice(0, room);
  if (kept.length) {
    await tx.db.insert(schema.importErrors).values(
      kept.map((e) => ({
        jobId,
        row: e.row,
        field: e.field.slice(0, 100),
        code: e.code,
        message: e.message.slice(0, 500),
      })),
    );
  }
  await tx.db
    .update(j)
    .set({ errorCount: sql`${j.errorCount} + ${errors.length}` })
    .where(eq(j.id, jobId));
}

// ---- Processing a chunk -------------------------------------------------------------

/** How many more products the store's plan allows, read once per chunk. */
async function productsLeft(tx: TenantTx): Promise<number | null> {
  const max = (await storeEntitlements(tx)).limits.products;
  if (max === null) return null;
  return Math.max(0, max - (await countProducts(tx)));
}

/**
 * Processes one chunk: validates every product again (the browser's dry run
 * is not a trust boundary), writes the valid ones, records row errors and
 * progress, and returns the next chunk's message, if any. A message for a
 * chunk already processed, or for a cancelled job, is skipped, so queue
 * redeliveries are harmless.
 */
export async function processImportChunk(
  client: DbClient,
  message: ImportMessage,
  products: unknown,
  options: WithTenantOptions = {},
): Promise<ImportMessage | null> {
  return withTenant(
    client,
    message.tenantId,
    async (tx) => {
      const job = await lockJob(tx, message.jobId);
      if (job.status !== 'running') return null;
      if (job.nextChunk !== message.chunk) {
        // A redelivery of the chunk just processed: its next message may have
        // been lost, so send it again (a duplicate is skipped the same way).
        const resend = job.nextChunk === message.chunk + 1 && job.nextChunk < job.chunkCount;
        return resend ? { ...message, chunk: job.nextChunk } : null;
      }
      const list = Array.isArray(products) ? products : [];
      if (job.kind === 'customers') return processCustomerChunk(tx, job, message, list);
      if (job.kind === 'orders') return processOrderChunk(tx, job, message, list);
      const store = await storeCatalogContext(tx);
      const errors: ImportError[] = [];
      const valid: ImportProduct[] = [];
      for (const [i, raw] of list.entries()) {
        const parsed = stagedProduct.safeParse(raw);
        if (parsed.success) valid.push(parsed.data);
        else {
          const row = (raw as { row?: unknown })?.row;
          const issue = parsed.error.issues[0];
          errors.push({
            row: typeof row === 'number' ? row : i + 1,
            field: issue?.path.join('.') ?? '',
            code: 'invalid',
            message: issue?.message ?? 'invalid product',
          });
        }
      }
      const ctx = await chunkContext(tx, job, valid, store);
      let created = 0;
      let updated = 0;
      let failed = list.length - valid.length;
      const productIds: string[] = [];
      // Together first (§4.3); one at a time when the database refuses the batch.
      const together = valid.length ? await writeProductsTogether(tx, ctx, valid) : null;
      if (together) {
        for (const r of together.written) {
          if (r.created) created += 1;
          else updated += 1;
          productIds.push(r.productId);
        }
        failed += together.failed.length;
        errors.push(...together.failed);
      }
      for (const product of together ? [] : valid) {
        await tx.db.execute(sql`savepoint import_product`);
        const stockBefore = ctx.stock.length;
        const costsBefore = ctx.costs.length;
        const warningsBefore = ctx.warnings.length;
        try {
          const result = await writeProduct(tx, ctx, product);
          await tx.db.execute(sql`release savepoint import_product`);
          if (result.created) created += 1;
          else updated += 1;
          productIds.push(result.productId);
        } catch (e) {
          await tx.db.execute(sql`rollback to savepoint import_product`);
          ctx.stock.length = stockBefore;
          ctx.costs.length = costsBefore;
          ctx.warnings.length = warningsBefore;
          failed += 1;
          errors.push(toRowError(e, product));
        }
      }
      await attachUploadedPhotos(tx, job.id, productIds);
      if (ctx.stock.length) await setOnHand(tx, systemActor, ctx.stock);
      await recordCostCorrections(tx, systemActor, ctx.costs, 'import', {
        referenceType: 'import_job',
        referenceId: job.id,
      });
      // Warnings are kept with the errors (code "warning"); they fail nothing.
      await recordErrors(tx, job.id, [...errors, ...ctx.warnings]);

      const next = message.chunk + 1;
      const last = next >= job.chunkCount;
      let status: ImportJob['status'] = 'running';
      if (last) {
        const [pending] = await tx.db
          .select({ n: sql<number>`count(*)::int` })
          .from(schema.importImages)
          .where(
            and(eq(schema.importImages.jobId, job.id), eq(schema.importImages.status, 'pending')),
          );
        status = pending?.n ? 'images' : 'done';
      }
      await tx.db
        .update(j)
        .set({
          nextChunk: next,
          processed: sql`least(${j.processed} + ${list.length}, ${j.total})`,
          created: sql`${j.created} + ${created}`,
          updated: sql`${j.updated} + ${updated}`,
          failed: sql`${j.failed} + ${failed}`,
          status,
          ...(status === 'done' ? { finishedAt: sql`now()` } : {}),
          updatedAt: sql`now()`,
        })
        .where(eq(j.id, job.id));
      await recordAudit(tx, {
        actorType: 'system',
        action: 'import.chunk_processed',
        entityType: 'import_job',
        entityId: job.id,
        after: { chunk: message.chunk, created, updated, failed, products: productIds },
      });
      return last ? null : { ...message, chunk: next };
    },
    options,
  );
}

/**
 * Before an import: which of the file's products are new and which update
 * the store's own (the wizard's "X new, Y updated"), by the rules the
 * import itself follows.
 */
export async function matchImportProducts(
  tx: TenantTx,
  actor: Actor,
  input: unknown,
): Promise<{ matches: ('new' | 'existing' | 'conflict')[] }> {
  authorize(actor, 'catalog.read');
  const { products } = parseInput(matchInput, input);
  const { defaultLocale } = await storeCatalogContext(tx);
  const found = await lookupProducts(tx, defaultLocale, products);
  return {
    matches: products.map((keys) => {
      const match = existingProduct(found, keys);
      if ('problem' in match) return 'conflict';
      return match.productId ? 'existing' : 'new';
    }),
  };
}

const matchInput = z.object({
  products: z
    .array(
      z.object({
        handle: z.string().trim().min(1).max(CATALOG_LIMITS.slugLength),
        title: z.string().max(CATALOG_LIMITS.titleLength),
        skus: z.array(z.string().max(100)).max(CATALOG_LIMITS.variantsPerProduct),
      }),
    )
    .min(1)
    .max(MATCH_LIMIT),
});

async function chunkContext(
  tx: TenantTx,
  job: typeof j.$inferSelect,
  products: ImportProduct[],
  store: { defaultLocale: Locale; vatCategories: string[] },
): Promise<ChunkContext> {
  const [found, attributeRows] = await Promise.all([
    lookupProducts(
      tx,
      store.defaultLocale,
      products.map((p) => productKeys(p, store.defaultLocale)),
    ),
    tx.db
      .select({
        id: schema.attributes.id,
        key: schema.attributes.key,
        type: schema.attributes.type,
      })
      .from(schema.attributes),
  ]);
  return {
    jobId: job.id,
    locale: store.defaultLocale,
    vatCategories: store.vatCategories,
    withCost: job.withCost,
    withStock: job.withStock,
    ...found,
    warnings: [],
    attributes: new Map(attributeRows.map((a) => [a.key, { id: a.id, type: a.type }])),
    categories: new Map(),
    attributeValues: new Map(),
    productsLeft: await productsLeft(tx),
    stock: [],
    costs: [],
  };
}

async function writeProduct(
  tx: TenantTx,
  ctx: ChunkContext,
  product: ImportProduct,
): Promise<{ productId: string; created: boolean }> {
  // Which product: one its SKUs belong to, the one with its handle as slug, or by name.
  const match = existingProduct(ctx, productKeys(product, ctx.locale));
  if ('problem' in match) {
    const v = product.variants.find((x) => x.sku === match.sku);
    throw match.problem === 'skuOwners'
      ? new RowError(v?.row ?? product.row, 'sku', 'conflict', 'skuOwners')
      : new RowError(product.row, `title:${ctx.locale}`, 'conflict', 'sameNameInStore');
  }
  if (product.vatCategory && !ctx.vatCategories.includes(product.vatCategory)) {
    throw new RowError(product.row, 'vatCategory', 'invalid', 'vatUnknown');
  }
  if (!product.translations[ctx.locale]) {
    throw new RowError(product.row, `title:${ctx.locale}`, 'required', 'titleRequired');
  }
  const existing = match.productId ?? undefined;
  const productId = existing ?? uuidv7();
  const p = schema.products;
  // A file without a status leaves an existing product's as it is.
  let status = product.status;
  if (existing) {
    const [row] = await tx.db
      .select({ id: p.id, status: p.status })
      .from(p)
      .where(eq(p.id, existing))
      .for('update');
    if (!row) throw new RowError(product.row, 'handle', 'not_found', 'productDeleted');
    if (!product.statusGiven) status = row.status;
    await tx.db
      .update(p)
      .set({
        status,
        ...(product.vatCategory ? { vatCategory: product.vatCategory } : {}),
      })
      .where(eq(p.id, existing));
  } else {
    if (ctx.productsLeft !== null) {
      if (ctx.productsLeft <= 0) {
        throw new RowError(product.row, 'handle', 'plan_limit', 'planLimit');
      }
      ctx.productsLeft -= 1;
    }
    await tx.db
      .insert(p)
      .values({ id: productId, status: product.status, vatCategory: product.vatCategory });
  }
  await writeTranslations(tx, ctx, productId, product, !existing);
  const variantIds = await writeVariants(tx, ctx, productId, product, !existing);
  // The publish rule (F9): a live product needs a price above zero, and the
  // import gives none of its variants ৳0 while it's live.
  if (status === 'active') {
    const { rows } = await tx.db.execute<{ priced: boolean }>(sql`
      select exists (select 1 from store.variants
                      where product_id = ${productId} and archived_at is null and price > 0) as priced`);
    if (!rows[0]?.priced || product.variants.some((v) => v.price === 0)) {
      await tx.db.update(p).set({ status: 'draft' }).where(eq(p.id, productId));
      ctx.warnings.push({
        row: product.row,
        field: 'price',
        code: 'warning',
        message: importMessage('publishNeedsPrice'),
      });
    }
  }
  if (product.categories.length) await linkCategories(tx, ctx, productId, product);
  if (product.tags.length) await replaceProductTags(tx, productId, product.tags);
  await writeAttributes(tx, ctx, productId, product);

  // The image step's work list.
  const images = importImageRows(ctx.jobId, productId, product, variantIds);
  if (images.length) await tx.db.insert(schema.importImages).values(images);
  if (ctx.withStock) {
    product.variants.forEach((v, i) => {
      const variantId = variantIds[i];
      if (v.stock === null || !variantId) return;
      ctx.stock.push({
        variantId,
        onHand: v.stock,
        reason: 'import',
        referenceType: 'import',
        referenceId: ctx.jobId,
        idempotencyKey: `import:${ctx.jobId}:${v.row}`,
      });
    });
  }
  // A product seen again later in the same file (by SKU) is this one.
  for (const [i, v] of product.variants.entries()) {
    if (v.sku && variantIds[i])
      ctx.skus.set(v.sku.toLowerCase(), { variantId: variantIds[i] as string, productId });
  }
  if (existing) {
    await emit(tx, 'catalog.product.updated', {
      aggregateType: 'product',
      aggregateId: productId,
      payload: { fields: ['import'] },
    });
  } else {
    await emit(tx, 'catalog.product.created', {
      aggregateType: 'product',
      aggregateId: productId,
      payload: {},
    });
  }
  return { productId, created: !existing };
}

async function writeTranslations(
  tx: TenantTx,
  ctx: ChunkContext,
  productId: string,
  product: ImportProduct,
  isNew: boolean,
): Promise<void> {
  const pt = schema.productTranslations;
  const current = isNew
    ? new Map<string, string>()
    : new Map(
        (
          await tx.db
            .select({ locale: pt.locale, slug: pt.slug })
            .from(pt)
            .where(eq(pt.productId, productId))
        ).map((r) => [r.locale, r.slug]),
      );
  for (const lang of ['bn', 'en'] as const) {
    const t = product.translations[lang];
    if (!t) continue;
    // A new product takes its handle as the default language's slug when it can.
    const wanted =
      t.slug ??
      (isNew &&
      lang === ctx.locale &&
      isCatalogSlug(product.handle) &&
      !product.handle.startsWith('row-')
        ? product.handle
        : undefined);
    const other = lang === 'bn' ? 'en' : 'bn';
    const base = {
      locale: lang,
      entityId: productId,
      current: current.get(lang),
      title: t.title,
      fallbackTitle: product.translations[other]?.title,
    };
    let slug: string;
    try {
      slug = await chooseSlug(tx, 'product', { ...base, requested: wanted });
    } catch (e) {
      if (!(e instanceof AppError && e.code === 'catalog_slug_taken') || t.slug) {
        throw new RowError(product.row, `slug:${lang}`, 'catalog_slug_taken', 'slugTaken');
      }
      slug = await chooseSlug(tx, 'product', base);
    }
    const values = {
      productId,
      locale: lang,
      title: t.title,
      slug,
      ...(t.description ? { description: t.description } : {}),
      ...(t.seoTitle ? { seoTitle: t.seoTitle } : {}),
      ...(t.seoDescription ? { seoDescription: t.seoDescription } : {}),
    };
    await tx.db
      .insert(pt)
      .values(values)
      .onConflictDoUpdate({
        target: [pt.tenantId, pt.productId, pt.locale],
        set: { ...values, updatedAt: sql`now()` },
      });
    await recordSlugChange(tx, 'product', {
      locale: lang,
      entityId: productId,
      from: current.get(lang),
      to: slug,
    });
  }
}

/**
 * Options and variants from the rows. A new product gets the options and the
 * variants the rows list (only those: a file may leave combinations out). An
 * existing product must have the same option names; new values are added,
 * variants are matched by SKU, then by combination, and the rest are added.
 * Returns each row's variant ID, in row order.
 */
async function writeVariants(
  tx: TenantTx,
  ctx: ChunkContext,
  productId: string,
  product: ImportProduct,
  isNew: boolean,
): Promise<string[]> {
  const po = schema.productOptions;
  const pov = schema.productOptionValues;
  const v = schema.variants;
  const lang = ctx.locale;
  const nameKey = (name: Partial<Record<Locale, string>>) => normalizeKey(name[lang] ?? '');

  // Existing options and values, by normalized default-language name and label.
  const options: { id: string; key: string; values: Map<string, string>; nextPosition: number }[] =
    [];
  if (!isNew) {
    const { rows } = await tx.db.execute<{
      option_id: string;
      name_key: string;
      value_id: string | null;
      label_key: string | null;
      position: number | null;
    }>(sql`
      select o.id as option_id, ot.name_key, ov.id as value_id, vt.label_key, ov.position
        from store.product_options o
        join store.product_option_translations ot on ot.option_id = o.id and ot.locale = ${lang}
        left join store.product_option_values ov on ov.option_id = o.id
        left join store.product_option_value_translations vt on vt.value_id = ov.id and vt.locale = ${lang}
       where o.product_id = ${productId}
       order by o.position, ov.position`);
    for (const r of rows) {
      let option = options.find((o) => o.id === r.option_id);
      if (!option) {
        option = { id: r.option_id, key: r.name_key, values: new Map(), nextPosition: 0 };
        options.push(option);
      }
      if (r.value_id && r.label_key) option.values.set(r.label_key, r.value_id);
      option.nextPosition = Math.max(option.nextPosition, (r.position ?? -1) + 1);
    }
    const same =
      options.length === product.options.length &&
      options.every((o, i) => o.key === nameKey(product.options[i]?.name ?? {}));
    if (!same) throw new RowError(product.row, 'option1Name', 'conflict', 'optionsDiffer');
  } else {
    for (const [i, option] of product.options.entries()) {
      const id = uuidv7();
      await tx.db.insert(po).values({ id, productId, position: i });
      await tx.db.insert(schema.productOptionTranslations).values(
        Object.entries(option.name).map(([locale, name]) => ({
          optionId: id,
          locale: locale as Locale,
          name: name as string,
          nameKey: normalizeKey(name as string),
        })),
      );
      options.push({ id, key: nameKey(option.name), values: new Map(), nextPosition: 0 });
    }
  }

  // Values the rows use that the product doesn't have yet.
  const valueIdsByRow: string[][] = [];
  const newLabels: (typeof schema.productOptionValueTranslations.$inferInsert)[] = [];
  for (const variant of product.variants) {
    const ids: string[] = [];
    for (const [i, label] of variant.values.entries()) {
      const option = options[i];
      if (!option)
        throw new RowError(variant.row, `option${i + 1}Value`, 'invalid', 'valueWithoutOption');
      const key = normalizeKey(label[lang] ?? '');
      let id = option.values.get(key);
      if (!id) {
        if (option.values.size >= CATALOG_LIMITS.valuesPerOption) {
          throw new RowError(variant.row, `option${i + 1}Value`, 'too_many', 'tooManyValues');
        }
        id = uuidv7();
        await tx.db
          .insert(pov)
          .values({ id, optionId: option.id, position: option.nextPosition++ });
        for (const [locale, text] of Object.entries(label)) {
          newLabels.push({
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
  if (newLabels.length) await tx.db.insert(schema.productOptionValueTranslations).values(newLabels);

  // Variants: by SKU, then by combination, else new.
  const live = isNew
    ? []
    : await tx.db
        .select({ id: v.id, optionsKey: v.optionsKey, position: v.position })
        .from(v)
        .where(and(eq(v.productId, productId), sql`${v.archivedAt} is null`));
  const byKey = new Map(live.map((x) => [x.optionsKey, x.id]));
  let position = Math.max(-1, ...live.map((x) => x.position)) + 1;
  const result: string[] = [];
  const links: { variantId: string; valueId: string }[] = [];
  for (const [i, row] of product.variants.entries()) {
    const ids = valueIdsByRow[i] ?? [];
    const key = optionsKey(ids);
    const bySku = row.sku ? ctx.skus.get(row.sku.toLowerCase()) : undefined;
    let id = bySku?.productId === productId ? bySku.variantId : byKey.get(key);
    const values = variantValues(ctx, row);
    if (id && ctx.withCost) {
      const [prev] = await tx.db.select({ cost: v.costPrice }).from(v).where(eq(v.id, id));
      if (prev && prev.cost !== row.costPrice) {
        ctx.costs.push({ variantId: id, oldCost: prev.cost, newCost: row.costPrice });
      }
    }
    if (id) {
      if (bySku && !isNew) {
        // Matched by SKU: the row may move it to another combination.
        const holder = byKey.get(key);
        if (holder && holder !== id) {
          throw new RowError(row.row, 'sku', 'conflict', 'combinationTaken');
        }
      }
      await tx.db
        .update(v)
        .set({ ...values, optionsKey: key, updatedAt: sql`now()` })
        .where(eq(v.id, id));
      await tx.db
        .delete(schema.variantOptionValues)
        .where(eq(schema.variantOptionValues.variantId, id));
    } else {
      id = uuidv7();
      await tx.db
        .insert(v)
        .values({ id, productId, optionsKey: key, position: position++, ...values });
      if (ctx.withCost && row.costPrice !== null) {
        ctx.costs.push({ variantId: id, oldCost: null, newCost: row.costPrice });
      }
    }
    byKey.set(key, id);
    for (const valueId of ids) links.push({ variantId: id, valueId });
    result.push(id);
  }
  if (links.length)
    await tx.db.insert(schema.variantOptionValues).values(links).onConflictDoNothing();
  await refreshPriceRange(tx, [productId]);
  return result;
}

/** Category paths by name, created when missing (at most 3 levels). */
async function linkCategories(
  tx: TenantTx,
  ctx: ChunkContext,
  productId: string,
  product: ImportProduct,
): Promise<void> {
  const ids = await categoryLeaves(tx, ctx, product.categories);
  await tx.db.execute(sql`
    insert into store.product_categories (product_id, category_id, position)
    select ${productId}, c.id,
           coalesce((select max(position) + 1 from store.product_categories x where x.category_id = c.id), 0)
      from unnest(${sql.param(ids)}::uuid[]) as c(id)
    on conflict do nothing`);
}

/** Brand and "Attribute: <key>" columns, typed by each attribute (§3.7). */
async function writeAttributes(
  tx: TenantTx,
  ctx: ChunkContext,
  productId: string,
  product: ImportProduct,
): Promise<void> {
  const inputs = await attributeInputs(tx, ctx, product);
  if (inputs.length) await replaceProductAttributes(tx, productId, inputs, ctx.locale);
}

// ---- Customers (phase-4-plan §3.10) --------------------------------------------------

/**
 * One chunk of customers, matched by phone, written with batched statements
 * from the start (the lesson of Phase 2's product imports, phase-2-report §3):
 * one upsert for the customers and one insert for their new addresses. An
 * existing customer keeps an email it has unless the file brings one, and
 * gains the file's tags and addresses (up to 10; generic-import-plan §4.6).
 */
async function processCustomerChunk(
  tx: TenantTx,
  job: { id: string; chunkCount: number },
  message: ImportMessage,
  list: unknown[],
): Promise<ImportMessage | null> {
  const errors: ImportError[] = [];
  const valid: ImportCustomer[] = [];
  for (const [i, raw] of list.entries()) {
    const parsed = importCustomer.safeParse(raw);
    if (parsed.success) {
      valid.push(parsed.data);
      continue;
    }
    const row = (raw as { row?: unknown })?.row;
    const issue = parsed.error.issues[0];
    errors.push({
      row: typeof row === 'number' ? row : i + 1,
      field: issue?.path.join('.') ?? '',
      code: 'invalid',
      message: issue?.message ?? 'invalid customer',
    });
  }
  // The browser sends one customer a phone (F16); a chunk that doesn't is grouped the same way.
  const grouped = groupCustomers(valid);
  errors.push(
    ...grouped.warnings.map((w) => ({
      row: w.row,
      field: w.field,
      code: w.code,
      message: w.message,
    })),
  );
  const { created, updated } = await writeImportedCustomers(tx, grouped.customers, 'replace');
  await recordErrors(tx, job.id, errors);
  const next = message.chunk + 1;
  const last = next >= job.chunkCount;
  await tx.db
    .update(j)
    .set({
      nextChunk: next,
      processed: sql`least(${j.processed} + ${list.length}, ${j.total})`,
      created: sql`${j.created} + ${created}`,
      updated: sql`${j.updated} + ${updated}`,
      failed: sql`${j.failed} + ${list.length - valid.length}`,
      status: last ? 'done' : 'running',
      ...(last ? { finishedAt: sql`now()` } : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(j.id, job.id));
  await recordAudit(tx, {
    actorType: 'system',
    action: 'import.chunk_processed',
    entityType: 'import_job',
    entityId: job.id,
    after: {
      chunk: message.chunk,
      kind: 'customers',
      created,
      updated,
      failed: list.length - valid.length,
    },
  });
  if (created) {
    await emit(tx, 'customer.created', {
      aggregateType: 'import_job',
      aggregateId: job.id,
      payload: {},
    });
  }
  return last ? null : { ...message, chunk: next };
}

/**
 * Customers from an import, by phone, with their addresses after any they
 * have (the first the default when they have none, at most 10 in all). A
 * customer import replaces a known customer's name (`replace`); an order
 * import keeps it (`keep`), adding only what is missing.
 */
export async function writeImportedCustomers(
  tx: TenantTx,
  rows: readonly ImportCustomer[],
  mode: 'replace' | 'keep',
): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  if (!rows.length) return { created, updated };
  const { rows: written } = await tx.db.execute<{ inserted: boolean }>(sql`
    insert into store.customers (phone, name, email, tags, note)
    select x.phone, x.name, x.email, coalesce(x.tags, '{}'), x.note
      from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        as x(phone text, name text, email text, tags text[], note text)
    on conflict (tenant_id, phone) where deleted_at is null do update set
      name = ${mode === 'replace' ? sql`excluded.name` : sql`store.customers.name`},
      email = ${mode === 'replace' ? sql`coalesce(excluded.email, store.customers.email)` : sql`coalesce(store.customers.email, excluded.email)`},
      tags = array(select distinct t from unnest(store.customers.tags || excluded.tags) t limit 20),
      note = ${mode === 'replace' ? sql`coalesce(excluded.note, store.customers.note)` : sql`coalesce(store.customers.note, excluded.note)`}
    returning (xmax = 0) as inserted`);
  created = written.filter((w) => w.inserted).length;
  updated = written.length - created;
  const addresses = rows.flatMap((r) =>
    r.addresses.map((a, n) => ({ phone: r.phone, name: r.name, n, ...a })),
  );
  if (addresses.length) {
    // In the file's order, after the customer's own: the first is the
    // default when it has none, and at most 10 in all.
    await tx.db.execute(sql`
      with x as (
        select c.id as customer_id, x.name, x.phone, x."divisionId", x."districtId", x."areaId", x.line, x.n
          from jsonb_to_recordset(${JSON.stringify(addresses)}::jsonb)
            as x(phone text, name text, "divisionId" smallint, "districtId" smallint, "areaId" int, line text, n int)
          join store.customers c on c.phone = x.phone and c.deleted_at is null
         where not exists (select 1 from store.customer_addresses a
                            where a.customer_id = c.id and a.area_id = x."areaId" and a.line = x.line)
      ), ranked as (
        select x.*,
               (select count(*) from store.customer_addresses a where a.customer_id = x.customer_id)::int as had,
               (row_number() over (partition by x.customer_id order by x.n))::int as k
          from x
      )
      insert into store.customer_addresses (customer_id, name, phone, division_id, district_id, area_id, line, is_default)
      select customer_id, name, phone, "divisionId", "districtId", "areaId", line, had = 0 and k = 1
        from ranked
       where had + k <= ${ADDRESSES_PER_CUSTOMER}`);
  }
  return { created, updated };
}
