// Customer import (phase-4-plan §3.10, generic-import-plan §4.6): a CSV or
// Excel file, or pasted cells, with headers in English, Bangla or Banglish
// (WooCommerce's customer export works as it is). Each column is matched
// to a field the seller can change, the file is checked in the browser,
// problems are fixed in place, and rows with the same phone become one
// customer with each address. A Facebook seller's order sheet is read for
// its customers. Then the same import job as products, 500 a chunk.

import { geoIndex } from '@managemind/shared/geo';
import {
  CUSTOMER_FIELDS,
  CUSTOMER_IMPORT_LIMITS,
  type CustomerChoice,
  type CustomerField,
  customerColumns,
  groupCustomers,
  type ImportCustomer,
  isOrderSheet,
  mapCustomerHeaders,
  matchCustomerColumns,
  orderSheetColumns,
  parseCustomerRow,
} from '@managemind/shared/orders/customer-import';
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
import { saveErrorMessage } from '../lib/errors';
import { recallMapping, rememberMapping } from '../lib/import-mapping';
import { lastStore } from '../lib/store';
import { downloadErrors, ErrorTable, JobProgress, type Parsed, type RowError } from './import';

const FIELDS = new Set<string>(CUSTOMER_FIELDS.map((f) => f.field));
const isCustomerField = (value: unknown): value is CustomerField =>
  typeof value === 'string' && FIELDS.has(value);
const PREVIEW = 6;

/** A customer field in the user's words. */
export function customerFieldLabel(
  field: string,
  t: (key: never, params?: Record<string, string | number>) => string,
): string {
  if (!isCustomerField(field) && field !== 'addresses') return field || '—';
  return (t as (key: string) => string)(`customerImport.field.${field}`);
}

