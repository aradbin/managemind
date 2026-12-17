// Order history import (generic-import-plan §4.7): a store's past orders from
// a CSV or Excel file, or pasted cells. A custom store's export (one row per
// line), a sheet with one row per order and its products in one cell, and a
// Facebook seller's order sheet all work. Each column is matched to a field
// the seller can change, the file is checked in the browser, problems are
// fixed in place, and the orders go through the same import job as products,
// 100 a chunk, oldest first so their new numbers follow their dates. Orders
// come in as history: nothing is sent to customers or couriers, and stock
// doesn't move.

import {
  groupOrders,
  type ImportOrder,
  isOrderField,
  matchOrderColumns,
  ORDER_FIELDS,
  ORDER_IMPORT_LIMITS,
  type OrderChoice,
  type OrderField,
  orderColumns,
  orderContext,
  orderTotal,
  parseOrderRow,
} from '@managemind/shared/orders/order-import';
import { isBlankRow } from '@managemind/shared/spreadsheet';
import { useMutation } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { DropZone, ImportFrame, SheetChoice } from '../components/import-frame';
import { FixProblems } from '../components/import-preview';
import { Notice } from '../components/notice';
import { usePermission } from '../components/permission-gate';
import { Button } from '../components/ui/button';
import { Select } from '../components/ui/select';
import { useLocale } from '../i18n';
import '../i18n/orders';
import { api, unwrap } from '../lib/api';
import { formatPrice } from '../lib/catalog';
import { saveErrorMessage } from '../lib/errors';
import { recallMapping, rememberMapping } from '../lib/import-mapping';
import { lastStore } from '../lib/store';
import { downloadErrors, ErrorTable, JobProgress, type Parsed, type RowError } from './import';

const PREVIEW = 6;
const SOURCES = [
  'facebook',
  'website',
  'messenger',
  'whatsapp',
  'instagram',
  'phone',
  'walk_in',
  'other',
] as const;
type Source = (typeof SOURCES)[number];

/** An order field in the user's words. */
export function orderFieldLabel(
  field: string,
  t: (key: never, params?: Record<string, string | number>) => string,
): string {
  if (!isOrderField(field)) return field || '—';
  return (t as (key: string) => string)(`orderImport.field.${field}`);
}

export function OrderImportPage() {
  const { t } = useLocale();
  const search = useSearch({ strict: false }) as { job?: string };
  const navigate = useNavigate();
  const canOrders = usePermission('orders.write');
  const canCustomers = usePermission('customers.write');
  const [parsed, setParsed] = useState<Parsed | null>(null);
  if (!canOrders || !canCustomers) return <Notice>{t('orderImport.notAllowed')}</Notice>;
  return (
    <ImportFrame
      title={t('orderImport.title')}
      intro={t('orderImport.intro')}
      parent={{ to: '/orders', label: t('nav.orders') }}
      sample={{
        name: 'orders-sample.csv',
        header: [
          'order id',
          'date',
          'name',
          'phone',
          'address',
          'product',
          'qty',
          'price',
          'delivery charge',
          'total',
          'status',
        ],
        rows: [
          [
            '1001',
            '14/03/2025',
            'Rafiq Ahmed',
            '01712345678',
            'House 12, Road 5, Dhanmondi, Dhaka',
            'Cotton Panjabi (L)',
            '2',
            '1500',
            '60',
            '3060',
            'Delivered',
          ],
          [
            '1002',
            '15/03/2025',
            'Salma Begum',
            '01812345678',
            'Mirpur 10, Dhaka',
            'Silk Saree x1, Orna x2',
            '',
            '',
            '120',
            '4120',
            'Returned',
          ],
        ],
      }}
      steps={[
        t('import.step.choose'),
        t('import.step.match'),
        t('import.step.check'),
        t('import.step.import'),
      ]}
      step={search.job ? 3 : parsed ? 1 : 0}
    >
      {search.job ? (
        <JobProgress
          kind="orders"
          jobId={search.job}
          onNew={() => {
            setParsed(null);
            navigate({ to: '/orders/import', search: {} });
          }}
        />
      ) : parsed ? (
        <Review
          key={parsed.sheet}
          parsed={parsed}
          onSheet={setParsed}
          onCancel={() => setParsed(null)}
          onStarted={(job) => navigate({ to: '/orders/import', search: { job } })}
        />
      ) : (
        <DropZone hint={t('orderImport.columns')} onParsed={setParsed} score={orderScore} />
      )}
    </ImportFrame>
  );
}

