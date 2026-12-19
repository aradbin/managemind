// The import pages as the canvas draws them (ADR 0034): a 760 px column with
// the title, "Download a sample file", the steps as numbered dots, and a
// dashed drop zone to choose the spreadsheet. Products, customers,
// suppliers and expenses share it.
import { ClipboardPaste, Download, FileUp } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { useLocale } from '../i18n';
import { download, toCsv } from '../lib/download';
import { type Photos, readPhotos } from '../lib/import-photos';
import { type HeaderScore, type Parsed, parseFile, parsePasted, readSheet } from '../lib/sheet';
import { cn } from '../lib/utils';
import { Notice } from './notice';
import { PageHeader } from './page-header';
import { Button } from './ui/button';
import { cardPadded } from './ui/card';
import { Textarea } from './ui/input';
import { Select } from './ui/select';

/** Numbered steps joined by lines (.mm-steps): done ones filled, the current one ringed. */
export function StepDots({
  label,
  steps,
  current,
  className,
}: {
  label: string;
  steps: readonly string[];
  current: number;
  className?: string;
}) {
  return (
    <ol aria-label={label} className={cn('flex items-center', className)}>
      {steps.map((s, i) => (
        <li
          key={s}
          aria-current={i === current ? 'step' : undefined}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2 text-[13px] text-muted-foreground last:flex-none',
            i < current && 'text-foreground',
            i === current && 'font-medium text-foreground',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-border bg-background text-[11px] font-semibold',
              i < current && 'border-primary bg-primary text-primary-foreground',
              i === current &&
                'border-primary shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-primary)_15%,transparent)]',
            )}
          >
            {i + 1}
          </span>
          <span className="truncate max-md:sr-only">{s}</span>
          {i < steps.length - 1 && (
            <span aria-hidden className="mx-2 h-px min-w-2 flex-1 bg-border" />
          )}
        </li>
      ))}
    </ol>
  );
}

export interface Sample {
  /** The file's name, such as "customers-sample.csv". */
  name: string;
  header: string[];
  rows: string[][];
}

export function ImportFrame({
  title,
  intro,
  parent,
  sample,
  steps,
  step,
  children,
}: {
  title: string;
  intro: string;
  parent?: Parameters<typeof PageHeader>[0]['parent'];
  sample?: Sample | undefined;
  steps: readonly string[];
  step: number;
  children: ReactNode;
}) {
  const { t } = useLocale();
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3 md:gap-4">
      <PageHeader
        className="mb-0"
        title={title}
        description={intro}
        {...(parent ? { parent } : {})}
        actions={
          sample && (
            <Button
              variant="secondary"
              onClick={() =>
                download(
                  sample.name,
                  new Blob([toCsv(sample.header, sample.rows)], { type: 'text/csv' }),
                )
              }
            >
              <Download aria-hidden />
              {t('import.sample')}
            </Button>
          )
        }
      />
      <StepDots label={t('import.steps')} steps={steps} current={step} />
      {children}
    </div>
  );
}

/**
 * The dashed box to drop a spreadsheet on, or choose one; or cells copied
 * from Google Sheets or Excel, pasted (generic-import-plan §4.4). `score`
 * finds the header row below any title rows, and the sheet to read in an
 * Excel file.
 */
const SHEET_TYPES =
  '.xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const isSheetFile = (f: File) =>
  /\.(xlsx|csv|tsv|txt)$/i.test(f.name) || /spreadsheet|csv/.test(f.type);

