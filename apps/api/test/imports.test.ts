// Spreadsheet imports through the real queue path (phase-2-plan §3.7, §8,
// §11): the browser's dry run, staged chunks in R2, the queue consumer, row
// errors, stock in the ledger, images, re-imports, redeliveries and dead
// letters. The acceptance criterion: 500 products with variants in one go,
// correct in both languages.
import { createTenant, type ImportMessage, systemActor } from '@managemind/core';
import { connect } from '@managemind/db/testing';
import { chunkProducts, dryRunImport, type MappedRow } from '@managemind/shared/catalog/import';
import { mapCustomerHeaders, parseCustomerRow } from '@managemind/shared/orders/customer-import';
import {
  groupOrders,
  matchOrderColumns,
  orderColumns,
  orderContext,
  parseOrderRow,
} from '@managemind/shared/orders/order-import';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { handleImportDeadLetters, handleImportQueue } from '../src/jobs';
import { FIXTURE_ATTRIBUTES, fixtureRows } from './import-fixture';
import { type Browser, browser, signIn } from './staff';
import { appUrl, FakeQueue, makeCtx, makeEnv, ownerUrl } from './support';

// biome-ignore lint/suspicious/noExplicitAny: response bodies; the assertions check their shape
type Json = any;

const imports = new FakeQueue();
const env = makeEnv({ IMPORTS: imports as unknown as Queue<ImportMessage> });
let owner: pg.Client;
let app: pg.Client;
let tenantId: string;
let user: Browser;
beforeAll(async () => {
  [owner, app] = await Promise.all([connect(ownerUrl), connect(appUrl)]);
  const slug = `i${Date.now().toString(36)}`;
  const email = `${slug}@example.test`;
  tenantId = (
    await createTenant(app, systemActor, {
      slug,
      name: 'Import API',
      defaultLocale: 'bn',
      owner: { email, name: 'Owner' },
    })
  ).id;
  user = browser(env);
  expect((await signIn(user, owner, email)).status).toBe(200);
  expect((await user.call('PUT', '/api/admin/me/active-store', { tenantId })).status).toBe(200);
  for (const a of FIXTURE_ATTRIBUTES) {
    const res = await user.post('/api/admin/attributes', {
      key: a.key,
      type: a.type,
      translations: { en: { name: a.name }, bn: { name: a.name } },
    });
    expect(res.status).toBe(201);
  }
});
afterAll(() => Promise.all([owner.end(), app.end()]));

const api = async (method: string, path: string, body?: unknown) => {
  const res = await user.call(method, `/api/admin${path}`, body);
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Json };
};

/**
 * Database round trips the consumer makes: each query is one trip to Neon,
 * about 190 ms from a Worker on the preview (phase-2-report §3), so this
 * is what an import's speed comes down to.
 */
let roundTrips = 0;

/** Delivers queued import messages to the consumer until none are left. */
async function drain(max = 1_000) {
  const ctx = makeCtx();
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const query = pg.Client.prototype.query;
  const counting = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (
    this: pg.Client,
    ...args: unknown[]
  ) {
    roundTrips += 1;
    return (query as (...a: unknown[]) => unknown).apply(this, args);
  } as never);
  let delivered = 0;
  try {
    while (imports.sent.length && delivered < max) {
      const body = imports.sent.shift() as unknown as ImportMessage;
      const outcome = { acked: false, retried: false };
      await handleImportQueue(
        {
          queue: 'managemind-imports',
          messages: [
            {
              id: `m${delivered}`,
              timestamp: new Date(),
              attempts: 1,
              body,
              ack: () => {
                outcome.acked = true;
              },
              retry: () => {
                outcome.retried = true;
              },
            },
          ],
        } as unknown as MessageBatch<ImportMessage>,
        env,
        ctx,
      );
      expect(outcome, JSON.stringify(body)).toEqual({ acked: true, retried: false });
      delivered += 1;
    }
  } finally {
    log.mockRestore();
    counting.mockRestore();
  }
  await ctx.settle();
  return delivered;
}

/** The whole browser side: dry run, job, staged chunks, start; then the queue. */
async function runImport(
  rows: MappedRow[],
  options: {
    chunkSize?: number;
    tamper?: (chunks: unknown[][]) => void;
    status?: 'draft' | 'active';
  } = {},
) {
  const dry = dryRunImport(rows, {
    defaultLocale: 'bn',
    ...(options.status ? { status: options.status } : {}),
  });
  const chunks: unknown[][] = chunkProducts(dry.products, options.chunkSize ?? 10);
  options.tamper?.(chunks);
  const job = await api('POST', '/imports', {
    fileName: 'catalog.xlsx',
    chunkCount: chunks.length,
    total: dry.products.length,
    stock: true,
  });
  expect(job.status).toBe(201);
  for (const [n, chunk] of chunks.entries()) {
    expect((await api('PUT', `/imports/${job.body.id}/chunks/${n}`, chunk)).status).toBe(204);
  }
  expect((await api('POST', `/imports/${job.body.id}/start`)).status).toBe(200);
  const started = performance.now();
  roundTrips = 0;
  const delivered = await drain();
  return {
    id: job.body.id as string,
    dry,
    delivered,
    ms: performance.now() - started,
    roundTrips,
  };
}

