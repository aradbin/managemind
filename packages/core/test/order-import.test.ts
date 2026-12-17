// Order history imports (generic-import-plan §4.7): past orders as completed,
// cancelled or returned history, with their customers, matched lines,
// archived products for items the store doesn't sell, new numbers in date
// order, customer totals, reports, and a second import that skips them.
import { permissionsOf, type StoreRole } from '@managemind/shared';
import {
  groupOrders,
  matchOrderColumns,
  orderColumns,
  orderContext,
  parseOrderRow,
} from '@managemind/shared/orders/order-import';
import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Actor,
  countProducts,
  createImportJob,
  createProduct,
  createTenant,
  getImportJob,
  listImportErrors,
  orderSettings,
  phoneRisks,
  processImportChunk,
  setProductOptions,
  startImport,
  systemActor,
  type TenantTx,
  withTenant,
} from '../src';
import { connectApp } from './setup';

let app: pg.Client;
let store: string;
const actorAs = (role: StoreRole): Actor => ({
  kind: 'user',
  userId: '0199d000-0000-7000-8000-0000000000ef',
  platformRole: null,
  permissions: permissionsOf(role),
  tenantId: store,
  storeRole: role,
});

beforeAll(async () => {
  app = await connectApp();
  const slug = `ordimp${Date.now().toString(36)}`;
  store = (
    await createTenant(app, systemActor, {
      slug,
      name: 'Order import test',
      defaultLocale: 'en',
      owner: { email: `${slug}@example.test`, name: 'Owner' },
    })
  ).id;
});
afterAll(() => app.end());
const run = <T>(fn: (tx: TenantTx) => Promise<T>) => withTenant(app, store, fn);

/** The sheet as the wizard sends it: matched, parsed, grouped, oldest first. */
function stage(table: string[][]) {
  const [header = [], ...rows] = table;
  const columns = orderColumns(matchOrderColumns(header, rows));
  const context = orderContext(rows, columns);
  return groupOrders(
    rows.map((cells, i) => parseOrderRow(cells, columns, i + 2, context)),
    { open: 'skip', source: 'facebook', now: new Date('2026-12-17T00:00:00Z') },
  );
}

async function importOrders(orders: unknown[], chunk = 50) {
  const owner = actorAs('owner');
  const chunks: unknown[][] = [];
  for (let i = 0; i < orders.length; i += chunk) chunks.push(orders.slice(i, i + chunk));
  const job = await run((tx) =>
    createImportJob(tx, owner, {
      kind: 'orders',
      fileName: 'orders.csv',
      chunkCount: chunks.length,
      total: orders.length,
    }),
  );
  await run((tx) => startImport(tx, owner, job.id));
  for (const [i, list] of chunks.entries()) {
    await processImportChunk(app, { tenantId: store, jobId: job.id, chunk: i }, list);
  }
  return {
    job: await run((tx) => getImportJob(tx, owner, job.id)),
    errors: (await run((tx) => listImportErrors(tx, owner, job.id))).items,
  };
}

const SHEET = [
  [
    'Order No',
    'Date',
    'Name',
    'Phone',
    'Address',
    'Product',
    'SKU',
    'Size',
    'Price',
    'Qty',
    'Delivery',
    'Discount',
    'Status',
    'Payment',
  ],
  [
    'A-2',
    '15/03/2025',
    'Rina',
    '01711000201',
    'House 5, Mirpur 10, Dhaka',
    'Cotton Panjabi',
    '',
    'L',
    '1500',
    '2',
    '60',
    '100',
    'Delivered',
    'bKash',
  ],
  [
    'A-2',
    '15/03/2025',
    'Rina',
    '01711000201',
    '',
    'Old Scarf',
    '',
    '',
    '300',
    '1',
    '60',
    '100',
    'Delivered',
    'bKash',
  ],
  [
    'A-1',
    '14/03/2025',
    'Mina',
    '01811000202',
    'Dhanmondi, Dhaka',
    'Shirt',
    'SH-1',
    '',
    '800',
    '1',
    '0',
    '',
    'Returned',
    '',
  ],
  [
    'A-3',
    '16/03/2025',
    'Rina',
    '01711000201',
    '',
    'old scarf',
    '',
    '',
    '350',
    '1',
    '0',
    '',
    'Cancelled',
    '',
  ],
  [
    'A-4',
    '17/03/2025',
    'Tina',
    '01911000203',
    '',
    'Shirt',
    '',
    '',
    '800',
    '1',
    '0',
    '',
    'Fake',
    '',
  ],
];

