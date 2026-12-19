// Order history imports (generic-import-plan §4.7): a store's past orders as
// history. Nothing is sent, booked or reserved: no stock moves, no messages,
// no courier bookings and no events for the outbox. Each order lands as it
// ended: completed (delivered and paid), cancelled, or returned (cancelled,
// with a shipment that came back, counted against the phone). Customers are
// matched or created by phone, keeping a known customer's own details.
// Lines match the store's products by SKU, then by title and the variant's
// labels; an item the store doesn't sell gets an archived product of its own
// (D4), which the plan's product limit doesn't count. Imported orders take new
// numbers from the store's counter in date order, keep the old number in
// their metadata (D5), and a second import of the same file skips them.
// Reports are rebuilt for the days the chunk covers.
import { schema } from '@managemind/db';
import { uuidv7 } from '@managemind/shared';
import { normalizeKey } from '@managemind/shared/catalog';
import { importMessage } from '@managemind/shared/catalog/import';
import { allocate, money } from '@managemind/shared/money';
import { FIRST_ORDER_NUMBER } from '@managemind/shared/orders';
import {
  type ImportOrder,
  importOrder,
  orderSubtotal,
} from '@managemind/shared/orders/order-import';
import { eq, sql } from 'drizzle-orm';
import { recordAudit } from '../audit';
import { type Locale, pgError, storeCatalogContext } from '../catalog/common';
import { refreshPriceRange } from '../catalog/prices';
import { chooseSlug } from '../catalog/slugs';
import { addressSnapshot } from '../customers/service';
import { refreshSummaries } from '../reports/summaries';
import type { TenantTx } from '../tenant';
import { type ImportMessage, recordErrors, writeImportedCustomers } from './service';
import type { ImportError } from './write-shared';

const j = schema.importJobs;
type Localized = Partial<Record<Locale, string>>;

type Candidate = {
  id: string;
  productId: string;
  sku: string | null;
  costPrice: string | number | null;
  archived: boolean;
  titles: string[];
  title: Localized;
  /** Every label of the variant, in each language, normalized. */
  labels: string[];
  optionLabels: Localized[];
};

/** One order line's variant: the store's, or one made for an item it doesn't sell. */
interface Matched {
  variantId: string;
  productId: string;
  title: Localized;
  optionLabels: Localized[];
  sku: string | null;
  costPrice: number | null;
}

const key = (text: string) => normalizeKey(text);
const labelTokens = (text: string) =>
  text
    .split(/\s*[/,|;]\s*|\s+-\s+/u)
    .map((t) => key(t.replace(/^(size|color|colour|সাইজ|রং)\s*[:=-]\s*/iu, '')))
    .filter(Boolean);

/** The store's variants an order line could be: by SKU, or by product title. */
async function candidates(tx: TenantTx, orders: readonly ImportOrder[]): Promise<Candidate[]> {
  const lines = orders.flatMap((o) => o.lines);
  const skus = [...new Set(lines.flatMap((l) => (l.sku ? [key(l.sku)] : [])))];
  const titles = [...new Set(lines.map((l) => key(l.title)))];
  const { rows } = await tx.db.execute<Candidate>(sql`
    select v.id, v.product_id as "productId", v.sku, v.cost_price as "costPrice",
           (v.archived_at is not null or p.status = 'archived') as archived,
           coalesce((select array_agg(lower(regexp_replace(btrim(t.title), '\\s+', ' ', 'g')))
                       from store.product_translations t where t.product_id = p.id), '{}') as titles,
           (select json_object_agg(t.locale, t.title) from store.product_translations t
             where t.product_id = p.id) as title,
           coalesce((select array_agg(lower(regexp_replace(btrim(vt.label), '\\s+', ' ', 'g')))
                       from store.variant_option_values vo
                       join store.product_option_value_translations vt on vt.value_id = vo.value_id
                      where vo.variant_id = v.id), '{}') as labels,
           coalesce((select json_agg(
               (select json_object_agg(vt.locale, vt.label) from store.product_option_value_translations vt
                 where vt.value_id = vo.value_id) order by o.position)
               from store.variant_option_values vo
               join store.product_option_values ov on ov.id = vo.value_id
               join store.product_options o on o.id = ov.option_id
              where vo.variant_id = v.id), '[]'::json) as "optionLabels"
      from store.variants v
      join store.products p on p.id = v.product_id
     where lower(v.sku) = any(${sql.param(skus)}::text[])
        or v.product_id in (
             select t.product_id from store.product_translations t
              where lower(regexp_replace(btrim(t.title), '\\s+', ' ', 'g')) = any(${sql.param(titles)}::text[]))
     order by (v.archived_at is not null or p.status = 'archived'), p.created_at, v.position, v.id`);
  return rows;
}