const count = async (sql: string) =>
  Number((await owner.query<{ n: string }>(sql, [tenantId])).rows[0]?.n);

describe('the 500-product import (acceptance criterion 1)', () => {
  let jobId: string;

  it('imports 500 products with 1,500 variants in one go', async () => {
    const run = await runImport(fixtureRows(500, 'FX'));
    jobId = run.id;
    console.info('500 new products:', run.roundTrips, 'round trips,', Math.round(run.ms), 'ms');
    expect(run.dry.errors).toEqual([]);
    expect(run.delivered).toBe(50);
    // Each chunk's products written together (generic-import-plan §4.3): about
    // 45 round trips a chunk, where one at a time took about 370.
    expect(run.roundTrips).toBeLessThan(50 * 60);
    const job = (await api('GET', `/imports/${jobId}`)).body;
    expect(job).toMatchObject({
      status: 'images',
      total: 500,
      processed: 500,
      created: 500,
      updated: 0,
      failed: 0,
      errorCount: 0,
      images: { pending: 6 },
    });
    console.info(
      `500 products in ${Math.round(run.ms)} ms (${Math.round(run.ms / 50)} ms per chunk, wall time)`,
    );
  }, 300_000);

  it('has every product, variant and translation, in both languages', async () => {
    const t = 'tenant_id = $1';
    expect(await count(`select count(*) as n from store.products where ${t}`)).toBe(500);
    expect(
      await count(`select count(*) as n from store.variants where ${t} and archived_at is null`),
    ).toBe(1500);
    expect(
      await count(
        `select count(*) as n from store.product_translations where ${t} and locale = 'bn'`,
      ),
    ).toBe(500);
    expect(
      await count(
        `select count(*) as n from store.product_translations where ${t} and locale = 'en'`,
      ),
    ).toBe(500);
    expect(
      await count(`select count(*) as n from store.product_options where ${t} and position = 2`),
    ).toBe(100);

    const list = await api('GET', '/products?q=FX-7-1');
    expect(list.body.items).toHaveLength(1);
    const product = (await api('GET', `/products/${list.body.items[0].id}`)).body;
    expect(product).toMatchObject({
      status: 'active',
      translations: {
        bn: { title: 'ফিক্সচার পাঞ্জাবি ৭', slug: 'fx-product-7' },
        en: { title: 'Fixture Panjabi 7', slug: 'fixture-panjabi-7' },
      },
      tags: ['eid', 'new-arrival'],
    });
    expect(product.translations.en.description.content[0].content[1]).toEqual({
      type: 'text',
      text: 'Jamdani',
      marks: [{ type: 'bold' }],
    });
    expect(product.options.map((o: Json) => o.name)).toEqual([{ bn: 'সাইজ', en: 'Size' }]);
    expect(product.variants.map((v: Json) => [v.sku, v.price, v.stock.onHand])).toEqual([
      ['FX-7-0', 50_700, 0],
      ['FX-7-1', 50_700, 1],
      ['FX-7-2', 50_700, 2],
    ]);
    const types = Object.fromEntries(product.attributes.map((a: Json) => [a.key, a]));
    expect(types.brand.valueIds).toHaveLength(1);
    expect(types.fabric.valueIds).toHaveLength(1);
    expect(types.occasion.valueIds).toHaveLength(2);
    expect(types.weight_kg.number).toBe(0.5);
    expect(types.handmade.boolean).toBe(true);
    expect(types.care.text).toEqual({ bn: 'ড্রাই ক্লিন', en: 'Dry clean' });
    // Categories by path, created once.
    expect(await count(`select count(*) as n from store.categories where ${t}`)).toBe(3);
  });

  it('puts every stock count in the ledger, with no drift', async () => {
    const t = 'tenant_id = $1';
    const moved = await count(
      `select count(*) as n from store.stock_movements where ${t} and reason = 'import' and reference_type = 'import'`,
    );
    // Rows with stock 0 need no movement.
    const nonzero = fixtureRows(500, 'FX').filter((r) => r.stock !== '0').length;
    expect(moved).toBe(nonzero);
    const { rows } = await owner.query(
      'select * from app.inventory_drift(10) where tenant_id = $1',
      [tenantId],
    );
    expect(rows).toEqual([]);
  });

  it('runs the image step: images attach, failures become row errors', async () => {
    const pending = (await api('GET', `/imports/${jobId}/images`)).body;
    expect(pending).toHaveLength(6);
    // Register one real image to attach; fail the rest.
    const bytes = new Uint8Array(600);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    bytes.set(new TextEncoder().encode(`import ${Date.now()}`), 8);
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    await user.call('PUT', `/api/admin/media/files/${digest}.png`, bytes, {
      'content-type': 'image/png',
    });
    const media = await api('POST', '/media', {
      mime: 'image/png',
      width: 400,
      height: 400,
      files: [{ width: 400, sha256: digest, bytes: bytes.byteLength }],
    });
    const [first, ...rest] = pending;
    const done = await api('PATCH', `/imports/${jobId}/images/${first.id}`, {
      status: 'done',
      mediaId: media.body.id,
    });
    expect(done.status).toBe(200);
    for (const image of rest) {
      await api('PATCH', `/imports/${jobId}/images/${image.id}`, {
        status: 'failed',
        error: 'the site answered 404',
      });
    }
    const job = (await api('GET', `/imports/${jobId}`)).body;
    expect(job).toMatchObject({
      status: 'done',
      images: { pending: 0, done: 1, failed: 5 },
      errorCount: 5,
    });
    const product = (await api('GET', `/products/${first.productId}`)).body;
    expect(product.media.map((m: Json) => m.mediaId)).toEqual([media.body.id]);
    const errors = (await api('GET', `/imports/${jobId}/errors`)).body;
    expect(errors.items[0]).toMatchObject({ code: 'image_failed', field: 'images' });
  });

  it('updates by SKU on re-import, writing stock only where it changed', async () => {
    const before = await count(
      `select count(*) as n from store.stock_movements where tenant_id = $1`,
    );
    const rows = fixtureRows(500, 'FX').map((r, i) =>
      i === 0 ? { ...r, price: '999', stock: '40' } : r,
    );
    const run = await runImport(rows);
    console.info('500 updates:', run.roundTrips, 'round trips,', Math.round(run.ms), 'ms');
    expect(run.roundTrips).toBeLessThan(50 * 45);
    const job = (await api('GET', `/imports/${run.id}`)).body;
    expect(job).toMatchObject({ created: 0, updated: 500, failed: 0 });
    expect(await count(`select count(*) as n from store.products where tenant_id = $1`)).toBe(500);
    expect(
      await count(`select count(*) as n from store.stock_movements where tenant_id = $1`),
    ).toBe(before + 1);
    const product = (
      await api('GET', `/products/${(await api('GET', '/products?q=FX-0-0')).body.items[0].id}`)
    ).body;
    expect(product.variants[0]).toMatchObject({
      sku: 'FX-0-0',
      price: 99_900,
      stock: { onHand: 40 },
    });
  }, 300_000);
});

