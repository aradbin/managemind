// The import wizard (phase-2-plan §3.7, §7, PR 14): choose a file, map its
// columns, see the dry run's errors per row before anything is sent, start
// the job, follow its progress, then run the image step (images fetched by
// URL, resized and uploaded here, a few at a time). The job ID is in the URL,
// so a closed tab picks up where it stopped.
import {
  type ColumnRef,
  chunkProducts,
  columnId,
  type DryRunResult,
  dryRunImport,
  exportHeader,
  headerScore,
  IMPORT_FIELDS,
  IMPORT_HEADERS,
  type ImportField,
  type ImportMessageKey,
  type ImportProduct,
  importMessageKey,
  isLocalizedField,
  mapRows,
  matchHeaders,
} from '@managemind/shared/catalog/import';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { FileSpreadsheet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DropZone, ImportFrame, SheetChoice } from '../components/import-frame';
import { Notice } from '../components/notice';
import { usePermission } from '../components/permission-gate';
import { Button } from '../components/ui/button';
import { cardPadded, cardTitle } from '../components/ui/card';
import { RadioCard } from '../components/ui/choice';
import { useLocale } from '../i18n';
import { ApiError, api, unwrap } from '../lib/api';
import { attributesQuery, type ImportJob, storeSettingsQuery } from '../lib/catalog';
import { formatDateTime } from '../lib/dates';
import { errorMessage, saveErrorMessage } from '../lib/errors';
import { prepareImage, uploadImage } from '../lib/images';
import { cn } from '../lib/utils';
import { download, toCsv } from './export';

const CHUNK = 10;
/** Products per "new or updated" question: the API's MATCH_LIMIT. */
const MATCH_PART = 1000;
const IMAGE_CONCURRENCY = 3;

import { Select } from '../components/ui/select';
import { type Parsed, parseFile } from '../lib/sheet';

export { type Parsed, parseFile };