/**
 * Each line's variant. A SKU decides; else the product of that title, and of
 * its variants the one carrying every label the sheet wrote ("M / Red"),
 * else its first. Items the store doesn't sell get one archived product per
 * title, priced as first sold, without stock (D4).
 */
async function matchLines(
  tx: TenantTx,
  jobId: string,
  orders: readonly ImportOrder[],
  locale: Locale,
): Promise<Map<ImportOrder['lines'][number], Matched>> {
  const found = await candidates(tx, orders);
  const bySku = new Map<string, Candidate>();
  const byTitle = new Map<string, Candidate[]>();
  for (const c of found) {
    if (c.sku && !bySku.has(key(c.sku))) bySku.set(key(c.sku), c);
    for (const t of new Set(c.titles)) {
      const list = byTitle.get(t) ?? [];
      // One product per title: the first found (live before archived, oldest first).
      if (!list.length || list[0]?.productId === c.productId) byTitle.set(t, [...list, c]);
    }
  }
  const out = new Map<ImportOrder['lines'][number], Matched>();
  const made = new Map<string, Matched>();
  const toMake: { title: string; price: number }[] = [];
  const asMatched = (c: Candidate, withLabels: boolean): Matched => ({
    variantId: c.id,
    productId: c.productId,
    title: c.title,
    optionLabels: withLabels ? c.optionLabels : [],
    sku: c.sku,
    costPrice: c.costPrice === null ? null : Number(c.costPrice),
  });
  const sheetLabels = (text: string | null): Localized[] =>
    text ? (labelTokens(text).length ? [{ [locale]: text }] : []) : [];
  for (const line of orders.flatMap((o) => o.lines)) {
    const bySkuHit = line.sku ? bySku.get(key(line.sku)) : undefined;
    if (bySkuHit) {
      out.set(line, asMatched(bySkuHit, true));
      continue;
    }
    const variants = byTitle.get(key(line.title));
    if (variants?.length) {
      const tokens = line.variant ? labelTokens(line.variant) : [];
      const exact = tokens.length
        ? variants.find((v) => tokens.every((t) => v.labels.includes(t)))
        : undefined;
      const first = variants[0] as Candidate;
      out.set(
        line,
        exact
          ? asMatched(exact, true)
          : { ...asMatched(first, false), optionLabels: sheetLabels(line.variant) },
      );
      continue;
    }
    const k = key(line.title);
    if (!made.has(k) && !toMake.some((m) => key(m.title) === k)) {
      toMake.push({ title: line.title, price: line.unitPrice });
    }
  }
  if (toMake.length) {
    const productIds: string[] = [];
    for (const item of toMake) {
      const productId = uuidv7();
      productIds.push(productId);
      await tx.db.insert(schema.products).values({
        id: productId,
        status: 'archived',
        metadata: { importedFrom: jobId, fromOrderHistory: true },
      });
      const slug = await chooseSlug(tx, 'product', {
        locale,
        entityId: productId,
        title: item.title,
        fallbackTitle: 'product',
      });
      await tx.db
        .insert(schema.productTranslations)
        .values({ productId, locale, title: item.title, slug });
      const [variant] = await tx.db
        .insert(schema.variants)
        .values({ productId, optionsKey: '', price: item.price, trackInventory: false })
        .returning({ id: schema.variants.id });
      made.set(key(item.title), {
        variantId: variant?.id as string,
        productId,
        title: { [locale]: item.title },
        optionLabels: [],
        sku: null,
        costPrice: null,
      });
    }
    await refreshPriceRange(tx, productIds);
  }
  for (const line of orders.flatMap((o) => o.lines)) {
    if (out.has(line)) continue;
    const m = made.get(key(line.title));
    if (m) out.set(line, { ...m, optionLabels: sheetLabels(line.variant) });
  }
  return out;
}