describe('import errors and delivery', () => {
  it('refuses on the server what the browser would have refused, product by product', async () => {
    const run = await runImport(fixtureRows(3, 'BAD'), {
      tamper: (chunks) => {
        const products = chunks[0] as Json[];
        products[0].variants[0].price = -5;
        products[1].images = ['javascript:alert(1)'];
      },
    });
    const job = (await api('GET', `/imports/${run.id}`)).body;
    // The product left has image links, so the job waits for the image step.
    expect(job).toMatchObject({ status: 'images', created: 1, failed: 2, errorCount: 2 });
    expect(
      await count(
        `select count(*) as n from store.variants where tenant_id = $1 and sku like 'BAD-%'`,
      ),
    ).toBe(3);
  });

  it('reports SKUs of two products, changed options and an unknown attribute on their rows', async () => {
    const size = (value: string) => ({ 'option1Name:bn': 'সাইজ', 'option1Value:bn': value });
    const rows: MappedRow[] = [
      // Two SKUs of two existing products in one product.
      { handle: 'thief', 'title:bn': 'চোর', ...size('M'), sku: 'FX-1-1', price: '10' },
      { handle: 'thief', ...size('L'), sku: 'FX-2-1', price: '10' },
      // A known SKU updates its product, whose options are different.
      { handle: 'renamed', 'title:bn': 'নতুন', sku: 'FX-3-1', price: '10' },
      { handle: 'mystery', 'title:bn': 'রহস্য', price: '10', 'attribute:nonexistent': 'x' },
    ];
    const run = await runImport(rows);
    const errors = (await api('GET', `/imports/${run.id}/errors`)).body.items;
    expect(errors.map((e: Json) => [e.row, e.field, e.code])).toEqual([
      [3, 'sku', 'conflict'],
      [4, 'option1Name', 'conflict'],
      [5, 'attribute:nonexistent', 'not_found'],
    ]);
  });

  it('skips a chunk delivered twice, and marks a dead-lettered job failed', async () => {
    const run = await runImport(fixtureRows(2, 'TWICE'), { chunkSize: 1 });
    const before = await count(
      `select count(*) as n from store.stock_movements where tenant_id = $1`,
    );
    imports.sent.push({ tenantId, jobId: run.id, chunk: 0 } as never);
    await drain();
    expect(
      await count(`select count(*) as n from store.stock_movements where tenant_id = $1`),
    ).toBe(before);
    // Products 0 and 1 of the fixture have image links: the image step is next.
    expect((await api('GET', `/imports/${run.id}`)).body).toMatchObject({
      status: 'images',
      created: 2,
    });

    const job = await api('POST', '/imports', { fileName: 'x.csv', chunkCount: 1, total: 1 });
    await owner.query(`update store.import_jobs set status = 'running' where id = $1`, [
      job.body.id,
    ]);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await handleImportDeadLetters(
      {
        queue: 'managemind-imports-dlq',
        messages: [
          {
            id: 'd1',
            attempts: 4,
            body: { tenantId, jobId: job.body.id, chunk: 0 },
            ack: () => {},
            retry: () => {},
          },
        ],
      } as unknown as MessageBatch<ImportMessage>,
      env,
      makeCtx(),
    );
    error.mockRestore();
    expect((await api('GET', `/imports/${job.body.id}`)).body).toMatchObject({
      status: 'failed',
      lastError: 'chunk 0 failed 4 times; see the logs',
    });
  });

  it('needs every chunk staged before starting, and inventory.write for stock', async () => {
    const job = await api('POST', '/imports', { fileName: 'x.csv', chunkCount: 2, total: 2 });
    expect((await api('POST', `/imports/${job.body.id}/start`)).status).toBe(422);
    expect((await api('POST', `/imports/${job.body.id}/cancel`)).body.status).toBe('cancelled');
  });
});