export function DropZone({
  hint,
  onParsed,
  onPhotos,
  score,
}: {
  hint: string;
  onParsed: (p: Parsed) => void;
  /** Photos dropped or chosen with the sheet (files or a .zip), when the import takes them. */
  onPhotos?: (photos: Photos) => void;
  score?: HeaderScore;
}) {
  const { t } = useLocale();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  async function take(read: () => Promise<Parsed>, unreadable: string) {
    setBusy(true);
    setError(undefined);
    try {
      const result = await read();
      if (!result.rows.length) throw new Error('empty');
      onParsed(result);
    } catch {
      setError(unreadable);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  const read = async (list: FileList | null | undefined) => {
    const files = [...(list ?? [])];
    // The sheet, and with it (§4.5) any photos or a .zip of them.
    const sheet = files.find((f) => isSheetFile(f)) ?? (onPhotos ? undefined : files[0]);
    if (!sheet) {
      if (files.length) setError(t('import.noSheet'));
      if (input.current) input.current.value = '';
      return;
    }
    const rest = files.filter((f) => f !== sheet);
    await take(async () => {
      const parsed = await parseFile(sheet, score, { pictures: Boolean(onPhotos) });
      if (onPhotos && rest.length) onPhotos(await readPhotos(rest));
      return parsed;
    }, t('import.unreadable'));
  };
  return (
    <section className={cn(cardPadded, 'gap-3 md:gap-3')} aria-label={t('import.drop')}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is extra; the button chooses one. */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void read(e.dataTransfer.files);
        }}
        className={cn(
          'flex flex-col items-center gap-2 rounded-[10px] border border-dashed border-input px-4 py-8 text-center',
          over && 'border-primary bg-muted/60',
        )}
      >
        <span
          aria-hidden
          className="mb-1 inline-flex size-9 items-center justify-center rounded-full bg-muted"
        >
          <FileUp className="size-4" />
        </span>
        <p className="font-semibold">{t('import.drop')}</p>
        <p className="max-w-md text-[13px] text-muted-foreground">{hint}</p>
        <input
          ref={input}
          type="file"
          accept={onPhotos ? `${SHEET_TYPES},image/*,.zip,application/zip` : SHEET_TYPES}
          multiple={Boolean(onPhotos)}
          className="sr-only"
          // The button below opens it; screen readers meet only the button.
          tabIndex={-1}
          aria-hidden
          onChange={(e) => void read(e.target.files)}
        />
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button disabled={busy} onClick={() => input.current?.click()}>
            {busy ? t('loading') : t('import.chooseFile')}
          </Button>
          <Button variant="secondary" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
            <ClipboardPaste aria-hidden />
            {t('import.paste')}
          </Button>
        </div>
      </div>
      {pasting && (
        <div className="flex flex-col gap-2">
          <label htmlFor="import-paste" className="text-sm font-medium">
            {t('import.pasteLabel')}
          </label>
          <Textarea
            id="import-paste"
            rows={6}
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder={t('import.pasteHint')}
            className="font-mono text-xs"
          />
          <div>
            <Button
              disabled={busy || !pasted.trim()}
              onClick={() =>
                void take(
                  () => parsePasted(pasted, t('import.pastedName'), score),
                  t('import.pasteUnreadable'),
                )
              }
            >
              {t('import.usePasted')}
            </Button>
          </div>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}

/**
 * Which sheet of an Excel file to read, when it has more than one, and the
 * row the column names were found on when it isn't the first.
 */
export function SheetChoice({
  parsed,
  onChange,
  score,
}: {
  parsed: Parsed;
  onChange: (p: Parsed) => void;
  score?: HeaderScore;
}) {
  const { t } = useLocale();
  const headerRow = parsed.firstRow - 1;
  if (parsed.sheets.length < 2 && headerRow <= 1) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {parsed.sheets.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span aria-hidden className="font-medium">
            {t('import.sheet')}
          </span>
          <Select
            ariaLabel={t('import.sheet')}
            className="w-auto"
            value={String(parsed.sheet)}
            onChange={(next) => onChange(readSheet(parsed, Number(next), score))}
            options={parsed.sheets.map((sheet, i) => ({
              value: String(i),
              label: t('import.sheetOption', { name: sheet.name, rows: sheet.table.length }),
            }))}
          />
        </div>
      )}
      {headerRow > 1 && (
        <p className="text-muted-foreground">{t('import.headerRow', { row: headerRow })}</p>
      )}
    </div>
  );
}
