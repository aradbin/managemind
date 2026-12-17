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

/** How well a row fits as an import's header row: how many of its cells the import knows. */
export type HeaderScore = (cells: readonly unknown[]) => number;

export interface Parsed {
  fileName: string;
  header: string[];
  rows: string[][];
  /** The spreadsheet row of rows[0], counting from 1: 2 when the header is row 1. */
  firstRow: number;
  /** Every sheet of an Excel file; a CSV has one. */
  sheets: { name: string; table: string[][] }[];
  /** The sheet that is read. */
  sheet: number;
}

/** One sheet of the file, read from its header row. */
export function readSheet(
  parsed: Pick<Parsed, 'fileName' | 'sheets'>,
  sheet: number,
  score?: HeaderScore,
): Parsed {
  const table = parsed.sheets[sheet]?.table ?? [];
  const at = score ? findHeaderRow(table, score) : 0;
  return { fileName: parsed.fileName, sheets: parsed.sheets, sheet, ...fromHeaderRow(table, at) };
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
export async function parseFile(file: File, score?: HeaderScore): Promise<Parsed> {
  let sheets: { name: string; table: string[][] }[];
  if (/\.xlsx$/i.test(file.name)) {
    const { readXlsx } = await import('./xlsx');
    sheets = await readXlsx(file);
  } else {
    const Papa = (await import('papaparse')).default;
    const text = (await file.text()).replace(/^\uFEFF/, '');
    // Blank lines stay, so row numbers in problems match the seller's own file.
    sheets = [{ name: file.name, table: Papa.parse<string[]>(text).data }];
  }
  sheets = sheets.map((s) => ({ ...s, table: dropTrailingBlankRows(s.table) }));
  const base = { fileName: file.name, sheets };
  const candidates = sheets.map((_, i) => readSheet(base, i, score));
  const filled = candidates.filter((c) => c.rows.length > 0);
  const fit = (c: Parsed) => (score ? score(c.header) : 0);
  const best = filled.reduce<Parsed | undefined>(
    (top, c) => (top === undefined || fit(c) > fit(top) ? c : top),
    undefined,
  );
  return best ?? candidates[0] ?? readSheet(base, 0);
}