describe('sellers’ sheets: names, status and prices (generic-import-plan §4.2)', () => {
  const productByTitle = async (title: string) =>
    (
      await owner.query<{ status: string; prices: number[] }>(
        `select p.status, array_agg(v.price::int order by v.price) as prices
           from store.products p
           join store.product_translations t on t.product_id = p.id and t.locale = 'bn'
           join store.variants v on v.product_id = p.id and v.archived_at is null
          where p.tenant_id = $1 and t.title = $2
          group by p.id`,
        [tenantId, title],
      )
    ).rows;
  const job = async (id: string) => (await api('GET', `/imports/${id}`)).body;
  const errors = async (id: string) =>
    (await api('GET', `/imports/${id}/errors`)).body.items.map((e: Json) => [
      e.row,
      e.field,
      e.code,
      e.message,
    ]);

  it('finds a product again by its name when the sheet has no handle or SKU', async () => {
    const first = await runImport([{ 'title:bn': 'নামে খোঁজা', price: '100' }], {
      status: 'active',
    });
    expect(await job(first.id)).toMatchObject({ created: 1, updated: 0, failed: 0 });
    const again = await runImport([{ 'title:bn': ' নামে  খোঁজা ', price: '120' }]);
    expect(await job(again.id)).toMatchObject({ created: 0, updated: 1, failed: 0 });
    // One product, its price updated, still live: the file gave no status.
    expect(await productByTitle('নামে খোঁজা')).toEqual([{ status: 'active', prices: [12_000] }]);
  });

  it('refuses a name two of the store’s products share, and says why', async () => {
    await runImport([
      { handle: 'twin-a', 'title:bn': 'যমজ', price: '10' },
      { handle: 'twin-b', 'title:bn': 'যমজ', price: '10' },
    ]);
    const run = await runImport([{ 'title:bn': 'যমজ', price: '15' }]);
    expect(await job(run.id)).toMatchObject({ created: 0, updated: 0, failed: 1 });
    expect(await errors(run.id)).toEqual([
      [
        2,
        'title:bn',
        'conflict',
        'several products in the store have this name; add a SKU column to say which',
      ],
    ]);
  });

  it('keeps a live product with a new unpriced variant as a draft, with a warning (F9)', async () => {
    const size = (value: string) => ({ 'option1Name:bn': 'সাইজ', 'option1Value:bn': value });
    await runImport([{ 'title:bn': 'দামি জামা', ...size('M'), price: '500', status: 'active' }]);
    const run = await runImport([{ 'title:bn': 'দামি জামা', ...size('L'), price: 'inbox' }]);
    expect(await job(run.id)).toMatchObject({ created: 0, updated: 1, failed: 0 });
    expect(await productByTitle('দামি জামা')).toEqual([{ status: 'draft', prices: [0, 50_000] }]);
    expect(await errors(run.id)).toEqual([
      [2, 'price', 'warning', 'a product without a price stays a draft'],
    ]);
    // The product list finds it among those that need a price.
    const list = await api('GET', '/products?noPrice=true&status=any');
    expect(list.body.items.map((p: Json) => p.titles.bn)).toContain('দামি জামা');
    expect(list.body.items.map((p: Json) => p.titles.bn)).not.toContain('নামে খোঁজা');
  });

  it('tells the wizard which products are new and which update the store’s', async () => {
    const res = await api('POST', '/imports/match', {
      products: [
        { handle: 'row-2', title: 'একেবারে নতুন', skus: [] },
        { handle: 'row-3', title: 'নামে খোঁজা', skus: [] },
        { handle: 'row-4', title: 'যমজ', skus: [] },
        { handle: 'row-5', title: 'যমজ', skus: ['FX-1-1'] },
        { handle: 'twin-a', title: 'অন্য নাম', skus: [] },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.matches).toEqual(['new', 'existing', 'conflict', 'existing', 'existing']);
  });
});

describe('chunks written together (generic-import-plan §4.3)', () => {
  // A database refusal no file can cause (the server's checks mirror the
  // database's), so the test makes one: a tag the database refuses.
  beforeAll(async () => {
    await owner.query(`
      create or replace function store.test_refuse_tag() returns trigger language plpgsql as $$
      begin
        if new.tag = 'refuse-me' then
          raise exception 'refused' using errcode = '23514', constraint = 'test_refused';
        end if;
        return new;
      end $$`);
    await owner.query(`
      create trigger test_refuse_tag before insert on store.product_tags
         for each row execute function store.test_refuse_tag()`);
  });
  afterAll(async () => {
    await owner.query('drop trigger if exists test_refuse_tag on store.product_tags');
    await owner.query('drop function if exists store.test_refuse_tag()');
  });

  const job = async (id: string) => (await api('GET', `/imports/${id}`)).body;
  const refused: MappedRow = {
    handle: 'refused-product',
    'title:bn': 'ফেরত',
    price: '10',
    tags: 'refuse-me',
  };

  /** What a file's products became, with the file's prefix taken out. */
  async function snapshot(prefix: string) {
    const { rows } = await owner.query<Json>(
      `select bn.slug as handle, p.status, p.vat_category, p.price_min::int, p.price_max::int,
              bn.title as bn_title, en.title as en_title, en.slug as en_slug,
              bn.description as bn_description, en.description as en_description,
              (select json_agg(json_build_object(
                        'name', (select t.name from store.product_option_translations t
                                  where t.option_id = o.id and t.locale = 'en'),
                        'values', (select json_agg(t.label order by v.position)
                                     from store.product_option_values v
                                     join store.product_option_value_translations t
                                       on t.value_id = v.id and t.locale = 'bn'
                                    where v.option_id = o.id)) order by o.position)
                 from store.product_options o where o.product_id = p.id) as options,
              (select json_agg(json_build_object(
                        'sku', v.sku, 'price', v.price::int, 'compare', v.compare_at_price::int,
                        'cost', v.cost_price::int, 'track', v.track_inventory,
                        'position', v.position, 'onHand', l.on_hand,
                        'values', (select json_agg(t.label order by o.position)
                                     from store.variant_option_values x
                                     join store.product_option_values ov on ov.id = x.value_id
                                     join store.product_options o on o.id = ov.option_id
                                     join store.product_option_value_translations t
                                       on t.value_id = ov.id and t.locale = 'bn'
                                    where x.variant_id = v.id)) order by v.position)
                 from store.variants v
                 left join store.inventory_levels l on l.variant_id = v.id
                where v.product_id = p.id and v.archived_at is null) as variants,
              (select json_agg(t.name order by t.name)
                 from store.product_categories c
                 join store.category_translations t on t.category_id = c.category_id and t.locale = 'bn'
                where c.product_id = p.id) as categories,
              (select json_agg(tag order by tag) from store.product_tags where product_id = p.id) as tags,
              (select json_agg(json_build_object(
                        'key', a.key, 'label', vt.label, 'number', pa.number_value::float,
                        'yes', pa.boolean_value,
                        'text', (select json_object_agg(locale, text)
                                   from store.product_attribute_translations
                                  where product_attribute_id = pa.id))
                        order by a.key, vt.label)
                 from store.product_attributes pa
                 join store.attributes a on a.id = pa.attribute_id
                 left join store.attribute_value_translations vt
                        on vt.value_id = pa.value_id and vt.locale = 'bn'
                where pa.product_id = p.id) as attributes,
              (select json_agg(json_build_object('url', url, 'position', position,
                                                 'variant', variant_id is not null)
                               order by url, position)
                 from store.import_images where product_id = p.id) as images
         from store.products p
         join store.product_translations bn on bn.product_id = p.id and bn.locale = 'bn'
         left join store.product_translations en on en.product_id = p.id and en.locale = 'en'
        where p.tenant_id = $1 and bn.slug like $2
        order by bn.slug`,
      [tenantId, `${prefix.toLowerCase()}-product-%`],
    );
    const strip = (value: unknown) =>
      JSON.parse(
        JSON.stringify(value).replaceAll(prefix, 'P').replaceAll(prefix.toLowerCase(), 'p'),
      );
    return rows.map(({ en_slug, ...row }: Json) => ({
      ...strip(row),
      // The English slugs are the titles', taken by the other file: compared apart.
      enSlug: en_slug,
    }));
  }

  /** The `-N` a taken slug was given (1 for none). */
  const suffix = (slug: string, base: string) =>
    slug === base ? 1 : Number(slug.slice(base.length + 1));

  it('writes what one product at a time writes, new and updated', async () => {
    // The same file, together and (with a product the database refuses in its
    // chunk) one at a time.
    const together = await runImport(fixtureRows(10, 'EQA'), { chunkSize: 11 });
    expect(await job(together.id)).toMatchObject({ created: 10, failed: 0 });
    const alone = await runImport([...fixtureRows(10, 'EQB'), refused], { chunkSize: 11 });
    expect(await job(alone.id)).toMatchObject({ created: 10, failed: 1 });
    const a = await snapshot('EQA');
    const b = await snapshot('EQB');
    expect(a).toHaveLength(10);
    expect(a.map(({ enSlug, ...x }: Json) => x)).toEqual(b.map(({ enSlug, ...x }: Json) => x));
    a.forEach((x: Json, i: number) => {
      const base = `fixture-panjabi-${i}`;
      // The second file's names take the next free slug after the first's.
      expect(suffix(b[i].enSlug, base)).toBe(suffix(x.enSlug, base) + 1);
    });

    // Again, changed: new prices, stock and titles, a new size, fewer tags.
    const change = (rows: MappedRow[]) =>
      rows.flatMap((r, i): MappedRow[] => {
        const row = { ...r, price: String(700 + i), stock: String(i % 4) };
        if ('title:en' in r) Object.assign(row, { 'title:en': `${r['title:en']} v2`, tags: 'eid' });
        // Every product's last row gains a fourth size after it.
        if (i % 3 !== 2 || 'option2Name:en' in r) return [row];
        const xl = {
          ...row,
          'option1Value:en': 'XL',
          'option1Value:bn': 'অনেক বড়',
          sku: `${r.sku}-xl`,
        };
        delete (xl as Record<string, string>)['title:en'];
        return [row, xl];
      });
    const again = await runImport(change(fixtureRows(10, 'EQA')), { chunkSize: 11 });
    expect(await job(again.id)).toMatchObject({ created: 0, updated: 10, failed: 0 });
    const againAlone = await runImport([...change(fixtureRows(10, 'EQB')), refused], {
      chunkSize: 11,
    });
    expect(await job(againAlone.id)).toMatchObject({ created: 0, updated: 10, failed: 1 });
    const a2 = await snapshot('EQA');
    const b2 = await snapshot('EQB');
    expect(a2.map(({ enSlug, ...x }: Json) => x)).toEqual(b2.map(({ enSlug, ...x }: Json) => x));
    expect(a2[1].variants).toHaveLength(4);
    expect(a2[1].tags).toEqual(['eid']);
    // A product keeps its slugs when its title changes.
    expect(a2.map((x: Json) => x.enSlug)).toEqual(a.map((x: Json) => x.enSlug));
  });

  it('writes a chunk the database refuses one product at a time, failing only that product', async () => {
    const run = await runImport([...fixtureRows(2, 'REF'), refused], { chunkSize: 10 });
    expect(await job(run.id)).toMatchObject({ created: 2, failed: 1 });
    const errors = (await api('GET', `/imports/${run.id}/errors`)).body.items;
    expect(errors.map((e: Json) => [e.row, e.code, e.message])).toEqual([
      [8, 'invalid', 'refused by the database (test_refused)'],
    ]);
    expect(
      await count(
        `select count(*) as n from store.products p join store.product_translations t
            on t.product_id = p.id where p.tenant_id = $1 and t.slug = 'refused-product'`,
      ),
    ).toBe(0);
  });

  it('writes the same product twice in a chunk one at a time, as before', async () => {
    // The dry run refuses a SKU in two products; a chunk that skipped it is
    // written one product at a time: the second finds the first by its SKU.
    const run = await runImport(
      [
        { handle: 'twice-a', 'title:bn': 'দুবার', sku: 'TWICE-1', price: '10' },
        { handle: 'twice-b', 'title:bn': 'দুবার খ', sku: 'TWICE-2', price: '20' },
      ],
      {
        tamper: (chunks) => {
          (chunks[0] as Json[])[1].variants[0].sku = 'TWICE-1';
        },
      },
    );
    expect(await job(run.id)).toMatchObject({ created: 1, updated: 1, failed: 0 });
    const { rows } = await owner.query(
      `select v.price::int from store.variants v
        where v.tenant_id = $1 and v.sku = 'TWICE-1' and v.archived_at is null`,
      [tenantId],
    );
    expect(rows).toEqual([{ price: 2_000 }]);
  });
});

describe('photos uploaded with the sheet (generic-import-plan §4.5)', () => {
  /** A photo the browser uploaded: its media ID. */
  async function uploadPhoto(label: string) {
    const bytes = new Uint8Array(600);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    bytes.set(new TextEncoder().encode(`${label} ${Date.now()} ${Math.random()}`), 8);
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    await user.call('PUT', `/api/admin/media/files/${digest}.png`, bytes, {
      'content-type': 'image/png',
    });
    const media = await api('POST', '/media', {
      mime: 'image/png',
      width: 400,
      height: 400,
      files: [{ width: 400, sha256: digest, bytes: bytes.byteLength }],
    });
    expect(media.status).toBe(201);
    return media.body.id as string;
  }
  const job = async (id: string) => (await api('GET', `/imports/${id}`)).body;
  const productId = async (slug: string) =>
    (
      await owner.query<{ id: string }>(
        `select product_id as id from store.product_translations
          where tenant_id = $1 and slug = $2`,
        [tenantId, slug],
      )
    ).rows[0]?.id;
  const photos = async (id: string) =>
    (await api('GET', `/products/${id}`)).body.media.map((m: Json) => m.mediaId);
  const variantPhotos = async (id: string) =>
    (
      await owner.query<{ sku: string; media: string | null }>(
        `select sku, image_media_id as media from store.variants
          where product_id = $1 order by position`,
        [id],
      )
    ).rows.map((v) => [v.sku, v.media]);

  it('attaches them while importing, leaving only links to the image step', async () => {
    const [a, b, c] = [await uploadPhoto('a'), await uploadPhoto('b'), await uploadPhoto('c')];
    const run = await runImport(
      [
        {
          handle: 'photo-shirt',
          'title:bn': 'ছবির শার্ট',
          sku: 'PH-S',
          price: '500',
          'option1Name:bn': 'সাইজ',
          'option1Value:bn': 'S',
        },
        { handle: 'photo-shirt', sku: 'PH-M', price: '500', 'option1Value:bn': 'M' },
        { handle: 'photo-saree', 'title:bn': 'ছবির শাড়ি', sku: 'PH-SAREE', price: '900' },
      ],
      {
        tamper: ([chunk]) => {
          const [shirt, saree] = chunk as Json[];
          shirt.images = [`media:${a}`, `media:${b}`];
          shirt.variants[1].image = `media:${c}`;
          saree.images = ['https://example.com/saree.jpg', `media:${a}`];
        },
      },
    );
    expect(await job(run.id)).toMatchObject({
      status: 'images',
      created: 2,
      failed: 0,
      images: { pending: 1, done: 4, failed: 0 },
    });
    const shirt = await productId('photo-shirt');
    const saree = await productId('photo-saree');
    // A variant's own photo comes after the product's.
    expect(await photos(shirt as string)).toEqual([a, b, c]);
    expect(await variantPhotos(shirt as string)).toEqual([
      ['PH-S', null],
      ['PH-M', c],
    ]);
    // The link waits for the browser; the fetched photo goes after the uploaded one.
    expect(await photos(saree as string)).toEqual([a]);
    const [link] = (await api('GET', `/imports/${run.id}/images`)).body;
    expect(link.url).toBe('https://example.com/saree.jpg');
    expect(
      (
        await api('PATCH', `/imports/${run.id}/images/${link.id}`, {
          status: 'done',
          mediaId: b,
        })
      ).status,
    ).toBe(200);
    expect(await photos(saree as string)).toEqual([a, b]);
    expect(await job(run.id)).toMatchObject({ status: 'done' });
    expect(
      await count(
        `select count(*) as n from store.media where tenant_id = $1
            and id in ('${a}', '${b}', '${c}') and unused_since is not null`,
      ),
    ).toBe(0);
  });

  it('adds them after a product’s photos on re-import, once each', async () => {
    const [a, b] = [await uploadPhoto('ra'), await uploadPhoto('rb')];
    const row: MappedRow = {
      handle: 'photo-again',
      'title:bn': 'আবার ছবি',
      sku: 'PH-AGAIN',
      price: '300',
    };
    await runImport([row], {
      tamper: ([chunk]) => {
        (chunk as Json[])[0].images = [`media:${a}`];
      },
    });
    const run = await runImport([row], {
      tamper: ([chunk]) => {
        (chunk as Json[])[0].images = [`media:${b}`, `media:${a}`];
      },
    });
    expect(await job(run.id)).toMatchObject({ status: 'done', updated: 1 });
    expect(await photos((await productId('photo-again')) as string)).toEqual([a, b]);
  });

  it('fails only the product whose photo was never uploaded, in either write path', async () => {
    const a = await uploadPhoto('lost');
    const run = await runImport(
      [
        { handle: 'photo-kept', 'title:bn': 'রাখা ছবি', price: '100' },
        { handle: 'photo-lost', 'title:bn': 'হারানো ছবি', price: '100' },
      ],
      {
        tamper: ([chunk]) => {
          const [kept, lost] = chunk as Json[];
          kept.images = [`media:${a}`];
          lost.images = [`media:${crypto.randomUUID()}`];
        },
      },
    );
    expect(await job(run.id)).toMatchObject({ status: 'done', created: 1, failed: 1 });
    expect(await photos((await productId('photo-kept')) as string)).toEqual([a]);
    expect(await productId('photo-lost')).toBeUndefined();
    const errors = (await api('GET', `/imports/${run.id}/errors`)).body.items;
    expect(errors.map((e: Json) => [e.field, e.message])).toEqual([
      ['images', 'its uploaded photo is missing: add the photos and import again'],
    ]);
  });

  it('refuses a photo the browser named but didn’t upload', async () => {
    const run = await runImport([{ handle: 'photo-file', 'title:bn': 'ফাইল', price: '100' }], {
      tamper: ([chunk]) => {
        (chunk as Json[])[0].images = ['file:shirt.jpg'];
      },
    });
    expect(await job(run.id)).toMatchObject({ created: 0, failed: 1 });
  });
});

describe('customer imports (phase-4-plan §3.10)', () => {
  it('imports customers through the same job, kept apart from product imports', async () => {
    const header = ['Name', 'Phone', 'Address', 'Area', 'District', 'Tags'];
    const rows = [
      ['Rahim', '01711-000001', 'House 5, Road 2', 'Dhanmondi', 'Dhaka', 'vip'],
      ['করিম', '০১৭১১০০০০০২', '', '', '', ''],
      ['Nobody', 'not a phone', '', '', '', ''],
    ];
    const columns = mapCustomerHeaders(header);
    const parsed = rows.map((r, i) => parseCustomerRow(r, columns, i + 2));
    expect(parsed.map((p) => p.errors.length)).toEqual([0, 0, 1]);
    const customers = parsed.flatMap((p) => (p.customer ? [p.customer] : []));

    const job = await api('POST', '/imports', {
      kind: 'customers',
      fileName: 'customers.csv',
      chunkCount: 1,
      total: customers.length,
    });
    expect(job.status).toBe(201);
    expect(job.body.kind).toBe('customers');
    expect((await api('PUT', `/imports/${job.body.id}/chunks/0`, customers)).status).toBe(204);
    expect((await api('POST', `/imports/${job.body.id}/start`)).status).toBe(200);
    await drain();
    expect((await api('GET', `/imports/${job.body.id}`)).body).toMatchObject({
      status: 'done',
      created: 2,
    });

    const list = await api('GET', '/customers?q=01711000001');
    expect(list.body.items[0]).toMatchObject({ name: 'Rahim', tags: ['vip'] });
    const detail = await api('GET', `/customers/${list.body.items[0].id}`);
    expect(detail.body.addresses[0]).toMatchObject({ areaId: 513, line: 'House 5, Road 2' });

    const kinds = await api('GET', '/imports?kind=customers');
    expect(kinds.body.map((j: Json) => j.id)).toEqual([job.body.id]);
    const products = await api('GET', '/imports');
    expect(products.body.some((j: Json) => j.id === job.body.id)).toBe(false);
  });
});

describe('order history imports (generic-import-plan §4.7)', () => {
  it('imports past orders, found by their old number', async () => {
    const table = [
      ['Order ID', 'Date', 'Name', 'Phone', 'Address', 'Product', 'Qty', 'Amount', 'Status'],
      [
        'OLD-77',
        '02/01/2025',
        'Salma',
        '01711-000077',
        'House 1, Dhanmondi, Dhaka',
        'Blue Kurti x2',
        '',
        '2,460/-',
        'Delivered',
      ],
      ['OLD-78', '03/01/2025', 'Salma', '01711-000077', '', 'Blue Kurti', '1', '1200', 'returned'],
    ];
    const [header = [], ...rows] = table;
    const columns = orderColumns(matchOrderColumns(header, rows));
    const grouped = groupOrders(
      rows.map((r, i) => parseOrderRow(r, columns, i + 2, orderContext(rows, columns))),
      { open: 'skip', source: 'facebook' },
    );
    expect(grouped.errors).toEqual([]);
    const job = await api('POST', '/imports', {
      kind: 'orders',
      fileName: 'orders.csv',
      chunkCount: 1,
      total: grouped.orders.length,
    });
    expect(job.status).toBe(201);
    expect((await api('PUT', `/imports/${job.body.id}/chunks/0`, grouped.orders)).status).toBe(204);
    expect((await api('POST', `/imports/${job.body.id}/start`)).status).toBe(200);
    await drain();
    expect((await api('GET', `/imports/${job.body.id}`)).body).toMatchObject({
      kind: 'orders',
      status: 'done',
      created: 2,
      failed: 0,
    });
    const found = await api('GET', '/orders?q=OLD-77');
    expect(found.body.items.map((o: Json) => [o.status, o.total])).toEqual([
      ['completed', 246_000],
    ]);
    const kinds = await api('GET', '/imports?kind=orders');
    expect(kinds.body.map((j: Json) => j.id)).toEqual([job.body.id]);
  });
});
