// A spreadsheet staff upload (catalog, customer and back-office imports,
// courier statements): every sheet of an .xlsx, or a CSV, as text cells.
// Each parser loads only when a file needs it. Sheets are kept, so the user
// can pick another, and the header row is found below any title rows
// (generic-import-plan §4.1).
import {
  dropTrailingBlankRows,
  findHeaderRow,
  fromHeaderRow,
} from '@managemind/shared/spreadsheet';
import type { SheetPicture } from './xlsx-pictures';

/** How well a row fits as an import's header row: how many of its cells the import knows. */
export type HeaderScore = (cells: readonly unknown[]) => number;

export interface Parsed {
  fileName: string;
  header: string[];
  rows: string[][];
  /** The spreadsheet row of rows[0], counting from 1: 2 when the header is row 1. */
  firstRow: number;
  /** Every sheet of an Excel file; a CSV has one. */
  sheets: { name: string; table: string[][]; pictures?: SheetPicture[] }[];
  /** The sheet that is read. */
  sheet: number;
  /** Pictures pasted into the sheet, by the names its photo column gives them (§4.5). */
  photos?: ReadonlyMap<string, Blob>;
}

/** The column a sheet's pictures are read into: a photo column the import knows. */
export const PICTURES_COLUMN = 'Pictures in the sheet';

/** One sheet of the file, read from its header row. */
export function readSheet(
  parsed: Pick<Parsed, 'fileName' | 'sheets' | 'photos'>,
  sheet: number,
  score?: HeaderScore,
): Parsed {
  const table = parsed.sheets[sheet]?.table ?? [];
  const at = score ? findHeaderRow(table, score) : 0;
  const read = withPictures(fromHeaderRow(table, at), at, parsed.sheets[sheet]?.pictures);
  return {
    fileName: parsed.fileName,
    sheets: parsed.sheets,
    sheet,
    ...read,
    ...(parsed.photos ? { photos: parsed.photos } : {}),
  };
}

/**
 * §4.5: the sheet's pictures as one more column, each row naming the
 * pictures that sit on it, so a picture pasted beside a product is its photo.
 */
function withPictures(
  read: ReturnType<typeof fromHeaderRow>,
  headerRow: number,
  pictures: readonly SheetPicture[] | undefined,
): ReturnType<typeof fromHeaderRow> {
  const byRow = new Map<number, string[]>();
  for (const p of pictures ?? []) {
    const i = p.row - headerRow - 1;
    if (i < 0 || i >= read.rows.length) continue;
    byRow.set(i, [...(byRow.get(i) ?? []), p.name]);
  }
  if (!byRow.size) return read;
  const width = read.header.length;
  return {
    ...read,
    header: [...read.header, PICTURES_COLUMN],
    rows: read.rows.map((row, i) => [
      ...row,
      ...Array<string>(Math.max(0, width - row.length)).fill(''),
      (byRow.get(i) ?? []).join(', '),
    ]),
  };
}

/**
 * Cells copied from Google Sheets or Excel and pasted: tab-separated text,
 * read like a CSV file named `name` (comma-separated text works too).
 */
export async function parsePasted(
  text: string,
  name: string,
  score?: HeaderScore,
): Promise<Parsed> {
  const Papa = (await import('papaparse')).default;
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const table = Papa.parse<string[]>(clean, clean.includes('\t') ? { delimiter: '\t' } : {}).data;
  return readSheet(
    { fileName: name, sheets: [{ name, table: dropTrailingBlankRows(table) }] },
    0,
    score,
  );
}

/**
 * The file, read from the sheet that looks most like the import's (the best
 * header row, then the first with rows), from that sheet's header row.
 */
export async function parseFile(
  file: File,
  score?: HeaderScore,
  options: { pictures?: boolean } = {},
): Promise<Parsed> {
  let sheets: Parsed['sheets'];
  let photos: Parsed['photos'];
  if (/\.xlsx$/i.test(file.name)) {
    const { readXlsx } = await import('./xlsx');
    sheets = await readXlsx(file);
    if (options.pictures) {
      // A picture that can't be read leaves the cells as they are.
      const { readXlsxPictures } = await import('./xlsx-pictures');
      const found = await readXlsxPictures(new Uint8Array(await file.arrayBuffer())).catch(
        () => null,
      );
      if (found?.photos.size) {
        photos = found.photos;
        sheets = sheets.map((s) => {
          const pictures = found.sheets.get(s.name);
          return pictures ? { ...s, pictures } : s;
        });
      }
    }
  } else {
    const Papa = (await import('papaparse')).default;
    const text = (await file.text()).replace(/^\uFEFF/, '');
    // Blank lines stay, so row numbers in problems match the seller's own file.
    sheets = [{ name: file.name, table: Papa.parse<string[]>(text).data }];
  }
  sheets = sheets.map((s) => ({ ...s, table: dropTrailingBlankRows(s.table) }));
  const base = { fileName: file.name, sheets, ...(photos ? { photos } : {}) };
  const candidates = sheets.map((_, i) => readSheet(base, i, score));
  const filled = candidates.filter((c) => c.rows.length > 0);
  const fit = (c: Parsed) => (score ? score(c.header) : 0);
  const best = filled.reduce<Parsed | undefined>(
    (top, c) => (top === undefined || fit(c) > fit(top) ? c : top),
    undefined,
  );
  return best ?? candidates[0] ?? readSheet(base, 0);
}