/** Orders a second import of the same history would repeat: by old number, else by day, phone and total. */
async function alreadyImported(
  tx: TenantTx,
  orders: readonly ImportOrder[],
): Promise<Set<ImportOrder>> {
  const phones = [...new Set(orders.map((o) => o.customer.phone))];
  const { rows } = await tx.db.execute<{
    phone: string;
    day: string;
    total: string;
    number: string | null;
  }>(sql`
    select o.phone, to_char(o.placed_at at time zone 'Asia/Dhaka', 'YYYY-MM-DD') as day,
           o.total, o.metadata->>'importNumber' as number
      from store.orders o
     where o.phone = any(${sql.param(phones)}::text[]) and o.metadata ? 'importJobId'`);
  const numbers = new Set(rows.flatMap((r) => (r.number ? [key(r.number)] : [])));
  const facts = new Set(rows.map((r) => `${r.phone}|${r.day}|${Number(r.total)}`));
  const out = new Set<ImportOrder>();
  for (const o of orders) {
    const total = orderSubtotal(o) - o.discount + o.deliveryFee;
    if (
      o.number
        ? numbers.has(key(o.number))
        : facts.has(`${o.customer.phone}|${o.placedAt.slice(0, 10)}|${total}`)
    ) {
      out.add(o);
    }
  }
  return out;
}

/** `n` new order numbers from the store's counter, in a row. */
async function takeNumbers(tx: TenantTx, n: number): Promise<number> {
  const { rows } = await tx.db.execute<{ value: string }>(sql`
    insert into store.counters (name, value) values ('order_number', ${FIRST_ORDER_NUMBER + n - 1})
    on conflict (tenant_id, name) do update set value = store.counters.value + ${n}
    returning value`);
  return Number(rows[0]?.value) - n + 1;
}