/** How many of a row's cells are order headers: finds the header row. */
const orderScore = (cells: readonly unknown[]) =>
  matchOrderColumns(cells.map((c) => String(c ?? ''))).filter(Boolean).length;

interface Checked {
  orders: ImportOrder[];
  errors: RowError[];
  warnings: RowError[];
  skippedOpen: number;
  failed: number;
}

/** The rows as orders: each row read, then grouped into orders, oldest first. */
function check(
  rows: readonly (readonly string[])[],
  firstRow: number,
  choices: readonly OrderChoice[],
  options: { open: 'completed' | 'skip'; source: Source },
): Checked {
  const columns = orderColumns(choices);
  const kept = rows.slice(0, ORDER_IMPORT_LIMITS.rows);
  const context = orderContext(kept, columns);
  const read = kept.flatMap((cells, i) =>
    // The row as the spreadsheet numbers it, below the header row.
    isBlankRow(cells) ? [] : [parseOrderRow(cells, columns, firstRow + i, context)],
  );
  const grouped = groupOrders(read, options);
  const byRow = (a: RowError, b: RowError) => a.row - b.row;
  return {
    orders: grouped.orders,
    errors: grouped.errors.map((e) => ({ ...e })).sort(byRow),
    warnings: grouped.warnings.map((e) => ({ ...e })).sort(byRow),
    skippedOpen: grouped.skippedOpen,
    failed: grouped.failed,
  };
}