describe('the order history import', () => {
  it('writes past orders as history, with customers, matched lines and reports', async () => {
    const owner = actorAs('owner');
    // The store sells a Panjabi in M and L, and a shirt by SKU.
    const panjabi = await run((tx) =>
      createProduct(tx, owner, {
        translations: { en: { title: 'Cotton Panjabi' } },
        variant: { price: 150_000, costPrice: 90_000 },
      }),
    );
    const sized = await run((tx) =>
      setProductOptions(tx, owner, panjabi.id, [
        { name: { en: 'Size' }, values: [{ label: { en: 'M' } }, { label: { en: 'L' } }] },
      ]),
    );
    const large = sized.variants[1]?.id;
    const shirt = await run((tx) =>
      createProduct(tx, owner, {
        status: 'active',
        translations: { en: { title: 'Formal Shirt' } },
        variant: { price: 80_000, sku: 'SH-1' },
      }),
    );
    const productsBefore = await run((tx) => countProducts(tx));

    const staged = stage(SHEET);
    expect(staged.errors).toEqual([]);
    expect(staged.orders.map((o) => o.number)).toEqual(['A-1', 'A-2', 'A-3', 'A-4']);
    const { job, errors } = await importOrders(staged.orders, 2);
    expect(errors).toEqual([]);
    expect(job).toMatchObject({ kind: 'orders', status: 'done', created: 4, failed: 0 });

    const orders = await run(
      async (tx) =>
        (
          await tx.db.execute<Record<string, unknown>>(sql`
          select o.number::int, o.status, o.payment_status as "payment", o.delivery_status as "delivery",
                 o.cancel_code as "cancelCode", o.subtotal::int, o.discount_total::int as discount,
                 o.delivery_fee::int as "deliveryFee", o.total::int, o.paid_total::int as paid,
                 o.metadata->>'importNumber' as "old", o.tags,
                 to_char(o.placed_at at time zone 'Asia/Dhaka', 'YYYY-MM-DD') as day,
                 (o.address->>'areaId') is not null as "hasAddress",
                 (select json_agg(json_build_object('variant', l.variant_id, 'qty', l.quantity,
                     'discount', l.discount_total::int, 'shipped', l.shipped_quantity,
                     'labels', l.option_labels) order by l.position)
                    from store.order_lines l where l.order_id = o.id) as lines,
                 (select json_agg(json_build_object('method', p.method, 'status', p.status, 'amount', p.amount::int))
                    from store.payments p where p.order_id = o.id) as payments,
                 (select json_agg(s.status) from store.shipments s where s.order_id = o.id) as shipments
            from store.orders o order by o.number`)
        ).rows,
    );
    // New numbers in date order, from the store's first; the old number kept.
    expect(orders.map((o) => [o.number, o.old, o.day])).toEqual([
      [1001, 'A-1', '2025-03-14'],
      [1002, 'A-2', '2025-03-15'],
      [1003, 'A-3', '2025-03-16'],
      [1004, 'A-4', '2025-03-17'],
    ]);
    const [mina, rina, cancelled, fake] = orders;
    // Returned: cancelled, with a shipment that came back.
    expect(mina).toMatchObject({
      status: 'cancelled',
      delivery: 'failed',
      cancelCode: 'other',
      payments: null,
      shipments: ['returned'],
      hasAddress: true,
    });
    const minaLines = (mina?.lines ?? []) as { variant: string }[];
    expect(minaLines[0]?.variant).toBe(shirt.variants[0]?.id);
    // Delivered: completed and paid, with the discount shared between lines.
    expect(rina).toMatchObject({
      status: 'completed',
      payment: 'paid',
      delivery: 'delivered',
      subtotal: 330_000,
      discount: 10_000,
      total: 326_000,
      paid: 326_000,
      tags: ['imported'],
      payments: [{ method: 'bkash', status: 'paid', amount: 326_000 }],
      shipments: ['delivered'],
    });
    const rinaLines = rina?.lines as {
      variant: string;
      discount: number;
      shipped: number;
      labels: unknown;
    }[];
    expect(rinaLines[0]).toMatchObject({ variant: large, shipped: 2, labels: [{ en: 'L' }] });
    expect(rinaLines.map((l) => l.discount)).toEqual([9_091, 909]);
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      delivery: 'not_shipped',
      shipments: null,
    });
    expect(fake).toMatchObject({ status: 'cancelled', cancelCode: 'fake' });

    // One archived product for "Old Scarf", both spellings, outside the plan's count.
    const scarf = await run(
      async (tx) =>
        (
          await tx.db.execute<{ status: string; lines: number }>(sql`
          select p.status, (select count(*)::int from store.order_lines l where l.product_id = p.id) as lines
            from store.products p join store.product_translations t on t.product_id = p.id
           where lower(t.title) = 'old scarf'`)
        ).rows,
    );
    expect(scarf).toEqual([{ status: 'archived', lines: 2 }]);
    expect(await run((tx) => countProducts(tx))).toBe(productsBefore);

    // The customers' records: delivered orders and spend, parcels that came back.
    const customers = await run(
      async (tx) =>
        (
          await tx.db.execute(sql`
          select phone, name, order_count as orders, total_spent::int as spent, failed_deliveries as failed,
                 to_char(first_order_at at time zone 'Asia/Dhaka', 'YYYY-MM-DD') as first,
                 to_char(last_order_at at time zone 'Asia/Dhaka', 'YYYY-MM-DD') as last
            from store.customers order by phone`)
        ).rows,
    );
    expect(customers).toEqual([
      {
        phone: '+8801711000201',
        name: 'Rina',
        orders: 1,
        spent: 326_000,
        failed: 0,
        first: '2025-03-15',
        last: '2025-03-16',
      },
      {
        phone: '+8801811000202',
        name: 'Mina',
        orders: 0,
        spent: 0,
        failed: 1,
        first: '2025-03-14',
        last: '2025-03-14',
      },
      {
        phone: '+8801911000203',
        name: 'Tina',
        orders: 0,
        spent: 0,
        failed: 0,
        first: '2025-03-17',
        last: '2025-03-17',
      },
    ]);
    // The phones' delivery records count the history.
    const risks = await run(async (tx) =>
      phoneRisks(
        tx,
        ['+8801711000201', '+8801811000202', '+8801911000203'],
        (await orderSettings(tx)).settings,
      ),
    );
    expect(risks.get('+8801711000201')?.history).toMatchObject({ delivered: 1, cancelled: 1 });
    expect(risks.get('+8801811000202')?.history).toMatchObject({ returned: 1 });
    expect(risks.get('+8801911000203')?.history).toMatchObject({ fake: 1 });

    // Reports count the delivered order on its day.
    const sales = await run(
      async (tx) =>
        (
          await tx.db.execute(
            sql`select day::text, orders_delivered as orders, net_sales::int as net from store.daily_sales where day = '2025-03-15'`,
          )
        ).rows,
    );
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({ day: '2025-03-15', orders: 1 });

    // The same file again changes nothing.
    const again = await importOrders(staged.orders);
    expect(again.job).toMatchObject({ created: 0, failed: 0 });
    expect(again.errors.map((e) => e.code)).toEqual([
      'duplicate',
      'duplicate',
      'duplicate',
      'duplicate',
    ]);
    const count = await run(
      async (tx) =>
        (await tx.db.execute<{ n: number }>(sql`select count(*)::int as n from store.orders`))
          .rows[0]?.n,
    );
    expect(count).toBe(4);
  });

  it('needs orders.write and customers.write', async () => {
    await expect(
      run((tx) =>
        createImportJob(tx, actorAs('viewer'), {
          kind: 'orders',
          fileName: 'o.csv',
          chunkCount: 1,
          total: 1,
        }),
      ),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});