/** The orders, written together: their lines, discount, payment, shipment and history. */
async function writeOrders(
  tx: TenantTx,
  jobId: string,
  orders: readonly ImportOrder[],
  matched: Map<ImportOrder['lines'][number], Matched>,
  customerIds: Map<string, string>,
  locale: Locale,
  withCost: boolean,
): Promise<void> {
  if (!orders.length) return;
  let number = await takeNumbers(tx, orders.length);
  const orderRows: (typeof schema.orders.$inferInsert)[] = [];
  const lineRows: (typeof schema.orderLines.$inferInsert)[] = [];
  const adjustmentRows: (typeof schema.orderAdjustments.$inferInsert)[] = [];
  const shareRows: (typeof schema.orderLineAdjustments.$inferInsert)[] = [];
  const paymentRows: (typeof schema.payments.$inferInsert)[] = [];
  const shipmentRows: (typeof schema.shipments.$inferInsert)[] = [];
  const shipmentLineRows: (typeof schema.shipmentLines.$inferInsert)[] = [];
  const historyRows: (typeof schema.orderHistory.$inferInsert)[] = [];
  for (const o of orders) {
    const orderId = uuidv7();
    const at = new Date(o.placedAt);
    const subtotal = orderSubtotal(o);
    const total = subtotal - o.discount + o.deliveryFee;
    const completed = o.status === 'completed';
    const returned = o.status === 'returned';
    const cancelled = !completed;
    const lineSubtotals = o.lines.map((l) => l.unitPrice * l.quantity);
    const shares =
      o.discount > 0 && subtotal > 0
        ? allocate(money(o.discount), lineSubtotals).map((m) => m.amount)
        : o.lines.map(() => 0);
    let address = null;
    const place = o.customer.addresses[0];
    if (place) {
      try {
        address = addressSnapshot(place);
      } catch {
        address = null;
      }
    }
    let costEstimated = false;
    const lineIds = o.lines.map(() => uuidv7());
    o.lines.forEach((l, position) => {
      const m = matched.get(l);
      if (!m) throw new Error('an order line without a variant');
      const cost = withCost && l.costPrice !== null ? l.costPrice : m.costPrice;
      if (cost !== null && (l.costPrice === null || !withCost)) costEstimated = true;
      const lineSubtotal = lineSubtotals[position] ?? 0;
      const discount = shares[position] ?? 0;
      lineRows.push({
        id: lineIds[position] as string,
        orderId,
        variantId: m.variantId,
        productId: m.productId,
        title: Object.keys(m.title).length ? m.title : { [locale]: l.title },
        optionLabels: m.optionLabels,
        sku: l.sku ?? m.sku,
        unitPrice: l.unitPrice,
        costPrice: cost,
        quantity: l.quantity,
        lineSubtotal,
        discountTotal: discount,
        lineTotal: lineSubtotal - discount,
        shippedQuantity: completed ? l.quantity : 0,
        position,
      });
    });
    if (o.discount > 0) {
      const adjustmentId = uuidv7();
      adjustmentRows.push({
        id: adjustmentId,
        orderId,
        kind: 'manual',
        target: 'order',
        title: { bn: 'ছাড়', en: 'Discount' },
        amount: o.discount,
        reason: 'Imported',
      });
      lineIds.forEach((orderLineId, i) => {
        const amount = shares[i] ?? 0;
        if (amount > 0) shareRows.push({ orderLineId, adjustmentId, amount });
      });
    }
    if (completed && total > 0) {
      paymentRows.push({
        orderId,
        provider: o.payment === 'cod' ? 'cod' : 'manual',
        method: o.payment,
        status: 'paid',
        amount: total,
        settledAt: at,
        metadata: { imported: true },
      });
    }
    if (completed || returned) {
      const shipmentId = uuidv7();
      shipmentRows.push({
        id: shipmentId,
        orderId,
        status: completed ? 'delivered' : 'returned',
        shippedAt: at,
        ...(completed ? { deliveredAt: at } : { failedAt: at, returnedAt: at }),
        metadata: { imported: true },
      });
      o.lines.forEach((l, i) => {
        shipmentLineRows.push({
          shipmentId,
          orderLineId: lineIds[i] as string,
          quantity: l.quantity,
        });
      });
    }
    const status = completed ? 'completed' : 'cancelled';
    orderRows.push({
      id: orderId,
      number,
      status,
      paymentStatus: completed ? 'paid' : 'unpaid',
      deliveryStatus: completed ? 'delivered' : returned ? 'failed' : 'not_shipped',
      source: o.source,
      customerId: customerIds.get(o.customer.phone) as string,
      phone: o.customer.phone,
      contact: {
        name: o.customer.name,
        phone: o.customer.phone,
        ...(o.customer.email ? { email: o.customer.email } : {}),
      },
      address,
      subtotal,
      discountTotal: o.discount,
      deliveryFee: o.deliveryFee,
      total,
      paidTotal: completed ? total : 0,
      locale,
      customerNote: o.note,
      tags: ['imported'],
      metadata: {
        importJobId: jobId,
        ...(o.number ? { importNumber: o.number } : {}),
        ...(costEstimated ? { costEstimated: true } : {}),
      },
      placedAt: at,
      ...(completed ? { completedAt: at } : {}),
      ...(cancelled
        ? {
            cancelledAt: at,
            cancelledBy: 'system' as const,
            cancelCode: o.status === 'fake' ? ('fake' as const) : ('other' as const),
            cancelReason: returned ? 'Imported: returned undelivered' : 'Imported',
          }
        : {}),
    });
    historyRows.push({
      orderId,
      machine: 'order',
      fromStatus: null,
      toStatus: status,
      event: 'import',
      actorType: 'system',
      actorId: null,
      reason: null,
      data: {
        importJobId: jobId,
        row: o.row,
        ...(o.number ? { number: o.number } : {}),
        as: o.status,
      },
    });
    number += 1;
  }
  await tx.db.insert(schema.orders).values(orderRows);
  await tx.db.insert(schema.orderLines).values(lineRows);
  if (adjustmentRows.length) await tx.db.insert(schema.orderAdjustments).values(adjustmentRows);
  if (shareRows.length) await tx.db.insert(schema.orderLineAdjustments).values(shareRows);
  if (paymentRows.length) await tx.db.insert(schema.payments).values(paymentRows);
  if (shipmentRows.length) await tx.db.insert(schema.shipments).values(shipmentRows);
  if (shipmentLineRows.length) await tx.db.insert(schema.shipmentLines).values(shipmentLineRows);
  await tx.db.insert(schema.orderHistory).values(historyRows);

  // What the customers' records count: orders not cancelled, what was spent
  // on delivered ones, parcels that came back, and the first and last order.
  const byPhone = new Map<
    string,
    { phone: string; orders: number; spent: number; failed: number; first: string; last: string }
  >();
  for (const o of orders) {
    const total = orderSubtotal(o) - o.discount + o.deliveryFee;
    const c = byPhone.get(o.customer.phone) ?? {
      phone: o.customer.phone,
      orders: 0,
      spent: 0,
      failed: 0,
      first: o.placedAt,
      last: o.placedAt,
    };
    if (o.status === 'completed') {
      c.orders += 1;
      c.spent += total;
    }
    if (o.status === 'returned') c.failed += 1;
    if (Date.parse(o.placedAt) < Date.parse(c.first)) c.first = o.placedAt;
    if (Date.parse(o.placedAt) > Date.parse(c.last)) c.last = o.placedAt;
    byPhone.set(o.customer.phone, c);
  }
  await tx.db.execute(sql`
    update store.customers c
       set order_count = c.order_count + x.orders,
           total_spent = c.total_spent + x.spent,
           failed_deliveries = c.failed_deliveries + x.failed,
           first_order_at = least(coalesce(c.first_order_at, x.first), x.first),
           last_order_at = greatest(coalesce(c.last_order_at, x.last), x.last)
      from jsonb_to_recordset(${JSON.stringify([...byPhone.values()])}::jsonb)
        as x(phone text, orders int, spent bigint, failed int, first timestamptz, last timestamptz)
     where c.phone = x.phone and c.deleted_at is null`);
}