function Review({
  parsed,
  onSheet,
  onCancel,
  onStarted,
}: {
  parsed: Parsed;
  onSheet: (p: Parsed) => void;
  onCancel: () => void;
  onStarted: (jobId: string) => void;
}) {
  const { t } = useLocale();
  const say = t as (key: string, params?: Record<string, string | number>) => string;
  const storeId = lastStore();
  const automatic = () => matchOrderColumns(parsed.header, parsed.rows);
  // A file shaped like one this store imported before is matched the same way.
  const [remembered] = useState(() =>
    storeId ? recallMapping(storeId, 'orders', parsed.header, isOrderField) : null,
  );
  const [choices, setChoices] = useState<OrderChoice[]>(() => remembered ?? automatic());
  const [fromMemory, setFromMemory] = useState(remembered !== null);
  const [open, setOpen] = useState<'completed' | 'skip'>('skip');
  const [source, setSource] = useState<Source>('facebook');
  // The file's rows as the wizard has them: problems are fixed here, not in the file.
  const [rows, setRows] = useState<string[][]>(() => parsed.rows.map((r) => [...r]));
  const [edited, setEdited] = useState(false);
  const [result, setResult] = useState<Checked | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const headerOf = (i: number) => parsed.header[i] || t('import.unnamed', { n: i + 1 });
  // A problem's column, as the file names it.
  const label = (field: string) => {
    const i = choices.indexOf(field as OrderField);
    return i >= 0 ? headerOf(i) : orderFieldLabel(field, t);
  };
  const has = (f: OrderField) => choices.includes(f);
  const missing = !has('date') || !has('phone') || !(has('product') || has('sku'));
  const tooMany = parsed.rows.length > ORDER_IMPORT_LIMITS.rows;

  const changed = () => setResult(null);
  const choose = (i: number, value: string) => {
    const field = isOrderField(value) ? value : null;
    // A field is one column, but Size and Color can both be the variant.
    setChoices(
      choices.map((c, j) => (j === i ? field : c === field && field !== 'variant' ? null : c)),
    );
    changed();
  };
  const runCheck = (next = { open, source }) => {
    setResult(check(rows, parsed.firstRow, choices, next));
    setEdited(false);
  };
  const edit = (row: number, col: number, value: string) => {
    setRows(
      rows.map((r, i) => {
        if (i !== row) return r;
        const next = [...r];
        while (next.length <= col) next.push('');
        next[col] = value;
        return next;
      }),
    );
    setEdited(true);
  };
  const locate = (p: { row: number; column: string }) => {
    const row = p.row - parsed.firstRow;
    if (row < 0 || row >= rows.length) return null;
    // An amount problem with no total column is the price's.
    const field =
      p.column === 'total' && !has('total')
        ? has('unitPrice')
          ? 'unitPrice'
          : 'lineAmount'
        : p.column === 'name' && !has('name')
          ? 'firstName'
          : p.column;
    const col = choices.indexOf(field as OrderField);
    return col >= 0 ? { row, col } : null;
  };

  const start = useMutation({
    mutationFn: async () => {
      if (!result) throw new Error('not checked');
      if (storeId) rememberMapping(storeId, 'orders', parsed.header, choices);
      const size = ORDER_IMPORT_LIMITS.chunk;
      const chunks: ImportOrder[][] = [];
      for (let i = 0; i < result.orders.length; i += size)
        chunks.push(result.orders.slice(i, i + size));
      setProgress(t('import.staging', { done: 0, total: chunks.length }));
      const job = unwrap(
        await api.POST('/v1/admin/imports', {
          headers: { 'idempotency-key': crypto.randomUUID() },
          body: {
            kind: 'orders',
            fileName: parsed.fileName,
            chunkCount: chunks.length,
            total: result.orders.length,
          },
        }),
      );
      for (const [n, chunk] of chunks.entries()) {
        unwrap(
          await api.PUT('/v1/admin/imports/{id}/chunks/{n}', {
            params: { path: { id: job.id, n } },
            body: chunk,
          }),
        );
        setProgress(t('import.staging', { done: n + 1, total: chunks.length }));
      }
      unwrap(await api.POST('/v1/admin/imports/{id}/start', { params: { path: { id: job.id } } }));
      return job.id;
    },
    onSuccess: onStarted,
    onSettled: () => setProgress(null),
  });

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="mapping-heading"
        className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 md:p-5"
      >
        <h2 id="mapping-heading" className="font-semibold">
          {t('import.mapping', { file: parsed.fileName, rows: parsed.rows.length })}
        </h2>
        <SheetChoice parsed={parsed} onChange={onSheet} score={orderScore} />
        {fromMemory ? (
          <Notice>
            <span className="flex flex-wrap items-center gap-2">
              {t('import.remembered')}
              <Button
                variant="secondary"
                onClick={() => {
                  setChoices(automatic());
                  setFromMemory(false);
                  changed();
                }}
              >
                {t('import.matchAgain')}
              </Button>
            </span>
          </Notice>
        ) : (
          <p className="text-sm text-muted-foreground">{t('import.mappingIntro')}</p>
        )}
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {parsed.header.map((header, i) => {
            const samples = rows
              .map((r) => String(r[i] ?? '').trim())
              .filter(Boolean)
              .slice(0, 3);
            return (
              <li
                key={`${header}-${i}`}
                className="grid gap-2 p-3 md:grid-cols-[1fr_1fr] md:items-center"
              >
                <span className="min-w-0 text-sm">
                  <span className="font-medium">{headerOf(i)}</span>
                  <span className="block truncate text-muted-foreground">
                    {samples.join(' · ')}
                  </span>
                </span>
                <Select
                  ariaLabel={t('import.mapTo', { column: header || String(i + 1) })}
                  className="w-auto"
                  value={choices[i] ?? ''}
                  onChange={(next) => choose(i, next)}
                  options={[
                    { value: '', label: t('import.ignore') },
                    ...ORDER_FIELDS.map(({ field, group }) => ({
                      value: field,
                      label: orderFieldLabel(field, t),
                      group: say(`orderImport.group.${group}`),
                    })),
                  ]}
                />
              </li>
            );
          })}
        </ul>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{t('orderImport.open')}</span>
            <Select
              ariaLabel={t('orderImport.open')}
              value={open}
              onChange={(next) => {
                const value = next === 'completed' ? 'completed' : 'skip';
                setOpen(value);
                if (result) runCheck({ open: value, source });
              }}
              options={[
                { value: 'skip', label: t('orderImport.openSkip') },
                { value: 'completed', label: t('orderImport.openCompleted') },
              ]}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">{t('orderImport.source')}</span>
            <Select
              ariaLabel={t('orderImport.source')}
              value={source}
              onChange={(next) => {
                const value = (SOURCES as readonly string[]).includes(next)
                  ? (next as Source)
                  : 'facebook';
                setSource(value);
                if (result) runCheck({ open, source: value });
              }}
              options={SOURCES.map((s) => ({ value: s, label: say(`source.${s}`) }))}
            />
          </label>
        </div>
        <p className="text-sm text-muted-foreground">{t('orderImport.history')}</p>
        {missing && <Notice tone="error">{t('orderImport.missing')}</Notice>}
        {tooMany && (
          <Notice tone="error">
            {t('orderImport.tooMany', { count: ORDER_IMPORT_LIMITS.rows })}
          </Notice>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={onCancel}>
            {t('action.cancel')}
          </Button>
          <Button disabled={missing} onClick={() => runCheck()}>
            {t('import.check')}
          </Button>
        </div>
      </section>

      {result && (
        <section
          aria-labelledby="dry-heading"
          aria-live="polite"
          className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 md:p-5"
        >
          <h2 id="dry-heading" className="font-semibold">
            {t('import.dryRun')}
          </h2>
          <p role="status">
            {t('orderImport.summary', {
              valid: result.orders.length,
              errors: result.failed,
              warnings: result.warnings.length,
            })}
          </p>
          {result.skippedOpen > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('orderImport.skippedOpen', { count: result.skippedOpen })}
            </p>
          )}
          <OrderPreview orders={result.orders} />
          {result.errors.length > 0 && (
            <FixProblems
              problems={result.errors}
              locate={locate}
              rows={rows}
              label={label}
              edited={edited}
              onEdit={edit}
              onCheck={() => runCheck()}
            />
          )}
          {result.warnings.length > 0 && (
            <>
              <Notice>{t('import.warnings', { count: result.warnings.length })}</Notice>
              <ErrorTable
                errors={result.warnings.slice(0, 200)}
                label={label}
                caption={t('import.changes')}
              />
            </>
          )}
          {result.errors.length + result.warnings.length > 0 && (
            <div>
              <Button
                variant="secondary"
                onClick={() =>
                  downloadErrors(
                    parsed.fileName,
                    [...result.errors, ...result.warnings].sort((a, b) => a.row - b.row),
                    t,
                    label,
                  )
                }
              >
                {t('import.downloadErrors')}
              </Button>
            </div>
          )}
          {progress && <p role="status">{progress}</p>}
          {start.error && <Notice tone="error">{saveErrorMessage(start.error, t)}</Notice>}
          <div className="flex flex-col gap-1">
            <div>
              <Button
                disabled={!result.orders.length || start.isPending || edited || tooMany}
                onClick={() => start.mutate()}
              >
                {t('orderImport.start', { count: result.orders.length })}
              </Button>
            </div>
            {edited && <p className="text-sm text-muted-foreground">{t('import.checkFirst')}</p>}
          </div>
        </section>
      )}
    </div>
  );
}