export function CustomerImportPage() {
  const { t } = useLocale();
  const search = useSearch({ strict: false }) as { job?: string };
  const navigate = useNavigate();
  const canWrite = usePermission('customers.write');
  const [parsed, setParsed] = useState<Parsed | null>(null);
  if (!canWrite) return <Notice>{t('customerImport.notAllowed')}</Notice>;
  return (
    <ImportFrame
      title={t('customerImport.title')}
      intro={t('customerImport.intro')}
      parent={{ to: '/customers', label: t('nav.customers') }}
      sample={{
        name: 'customers-sample.csv',
        header: ['name', 'phone', 'email', 'address', 'area', 'district', 'tags', 'note'],
        rows: [
          [
            'Rafiq Ahmed',
            '01712345678',
            'rafiq@example.com',
            'House 12, Road 5',
            'Dhanmondi',
            'Dhaka',
            'vip',
            '',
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
          kind="customers"
          jobId={search.job}
          onNew={() => {
            setParsed(null);
            navigate({ to: '/customers/import', search: {} });
          }}
        />
      ) : parsed ? (
        <Review
          key={parsed.sheet}
          parsed={parsed}
          onSheet={setParsed}
          onCancel={() => setParsed(null)}
          onStarted={(job) => navigate({ to: '/customers/import', search: { job } })}
        />
      ) : (
        <DropZone hint={t('customerImport.columns')} onParsed={setParsed} score={customerScore} />
      )}
    </ImportFrame>
  );
}

/** How many of a row's cells are customer or order headers: finds the header row. */
const customerScore = (cells: readonly unknown[]) => {
  const headers = cells.map((c) => String(c ?? ''));
  return (
    Object.keys(mapCustomerHeaders(headers)).length +
    orderSheetColumns(headers).filter(Boolean).length
  );
};

interface Checked {
  customers: ImportCustomer[];
  errors: RowError[];
  warnings: RowError[];
  combined: number;
}

/** The rows as customers: each row checked, then rows with the same phone combined. */
function check(
  rows: readonly (readonly string[])[],
  firstRow: number,
  choices: readonly CustomerChoice[],
): Checked {
  const columns = customerColumns(choices);
  const found: ImportCustomer[] = [];
  const errors: RowError[] = [];
  const warnings: RowError[] = [];
  rows.slice(0, CUSTOMER_IMPORT_LIMITS.rows).forEach((cells, i) => {
    // The row as the spreadsheet numbers it, below the header row.
    const row = firstRow + i;
    if (isBlankRow(cells)) return;
    const r = parseCustomerRow(cells, columns, row);
    errors.push(...r.errors.map((e) => ({ row, ...e })));
    warnings.push(...r.warnings.map((e) => ({ row, ...e })));
    if (r.customer) found.push(r.customer);
  });
  const grouped = groupCustomers(found);
  warnings.push(...grouped.warnings);
  warnings.sort((a, b) => a.row - b.row);
  return { customers: grouped.customers, errors, warnings, combined: grouped.combined };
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
  const automatic = () => matchCustomerColumns(parsed.header, parsed.rows);
  // A file shaped like one this store imported before is matched the same way.
  const [remembered] = useState(() =>
    storeId ? recallMapping(storeId, 'customers', parsed.header, isCustomerField) : null,
  );
  const [choices, setChoices] = useState<CustomerChoice[]>(() => remembered ?? automatic());
  const [fromMemory, setFromMemory] = useState(remembered !== null);
  // The file's rows as the wizard has them: problems are fixed here, not in the file.
  const [rows, setRows] = useState<string[][]>(() => parsed.rows.map((r) => [...r]));
  const [edited, setEdited] = useState(false);
  const [result, setResult] = useState<Checked | null>(null);
  const [progress, setProgress] = useState<string | null>(null);

  const orderSheet = isOrderSheet(parsed.header);
  const orderColumns = orderSheetColumns(parsed.header);
  const headerOf = (i: number) => parsed.header[i] || t('import.unnamed', { n: i + 1 });
  // A problem's column, as the file names it.
  const label = (field: string) => {
    const i = choices.indexOf(field as CustomerField);
    return i >= 0 ? headerOf(i) : customerFieldLabel(field, t);
  };
  const missing =
    !choices.includes('phone') || !(choices.includes('name') || choices.includes('firstName'));
  const tooMany = parsed.rows.length > CUSTOMER_IMPORT_LIMITS.rows;

  const changed = () => setResult(null);
  const choose = (i: number, value: string) => {
    const field = isCustomerField(value) ? value : null;
    // A field is one column: choosing it again moves it here.
    setChoices(choices.map((c, j) => (j === i ? field : c === field ? null : c)));
    changed();
  };
  const runCheck = () => {
    setResult(check(rows, parsed.firstRow, choices));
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
    const field = p.column === 'name' && !choices.includes('name') ? 'firstName' : p.column;
    const col = choices.indexOf(field as CustomerField);
    return col >= 0 ? { row, col } : null;
  };

  const start = useMutation({
    mutationFn: async () => {
      if (!result) throw new Error('not checked');
      if (storeId) rememberMapping(storeId, 'customers', parsed.header, choices);
      const size = CUSTOMER_IMPORT_LIMITS.chunk;
      const chunks: ImportCustomer[][] = [];
      for (let i = 0; i < result.customers.length; i += size)
        chunks.push(result.customers.slice(i, i + size));
      setProgress(t('import.staging', { done: 0, total: chunks.length }));
      const job = unwrap(
        await api.POST('/v1/admin/imports', {
          headers: { 'idempotency-key': crypto.randomUUID() },
          body: {
            kind: 'customers',
            fileName: parsed.fileName,
            chunkCount: chunks.length,
            total: result.customers.length,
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
        <SheetChoice parsed={parsed} onChange={onSheet} score={customerScore} />
        {orderSheet && <Notice>{t('customerImport.orderSheet')}</Notice>}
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
            const forOrders = !choices[i] && orderColumns[i] !== null;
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
                  {forOrders && (
                    <span className="block text-xs text-muted-foreground">
                      {t('customerImport.orderColumn')}
                    </span>
                  )}
                </span>
                <Select
                  ariaLabel={t('import.mapTo', { column: header || String(i + 1) })}
                  className="w-auto"
                  value={choices[i] ?? ''}
                  onChange={(next) => choose(i, next)}
                  options={[
                    { value: '', label: t('import.ignore') },
                    ...CUSTOMER_FIELDS.map(({ field, group }) => ({
                      value: field,
                      label: customerFieldLabel(field, t),
                      group: say(`import.group.${group}`),
                    })),
                  ]}
                />
              </li>
            );
          })}
        </ul>
        {missing && <Notice tone="error">{t('customerImport.missing')}</Notice>}
        {tooMany && (
          <Notice tone="error">
            {t('customerImport.tooMany', { count: CUSTOMER_IMPORT_LIMITS.rows })}
          </Notice>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={onCancel}>
            {t('action.cancel')}
          </Button>
          <Button disabled={missing} onClick={runCheck}>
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
            {t('customerImport.summary', {
              valid: result.customers.length,
              errors: result.errors.length,
              warnings: result.warnings.length,
            })}
          </p>
          {result.combined > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('customerImport.combined', { count: result.combined })}
            </p>
          )}
          <CustomerPreview customers={result.customers} />
          {result.errors.length > 0 && (
            <FixProblems
              problems={result.errors}
              locate={locate}
              rows={rows}
              label={label}
              edited={edited}
              onEdit={edit}
              onCheck={runCheck}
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
                disabled={!result.customers.length || start.isPending || edited || tooMany}
                onClick={() => start.mutate()}
              >
                {t('customerImport.start', { count: result.customers.length })}
              </Button>
            </div>
            {edited && <p className="text-sm text-muted-foreground">{t('import.checkFirst')}</p>}
          </div>
        </section>
      )}
    </div>
  );
}

/** The first customers as they'll be kept: name, phone and each address with its area. */
function CustomerPreview({ customers }: { customers: readonly ImportCustomer[] }) {
  const { t, locale } = useLocale();
  if (!customers.length) return null;
  const geo = geoIndex();
  const place = (a: ImportCustomer['addresses'][number]) =>
    [geo.area(a.areaId), geo.district(a.districtId)]
      .map((p) => (p ? p[locale] : null))
      .filter(Boolean)
      .join(', ');
  return (
    <section aria-labelledby="customer-preview" className="flex flex-col gap-2">
      <h3 id="customer-preview" className="text-sm font-medium">
        {t('customerImport.preview')}
      </h3>
      <ul className="grid gap-2 sm:grid-cols-2">
        {customers.slice(0, PREVIEW).map((c) => (
          <li
            key={c.phone}
            className="flex flex-col gap-1 rounded-lg border border-border p-3 text-sm"
          >
            <span className="font-medium">{c.name}</span>
            <span className="text-muted-foreground">{c.phone}</span>
            {c.addresses.map((a, i) => (
              <span key={`${a.areaId}-${a.line}`}>
                {a.line}
                <span className="text-muted-foreground"> · {place(a)}</span>
                {i === 0 && c.addresses.length > 1 && (
                  <span className="text-muted-foreground"> · {t('customer.default')}</span>
                )}
              </span>
            ))}
            {!c.addresses.length && (
              <span className="text-muted-foreground">{t('customerImport.noAddress')}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