/** A database refusal as the order's row error; anything else is thrown. */
function refusal(e: unknown, order: ImportOrder): ImportError {
  const { code, constraint } = pgError(e);
  if (!code?.startsWith('23')) throw e;
  return {
    row: order.row,
    field: '',
    code: 'invalid',
    message: importMessage('databaseRefused', { reason: constraint ?? code }),
  };
}

/**
 * One chunk of past orders, validated again (the browser's check isn't a
 * trust boundary). The chunk's orders are written together; when the
 * database refuses that, they are written one at a time, so only the order
 * at fault fails.
 */
export async function processOrderChunk(
  tx: TenantTx,
  job: { id: string; chunkCount: number; withCost: boolean },
  message: ImportMessage,
  list: unknown[],
): Promise<ImportMessage | null> {
  const errors: ImportError[] = [];
  const valid: ImportOrder[] = [];
  for (const [i, raw] of list.entries()) {
    const parsed = importOrder.safeParse(raw);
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
      message: issue?.message ?? 'invalid order',
    });
  }
  valid.sort((a, b) => Date.parse(a.placedAt) - Date.parse(b.placedAt) || a.row - b.row);
  const repeated = valid.length ? await alreadyImported(tx, valid) : new Set<ImportOrder>();
  for (const o of repeated) {
    errors.push({
      row: o.row,
      field: 'number',
      code: 'duplicate',
      message: importMessage('orderAlreadyImported'),
    });
  }
  let orders = valid.filter((o) => !repeated.has(o));
  let created = 0;
  let failed = list.length - valid.length;
  if (orders.length) {
    const { defaultLocale: locale } = await storeCatalogContext(tx);
    // The customers first: one per phone, the first row's details for a new one.
    const firstByPhone = new Map<string, ImportOrder['customer']>();
    for (const o of orders) {
      const known = firstByPhone.get(o.customer.phone);
      if (!known)
        firstByPhone.set(o.customer.phone, { ...o.customer, addresses: [...o.customer.addresses] });
      else {
        for (const a of o.customer.addresses) {
          if (!known.addresses.some((k) => k.areaId === a.areaId && key(k.line) === key(a.line))) {
            known.addresses.push(a);
          }
        }
        known.addresses = known.addresses.slice(0, 10);
      }
    }
    await writeImportedCustomers(tx, [...firstByPhone.values()], 'keep');
    const { rows: ids } = await tx.db.execute<{ id: string; phone: string }>(sql`
      select id, phone from store.customers
       where phone = any(${sql.param([...firstByPhone.keys()])}::text[]) and deleted_at is null`);
    const customerIds = new Map(ids.map((r) => [r.phone, r.id]));
    const matched = await matchLines(tx, job.id, orders, locale);
    await tx.db.execute(sql`savepoint import_orders`);
    try {
      await writeOrders(tx, job.id, orders, matched, customerIds, locale, job.withCost);
      await tx.db.execute(sql`release savepoint import_orders`);
      created = orders.length;
    } catch (e) {
      await tx.db.execute(sql`rollback to savepoint import_orders`);
      if (!pgError(e).code?.startsWith('23')) throw e;
      const written: ImportOrder[] = [];
      for (const o of orders) {
        await tx.db.execute(sql`savepoint import_order`);
        try {
          await writeOrders(tx, job.id, [o], matched, customerIds, locale, job.withCost);
          await tx.db.execute(sql`release savepoint import_order`);
          written.push(o);
        } catch (one) {
          await tx.db.execute(sql`rollback to savepoint import_order`);
          errors.push(refusal(one, o));
          failed += 1;
        }
      }
      created = written.length;
      orders = written;
    }
    if (orders.length) {
      const days = orders.map((o) => o.placedAt.slice(0, 10)).sort();
      await refreshSummaries(tx, days[0] as string, days.at(-1) as string);
    }
  }
  await recordErrors(tx, job.id, errors);
  const next = message.chunk + 1;
  const last = next >= job.chunkCount;
  await tx.db
    .update(j)
    .set({
      nextChunk: next,
      processed: sql`least(${j.processed} + ${list.length}, ${j.total})`,
      created: sql`${j.created} + ${created}`,
      failed: sql`${j.failed} + ${failed}`,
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
    after: { chunk: message.chunk, kind: 'orders', created, skipped: repeated.size, failed },
  });
  return last ? null : { ...message, chunk: next };
}