/** The first orders as they'll be kept: date, customer, products, total and how it ended. */
function OrderPreview({ orders }: { orders: readonly ImportOrder[] }) {
  const { t, locale } = useLocale();
  const say = t as (key: string, params?: Record<string, string | number>) => string;
  if (!orders.length) return null;
  const date = new Intl.DateTimeFormat(locale === 'bn' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'Asia/Dhaka',
  });
  return (
    <section aria-labelledby="order-preview" className="flex flex-col gap-2">
      <h3 id="order-preview" className="text-sm font-medium">
        {t('orderImport.preview')}
      </h3>
      <ul className="grid gap-2 sm:grid-cols-2">
        {orders.slice(0, PREVIEW).map((o) => (
          <li
            key={`${o.row}-${o.number ?? ''}`}
            className="flex flex-col gap-1 rounded-lg border border-border p-3 text-sm"
          >
            <span className="flex flex-wrap justify-between gap-2">
              <span className="font-medium">
                {o.number ? `#${o.number} · ` : ''}
                {date.format(new Date(o.placedAt))}
              </span>
              <span className="text-muted-foreground">{say(`orderImport.status.${o.status}`)}</span>
            </span>
            <span>
              {o.customer.name} · <span className="text-muted-foreground">{o.customer.phone}</span>
            </span>
            {o.lines.map((l) => (
              <span
                key={`${l.row}-${l.title}-${l.variant ?? ''}`}
                className="text-muted-foreground"
              >
                {l.title}
                {l.variant ? ` (${l.variant})` : ''} × {l.quantity} ·{' '}
                {formatPrice(l.unitPrice * l.quantity, locale)}
              </span>
            ))}
            <span className="font-medium">
              {t('orderImport.total', { total: formatPrice(orderTotal(o), locale) })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
