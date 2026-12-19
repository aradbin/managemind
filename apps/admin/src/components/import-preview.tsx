// What the import wizard shows after checking a file (generic-import-plan
// §4.4): the first products as the shop will have them, and the problems
// as a list of the file's cells to correct in place, without changing the
// file and choosing it again.
import { type ImportProduct, photoFile } from '@managemind/shared/catalog/import';
import { ImageOff } from 'lucide-react';
import { useState } from 'react';
import { useLocale } from '../i18n';
import { formatPrice } from '../lib/catalog';
import { problemText, type RowError } from '../lib/import-mapping';
import { StatusBadge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';

const PREVIEW = 6;

/** A photo link the browser may show; a Drive or Facebook page link often won't. */
function Photo({ url, alt }: { url: string | undefined; alt: string }) {
  const [broken, setBroken] = useState(false);
  const box =
    'size-16 shrink-0 overflow-hidden rounded-lg border border-border bg-muted md:size-20';
  if (!url || broken) {
    return (
      <span aria-hidden className={`${box} inline-flex items-center justify-center`}>
        <ImageOff className="size-5 text-muted-foreground" />
      </span>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className={`${box} object-cover`}
    />
  );
}

/** The first products of the file as cards: photo, name, price, variants and status. */
export function ProductPreview({
  products,
  defaultLang,
  photoUrl,
}: {
  products: readonly ImportProduct[];
  defaultLang: 'bn' | 'en';
  /** Where a photo that came with the sheet can be seen, by its name. */
  photoUrl?: (name: string) => string | undefined;
}) {
  const { t, locale } = useLocale();
  if (!products.length) return null;
  const shown = products.slice(0, PREVIEW);
  return (
    <section aria-labelledby="import-preview" className="flex flex-col gap-2">
      <h3 id="import-preview" className="text-sm font-medium">
        {t('import.preview')}
      </h3>
      <ul className="grid gap-2 sm:grid-cols-2">
        {shown.map((p) => {
          const title = p.translations[defaultLang]?.title ?? p.handle;
          const prices = p.variants.map((v) => v.price);
          const low = Math.min(...prices);
          const high = Math.max(...prices);
          const compare = p.variants.find((v) => v.price === low)?.compareAtPrice ?? null;
          const ref = p.images[0] ?? p.variants.find((v) => v.image)?.image ?? undefined;
          const file = ref ? photoFile(ref) : null;
          const photo = file === null ? ref : photoUrl?.(file);
          const category = p.categories[0]?.at(-1);
          return (
            <li
              key={`${p.handle}-${p.row}`}
              className="flex gap-3 rounded-lg border border-border p-3"
            >
              <Photo url={photo} alt={title} />
              <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                <span className="truncate font-medium">{title}</span>
                <span>
                  {low === 0 && high === 0 ? (
                    <span className="text-warning-foreground">{t('import.previewNoPrice')}</span>
                  ) : (
                    <>
                      {formatPrice(low, locale)}
                      {high !== low && ` – ${formatPrice(high, locale)}`}
                      {compare !== null && (
                        <s className="ms-2 text-muted-foreground">{formatPrice(compare, locale)}</s>
                      )}
                    </>
                  )}
                </span>
                {p.options.map((o, i) => {
                  const values = [
                    ...new Set(p.variants.map((v) => v.values[i]?.[defaultLang] ?? '')),
                  ].filter(Boolean);
                  return (
                    <span key={i} className="truncate text-muted-foreground">
                      {o.name[defaultLang]}: {values.join(', ')}
                    </span>
                  );
                })}
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={p.status === 'active' ? 'good' : 'ended'}>
                    {t(p.status === 'active' ? 'import.previewLive' : 'import.previewDraft')}
                  </StatusBadge>
                  {category && (
                    <span className="truncate text-xs text-muted-foreground">{category}</span>
                  )}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {products.length > PREVIEW && (
        <p className="text-sm text-muted-foreground">
          {t('import.previewMore', { count: products.length - PREVIEW })}
        </p>
      )}
    </section>
  );
}

/** Problems shown at once; the rest are in the downloaded list. */
const FIXABLE = 50;

/**
 * The dry run's problems, each with the file's cell to correct when there
 * is one. Edits change the wizard's copy of the rows; "Check again" runs
 * the dry run on them.
 */
export function FixProblems({
  problems,
  locate,
  rows,
  label,
  edited,
  onEdit,
  onCheck,
}: {
  problems: readonly RowError[];
  /** The cell a problem is about, in `rows`, or null when no cell can fix it. */
  locate: (problem: { row: number; column: string }) => { row: number; col: number } | null;
  rows: readonly (readonly string[])[];
  label: (column: string) => string;
  edited: boolean;
  onEdit: (row: number, col: number, value: string) => void;
  onCheck: () => void;
}) {
  const { t } = useLocale();
  const shown = problems.slice(0, FIXABLE);
  return (
    <section aria-labelledby="import-fix" className="flex flex-col gap-2">
      <h3 id="import-fix" className="text-sm font-medium">
        {t('import.fixTitle')}
      </h3>
      <p className="text-sm text-muted-foreground">{t('import.fixIntro')}</p>
      <ul className="flex max-h-[28rem] flex-col divide-y divide-border overflow-auto rounded-md border border-border">
        {shown.map((p, i) => {
          const column = p.column ?? p.field ?? '';
          const cell = locate({ row: p.row, column });
          const id = `fix-${i}`;
          return (
            <li key={`${p.row}-${column}-${i}`} className="flex flex-col gap-1.5 p-3 text-sm">
              <span className="text-muted-foreground">
                {t('import.fixWhere', { row: p.row, column: label(column) })}
              </span>
              <span id={`${id}-problem`}>{problemText(p, t)}</span>
              {cell && (
                <Input
                  aria-label={t('import.fixCell', { row: p.row, column: label(column) })}
                  aria-describedby={`${id}-problem`}
                  value={rows[cell.row]?.[cell.col] ?? ''}
                  onChange={(e) => onEdit(cell.row, cell.col, e.target.value)}
                  className="md:max-w-sm"
                />
              )}
            </li>
          );
        })}
      </ul>
      {problems.length > FIXABLE && (
        <p className="text-sm text-muted-foreground">
          {t('import.fixMore', { count: problems.length - FIXABLE })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={edited ? 'primary' : 'secondary'} onClick={onCheck}>
          {t('import.checkAgain')}
        </Button>
        {edited && <span className="text-sm text-muted-foreground">{t('import.fixEdited')}</span>}
      </div>
    </section>
  );
}