export function ImportPage() {
  const { t } = useLocale();
  const search = useSearch({ strict: false }) as { job?: string };
  const navigate = useNavigate();
  const canWrite = usePermission('catalog.write');
  const store = useQuery(storeSettingsQuery);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  if (!canWrite) return <Notice>{t('import.notAllowed')}</Notice>;
  const defaultLang = store.data?.defaultLocale ?? 'bn';
  const score = (cells: readonly unknown[]) => headerScore(cells, defaultLang);
  const fields = [
    'handle',
    'title',
    'categories',
    'option1Name',
    'option1Value',
    'sku',
    'price',
    'compareAtPrice',
    'costPrice',
    'stock',
  ] as const;
  return (
    <ImportFrame
      title={t('import.title')}
      intro={t('import.intro')}
      sample={{
        name: 'products-sample.csv',
        header: fields.map((f) => IMPORT_HEADERS[f].en),
        rows: [
          [
            'cotton-panjabi',
            'Cotton Panjabi',
            'Panjabi',
            'Size',
            'M',
            'PNJ-M',
            '1450',
            '1800',
            '655',
            '12',
          ],
          ['cotton-panjabi', '', '', 'Size', 'L', 'PNJ-L', '1450', '1800', '655', '8'],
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
          jobId={search.job}
          onNew={() => {
            setParsed(null);
            navigate({ to: '/catalog/import', search: {} });
          }}
        />
      ) : parsed ? (
        <Mapping
          key={parsed.sheet}
          parsed={parsed}
          score={score}
          onSheet={setParsed}
          onCancel={() => setParsed(null)}
          onStarted={(job) => navigate({ to: '/catalog/import', search: { job } })}
        />
      ) : (
        <>
          <DropZone hint={t('import.dropHint')} onParsed={setParsed} score={score} />
          <RecentImports />
        </>
      )}
    </ImportFrame>
  );
}

function RecentImports() {
  const { t, locale } = useLocale();
  const jobs = useQuery({
    queryKey: ['imports'],
    queryFn: async () => unwrap(await api.GET('/v1/admin/imports')),
  });
  if (!jobs.data?.length) return null;
  return (
    <section aria-labelledby="recent-imports" className={cn(cardPadded, 'gap-3 md:gap-3')}>
      <h2 id="recent-imports" className={cardTitle}>
        {t('import.recent')}
      </h2>
      <ul className="overflow-hidden rounded-[10px] border border-border">
        {jobs.data.map((job) => (
          <li
            key={job.id}
            className="flex min-h-14 items-center gap-3 border-t border-border px-3 py-2 first:border-t-0"
          >
            <span
              aria-hidden
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
            >
              <FileSpreadsheet className="size-3.5" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{job.fileName}</span>
              <span className="truncate text-xs text-muted-foreground">
                {formatDateTime(locale, new Date(job.createdAt), {
                  day: 'numeric',
                  month: 'short',
                  hour: 'numeric',
                  minute: '2-digit',
                })}{' '}
                ·{' '}
                {t('import.counts', {
                  created: job.created,
                  updated: job.updated,
                  failed: job.failed,
                })}
              </span>
            </span>
            <span className="flex items-center gap-1.5 text-xs whitespace-nowrap">
              <span
                aria-hidden
                className={cn(
                  'size-1.5 rounded-full',
                  job.status === 'done'
                    ? 'bg-success-fill'
                    : job.status === 'failed'
                      ? 'bg-danger-fill'
                      : 'bg-[var(--tone-info)]',
                )}
              />
              {t(`import.status.${job.status}`)}
            </span>
            <Button asChild variant="ghost" className="h-8 md:h-8">
              <Link to="/catalog/import" search={{ job: job.id }}>
                {t('import.open')}
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- Mapping and the dry run --------------------------------------------------------

/** A mapping choice for one column: a known column, or ignored. */
type Choice = ColumnRef | null;

const refValue = (ref: Choice) => (ref ? columnId(ref) : '');
function refFrom(value: string): Choice {
  if (!value) return null;
  const [field, a, b] = value.split(':') as [ImportField, string?, string?];
  if (field === 'attribute')
    return b
      ? { field, attributeKey: a as string, locale: b as 'bn' | 'en' }
      : { field, attributeKey: a as string };
  return a ? { field, locale: a as 'bn' | 'en' } : { field };
}

/**
 * A column's name in the problem lists: the file's own header for a column
 * it has, else the export's header in the user's language.
 */
export function columnLabel(
  id: string,
  locale: 'bn' | 'en',
  fileHeaders?: ReadonlyMap<string, string>,
): string {
  const own = fileHeaders?.get(id);
  if (own) return own;
  if (!id) return '—';
  const ref = refFrom(id);
  if (!ref || !(IMPORT_FIELDS as readonly string[]).includes(ref.field)) return id;
  if (ref.field !== 'attribute' && !(ref.field in IMPORT_HEADERS)) return id;
  return exportHeader(ref, locale);
}

interface MappingProps {
  parsed: Parsed;
  score: (cells: readonly unknown[]) => number;
  onSheet: (p: Parsed) => void;
  onCancel: () => void;
  onStarted: (job: string) => void;
}

/** Waits for the store's language, which the first matching of the columns needs. */
function Mapping(props: MappingProps) {
  const { t } = useLocale();
  const store = useQuery(storeSettingsQuery);
  const attributes = useQuery(attributesQuery);
  if (store.isPending || attributes.isPending) return <p role="status">{t('loading')}</p>;
  return <MappingForm {...props} defaultLang={store.data?.defaultLocale ?? 'bn'} />;
}

function MappingForm({
  parsed,
  score,
  onSheet,
  onCancel,
  onStarted,
  defaultLang,
}: MappingProps & { defaultLang: 'bn' | 'en' }) {
  const { t, locale } = useLocale();
  const queryClient = useQueryClient();
  const attributes = useQuery(attributesQuery);
  const canStock = usePermission('inventory.write');
  const [choices, setChoices] = useState<Choice[]>(() =>
    matchHeaders(parsed.header, { defaultLocale: defaultLang, rows: parsed.rows }),
  );
  const [dry, setDry] = useState<DryRunResult | null>(null);
  // D2: new products go live unless the seller keeps them as drafts.
  const [publish, setPublish] = useState(true);
  const [progress, setProgress] = useState<string | null>(null);
  const fileHeaders = new Map<string, string>();
  choices.forEach((choice, i) => {
    const id = choice && columnId(choice);
    if (id && !fileHeaders.has(id))
      fileHeaders.set(id, parsed.header[i] || t('import.unnamed', { n: i + 1 }));
  });
  const label = (id: string) => columnLabel(id, locale, fileHeaders);
  const known = new Set((attributes.data ?? []).map((a) => a.key));
  const unknownAttributes = [
    ...new Set(
      choices
        .filter((c) => c?.field === 'attribute' && !known.has(c.attributeKey ?? ''))
        .map((c) => c?.attributeKey as string),
    ),
  ];
  const hasStock = choices.some((c) => c?.field === 'stock');

  // An option's values read as a variant column ("Size"), named after the file's header.
  const targetLabel = (ref: ColumnRef) => {
    const slot = /^option([123])Value$/.exec(ref.field)?.[1];
    return slot
      ? t('import.variantColumn', { n: Number(slot), lang: ref.locale ?? defaultLang })
      : exportHeader(ref, locale);
  };

  // Every column the file could map to, for the choosers.
  const targets: ColumnRef[] = [
    ...IMPORT_FIELDS.filter((f) => f !== 'attribute').flatMap((field): ColumnRef[] =>
      isLocalizedField(field)
        ? [
            { field, locale: 'bn' },
            { field, locale: 'en' },
          ]
        : [{ field }],
    ),
    ...(attributes.data ?? []).flatMap((a): ColumnRef[] =>
      a.key === 'brand'
        ? []
        : a.type === 'text'
          ? [
              { field: 'attribute', attributeKey: a.key, locale: 'bn' },
              { field: 'attribute', attributeKey: a.key, locale: 'en' },
            ]
          : [{ field: 'attribute', attributeKey: a.key }],
    ),
  ];

  const mappedRows = () => mapRows(parsed.rows, choices, parsed.header);

  // "X new, Y updated": the server's matching, before anything is sent.
  const match = useMutation({
    mutationFn: async (products: ImportProduct[]) => {
      const matches: ('new' | 'existing' | 'conflict')[] = [];
      for (let i = 0; i < products.length; i += MATCH_PART) {
        const part = products.slice(i, i + MATCH_PART).map((p) => ({
          handle: p.handle,
          title: p.translations[defaultLang]?.title ?? '',
          skus: p.variants.flatMap((v) => (v.sku ? [v.sku] : [])),
        }));
        const res = unwrap(await api.POST('/v1/admin/imports/match', { body: { products: part } }));
        matches.push(...res.matches);
      }
      return {
        created: matches.filter((m) => m === 'new').length,
        updated: matches.filter((m) => m === 'existing').length,
        conflicts: matches.filter((m) => m === 'conflict').length,
      };
    },
  });
  const check = () => {
    const result = dryRunImport(mappedRows(), {
      defaultLocale: defaultLang,
      firstRow: parsed.firstRow,
      status: publish ? 'active' : 'draft',
    });
    setDry(result);
    match.reset();
    if (result.products.length) match.mutate(result.products);
  };
  const changed = () => {
    setDry(null);
    match.reset();
  };

  const createAttribute = useMutation({
    mutationFn: async ({ key, type }: { key: string; type: string }) =>
      unwrap(
        await api.POST('/v1/admin/attributes', {
          body: {
            key,
            type: type as never,
            translations: { [defaultLang]: { name: key } } as never,
          },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: attributesQuery.queryKey }),
  });

  const start = useMutation({
    mutationFn: async () => {
      if (!dry) throw new Error('no dry run');
      const chunks = chunkProducts(dry.products, CHUNK);
      setProgress(t('import.staging', { done: 0, total: chunks.length }));
      const job = unwrap(
        await api.POST('/v1/admin/imports', {
          headers: { 'idempotency-key': crypto.randomUUID() },
          body: {
            fileName: parsed.fileName,
            chunkCount: chunks.length,
            total: dry.products.length,
            stock: hasStock && canStock,
          },
        }),
      );
      for (const [n, chunk] of chunks.entries()) {
        // Without inventory.write, stock columns are left out rather than refused.
        const body =
          hasStock && !canStock
            ? chunk.map((p) => ({ ...p, variants: p.variants.map((v) => ({ ...v, stock: null })) }))
            : chunk;
        unwrap(
          await api.PUT('/v1/admin/imports/{id}/chunks/{n}', {
            params: { path: { id: job.id, n } },
            body: body as never,
          }),
        );
        setProgress(t('import.staging', { done: n + 1, total: chunks.length }));
      }
      unwrap(await api.POST('/v1/admin/imports/{id}/start', { params: { path: { id: job.id } } }));
      return job.id;
    },
    onSuccess: (id) => onStarted(id),
    onSettled: () => setProgress(null),
  });

  const missingTitle = !choices.some((c) => c?.field === 'title' && c.locale === defaultLang);
  const missingPrice = !choices.some((c) => c?.field === 'price');

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="mapping-heading"
        className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 md:p-5"
      >
        <h2 id="mapping-heading" className="font-semibold">
          {t('import.mapping', { file: parsed.fileName, rows: parsed.rows.length })}
        </h2>
        <SheetChoice parsed={parsed} onChange={onSheet} score={score} />
        <p className="text-sm text-muted-foreground">{t('import.mappingIntro')}</p>
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {parsed.header.map((header, i) => (
            <li
              key={`${header}-${i}`}
              className="grid gap-2 p-3 md:grid-cols-[1fr_1fr] md:items-center"
            >
              <span className="text-sm">
                <span className="font-medium">{header || t('import.unnamed', { n: i + 1 })}</span>
                <span className="block truncate text-muted-foreground">
                  {parsed.rows[0]?.[i] ?? ''}
                </span>
              </span>
              <Select
                ariaLabel={t('import.mapTo', { column: header || String(i + 1) })}
                className="w-auto"
                value={refValue(choices[i] ?? null)}
                onChange={(next) => {
                  setChoices(choices.map((c, j) => (j === i ? refFrom(next) : c)));
                  changed();
                }}
                options={[
                  { value: '', label: t('import.ignore') },
                  // A recognized attribute column the store doesn't have yet keeps its choice.
                  ...(choices[i]?.field === 'attribute' &&
                  !known.has(choices[i]?.attributeKey ?? '')
                    ? [
                        {
                          value: refValue(choices[i] ?? null),
                          label: exportHeader(choices[i] as ColumnRef, locale),
                        },
                      ]
                    : []),
                  ...targets.map((ref) => ({
                    value: columnId(ref),
                    label: targetLabel(ref),
                  })),
                ]}
              />
            </li>
          ))}
        </ul>
        {unknownAttributes.map((key) => (
          <Notice key={key}>
            <span className="flex flex-wrap items-center gap-2">
              {t('import.unknownAttribute', { key })}
              {(['choice', 'multi_choice', 'number', 'text', 'boolean'] as const).map((type) => (
                <Button
                  key={type}
                  variant="secondary"
                  disabled={createAttribute.isPending}
                  onClick={() => createAttribute.mutate({ key, type })}
                >
                  {t('import.createAs', { type: t(`attributes.type.${type}`) })}
                </Button>
              ))}
            </span>
          </Notice>
        ))}
        {createAttribute.isError && (
          <Notice tone="error">{saveErrorMessage(createAttribute.error, t)}</Notice>
        )}
        {hasStock && !canStock && <Notice>{t('import.noStockPermission')}</Notice>}
        {(missingTitle || missingPrice) && <Notice tone="error">{t('import.needColumns')}</Notice>}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{t('import.publish')}</legend>
          <div className="grid gap-2 md:grid-cols-2">
            <RadioCard
              name="publish"
              checked={publish}
              onChange={() => {
                setPublish(true);
                changed();
              }}
              label={t('import.publishNow')}
              hint={t('import.publishNowHint')}
            />
            <RadioCard
              name="publish"
              checked={!publish}
              onChange={() => {
                setPublish(false);
                changed();
              }}
              label={t('import.keepDrafts')}
              hint={t('import.keepDraftsHint')}
            />
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={onCancel}>
            {t('action.cancel')}
          </Button>
          <Button
            disabled={missingTitle || missingPrice || unknownAttributes.length > 0}
            onClick={check}
          >
            {t('import.check')}
          </Button>
        </div>
      </section>

      {dry && (
        <section
          aria-labelledby="dry-heading"
          aria-live="polite"
          className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4 md:p-5"
        >
          <h2 id="dry-heading" className="font-semibold">
            {t('import.dryRun')}
          </h2>
          <p>
            {t('import.ready', {
              products: dry.products.length,
              variants: dry.products.reduce((n, p) => n + p.variants.length, 0),
            })}
          </p>
          {match.isPending && <p role="status">{t('import.matching')}</p>}
          {match.data && (
            <p>
              {t('import.matchCounts', {
                created: match.data.created,
                updated: match.data.updated,
              })}
            </p>
          )}
          {match.data && match.data.conflicts > 0 && (
            <Notice tone="error">
              {t('import.matchConflicts', { count: match.data.conflicts })}
            </Notice>
          )}
          {dry.errors.length > 0 && (
            <>
              <Notice tone="error">
                {t('import.rowErrors', { count: dry.errors.length, rows: dry.skippedRows })}
              </Notice>
              <ErrorTable errors={dry.errors.slice(0, 100)} label={label} />
            </>
          )}
          {dry.warnings.length > 0 && (
            <>
              <Notice>{t('import.warnings', { count: dry.warnings.length })}</Notice>
              <ErrorTable
                errors={dry.warnings.slice(0, 100)}
                label={label}
                caption={t('import.changes')}
              />
            </>
          )}
          {dry.errors.length + dry.warnings.length > 0 && (
            <div>
              <Button
                variant="secondary"
                onClick={() =>
                  downloadErrors(
                    parsed.fileName,
                    [...dry.errors, ...dry.warnings].sort((a, b) => a.row - b.row),
                    t,
                    label,
                  )
                }
              >
                {t('import.downloadErrors')}
              </Button>
            </div>
          )}
          {start.isError && <Notice tone="error">{saveErrorMessage(start.error, t)}</Notice>}
          {progress && <p role="status">{progress}</p>}
          <div>
            <Button
              disabled={!dry.products.length || start.isPending}
              onClick={() => start.mutate()}
            >
              {dry.errors.length
                ? t('import.startValid', { count: dry.products.length })
                : t('import.start', { count: dry.products.length })}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

export type RowError = {
  row: number;
  column?: string;
  field?: string;
  code: string;
  /** A product import problem, worded by the admin in the user's language. */
  key?: ImportMessageKey;
  params?: Record<string, string | number>;
  message: string;
};

/** A problem in the user's language when the admin has words for it, else as sent. */
const problemText = (e: RowError, t: ReturnType<typeof useLocale>['t']) => {
  if (e.key) return t(`importProblem.${e.key}`, e.params);
  // A job's errors keep the English words: find the problem again by them.
  const known = importMessageKey(e.message);
  return known ? t(`importProblem.${known.key}`, known.params) : e.message;
};

/** Problems (or changes) by row; `label` names a column by its ID. */
export function ErrorTable({
  errors,
  label,
  caption,
}: {
  errors: RowError[];
  label?: ((column: string) => string) | undefined;
  caption?: string | undefined;
}) {
  const { t } = useLocale();
  return (
    <div className="max-h-96 overflow-auto rounded-md border border-border">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption ?? t('import.errors')}</caption>
        <thead className="sticky top-0 bg-background text-muted-foreground">
          <tr>
            <th scope="col" className="p-2">
              {t('import.row')}
            </th>
            <th scope="col" className="p-2">
              {t('import.column')}
            </th>
            <th scope="col" className="p-2">
              {t('import.problem')}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {errors.map((e, i) => (
            <tr key={i}>
              <td className="p-2">{e.row}</td>
              <td className="p-2">
                {label ? label(e.column ?? e.field ?? '') : (e.column ?? e.field)}
              </td>
              <td className="p-2">{problemText(e, t)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function downloadErrors(
  fileName: string,
  errors: RowError[],
  t: ReturnType<typeof useLocale>['t'],
  label?: ((column: string) => string) | undefined,
) {
  const csv = toCsv(
    [t('import.row'), t('import.column'), t('import.code'), t('import.problem')],
    errors.map((e) => {
      const column = e.column ?? e.field ?? '';
      return [String(e.row), label ? label(column) : column, e.code, problemText(e, t)];
    }),
  );
  download(
    `${fileName.replace(/\.[^.]+$/, '')}-errors.csv`,
    new Blob([csv], { type: 'text/csv;charset=utf-8' }),
  );
}

// ---- Progress and the image step ----------------------------------------------------

/** A job's progress; customer imports (phase-4-plan §3.10) use it too, without the image step. */
export function JobProgress({
  jobId,
  onNew,
  kind = 'products',
}: {
  jobId: string;
  onNew: () => void;
  kind?: 'products' | 'customers';
}) {
  const { t, locale } = useLocale();
  const label = kind === 'products' ? (id: string) => columnLabel(id, locale) : undefined;
  const queryClient = useQueryClient();
  const job = useQuery({
    queryKey: ['import', jobId],
    queryFn: async () =>
      unwrap(await api.GET('/v1/admin/imports/{id}', { params: { path: { id: jobId } } })),
    refetchInterval: (q) =>
      q.state.data && ['running', 'staging'].includes(q.state.data.status) ? 2000 : false,
  });
  const cancel = useMutation({
    mutationFn: async () =>
      unwrap(await api.POST('/v1/admin/imports/{id}/cancel', { params: { path: { id: jobId } } })),
    onSuccess: (data) => queryClient.setQueryData(['import', jobId], data),
  });
  const errors = useQuery({
    queryKey: ['import-errors', jobId, job.data?.errorCount],
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/admin/imports/{id}/errors', {
          params: { path: { id: jobId }, query: { limit: 1000 } },
        }),
      ),
    enabled: Boolean(
      job.data && job.data.errorCount > 0 && !['running', 'staging'].includes(job.data.status),
    ),
  });
  // Products imported without a price wait at ৳0 as drafts (D1): the list can show them.
  const noPrice = useQuery({
    queryKey: ['products', 'no-price', jobId, job.data?.status],
    queryFn: async () =>
      unwrap(
        await api.GET('/v1/admin/products', {
          params: { query: { noPrice: 'true', status: 'any', limit: 1 } },
        }),
      ).total,
    enabled: kind === 'products' && job.data?.status === 'done',
  });
  useEffect(() => {
    if (job.data?.status !== 'done') return;
    if (kind === 'customers') {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      return;
    }
    queryClient.invalidateQueries({ queryKey: ['products'] });
    queryClient.invalidateQueries({ queryKey: ['categories'] });
    queryClient.invalidateQueries({ queryKey: ['attributes'] });
  }, [job.data?.status, queryClient, kind]);

  if (job.isPending) return <p role="status">{t('loading')}</p>;
  if (job.isError) {
    return (
      <Notice tone="error">
        {job.error instanceof ApiError && job.error.status === 404
          ? t('import.notFound')
          : errorMessage(job.error, t)}
      </Notice>
    );
  }
  const j = job.data;
  const percent = j.total ? Math.round((j.processed / j.total) * 100) : 0;
  // Warnings (code "warning") are kept with the errors: changes, not failures.
  const problems = (errors.data?.items ?? []).filter((e) => e.code !== 'warning');
  const changes = (errors.data?.items ?? []).filter((e) => e.code === 'warning');
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">
        {j.fileName} · {t(`import.status.${j.status}`)}
      </h2>
      <div className="flex flex-col gap-1">
        <progress
          className="h-3 w-full"
          max={100}
          value={j.status === 'images' || j.status === 'done' ? 100 : percent}
          aria-label={t('import.progress')}
        />
        <p role="status">{t('import.processed', { processed: j.processed, total: j.total })}</p>
      </div>
      <p>{t('import.counts', { created: j.created, updated: j.updated, failed: j.failed })}</p>
      {j.status === 'failed' && (
        <Notice tone="error">{t('import.failed', { error: j.lastError ?? '' })}</Notice>
      )}
      {j.status === 'images' && <ImageStep job={j} />}
      {j.status === 'done' && j.images.done + j.images.failed > 0 && (
        <p>{t('import.imagesDone', { done: j.images.done, failed: j.images.failed })}</p>
      )}
      {problems.length > 0 && (
        <>
          <Notice tone="error">{t('import.jobErrors', { count: problems.length })}</Notice>
          <ErrorTable errors={problems.slice(0, 100)} label={label} />
        </>
      )}
      {changes.length > 0 && (
        <>
          <Notice>{t('import.jobWarnings', { count: changes.length })}</Notice>
          <ErrorTable errors={changes.slice(0, 100)} label={label} caption={t('import.changes')} />
        </>
      )}
      {errors.data && errors.data.total > 0 && (
        <div>
          <Button
            variant="secondary"
            onClick={() => downloadErrors(j.fileName, errors.data.items, t, label)}
          >
            {t('import.downloadErrors')}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {['staging', 'running', 'images'].includes(j.status) && (
          <Button variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
            {t('import.cancel')}
          </Button>
        )}
        {['done', 'failed', 'cancelled'].includes(j.status) && (
          <>
            <Button asChild variant="secondary">
              {kind === 'customers' ? (
                <Link to="/customers">{t('import.seeCustomers')}</Link>
              ) : (
                <Link to="/products">{t('import.seeProducts')}</Link>
              )}
            </Button>
            {kind === 'products' && (noPrice.data ?? 0) > 0 && (
              <Button asChild variant="secondary">
                <Link to="/products" search={{ noPrice: true }}>
                  {t('import.seeNoPrice')}
                </Link>
              </Button>
            )}
            <Button onClick={onNew}>{t('import.another')}</Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Fetches, resizes and uploads each pending image, a few at a time, and reports it to the job. */
function ImageStep({ job }: { job: ImportJob }) {
  const { t } = useLocale();
  const queryClient = useQueryClient();
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const stop = useRef(false);
  const total = job.images.pending + job.images.done + job.images.failed;

  async function processOne(image: { id: string; url: string }) {
    let body: { status: 'done'; mediaId: string } | { status: 'failed'; error: string };
    try {
      const res = await fetch('/api/admin/media/fetch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: image.url }),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const problem = (await res.json().catch(() => null)) as {
          errors?: { message: string }[];
          title?: string;
        } | null;
        throw new Error(problem?.errors?.[0]?.message ?? problem?.title ?? `HTTP ${res.status}`);
      }
      const media = await uploadImage(await prepareImage(await res.blob()));
      body = { status: 'done', mediaId: media.id };
    } catch (e) {
      body = {
        status: 'failed',
        error: (e instanceof Error ? e.message : String(e)).slice(0, 400) || 'failed',
      };
    }
    unwrap(
      await api.PATCH('/v1/admin/imports/{id}/images/{imageId}', {
        params: { path: { id: job.id, imageId: image.id } },
        body,
      }),
    );
    setDone((n) => n + 1);
  }

  async function run() {
    setRunning(true);
    stop.current = false;
    try {
      for (;;) {
        const pending = unwrap(
          await api.GET('/v1/admin/imports/{id}/images', {
            params: { path: { id: job.id }, query: { status: 'pending', limit: 30 } },
          }),
        );
        if (!pending.length || stop.current) break;
        for (let i = 0; i < pending.length && !stop.current; i += IMAGE_CONCURRENCY) {
          await Promise.all(pending.slice(i, i + IMAGE_CONCURRENCY).map(processOne));
        }
      }
    } finally {
      setRunning(false);
      await queryClient.invalidateQueries({ queryKey: ['import', job.id] });
    }
  }

  // Starts on its own, and again after a reload, until nothing is pending.
  useEffect(() => {
    run();
    return () => {
      stop.current = true;
    };
  }, [job.id]);

  return (
    <section aria-labelledby="images-step" className="flex flex-col gap-2">
      <h3 id="images-step" className="font-semibold">
        {t('import.imageStep')}
      </h3>
      <p role="status">
        {t('import.imageProgress', { done: job.images.done + job.images.failed + done, total })}
      </p>
      <p className="text-sm text-muted-foreground">{t('import.imageHint')}</p>
      {!running && job.images.pending > 0 && (
        <div>
          <Button onClick={run}>{t('import.resumeImages')}</Button>
        </div>
      )}
    </section>
  );
}
