// Spreadsheets as people keep them (generic-import-plan §4.1): the header row
// isn't always row 1 (a shop name or a date often sits above it), and an
// Excel file may hold several sheets. Each import scores a row by how many
// of its cells are headers it knows.

/** How many rows from the top may hold the header. */
export const HEADER_SCAN_ROWS = 10;

/**
 * The index of the header row: the row among the first ten that scores
 * highest, the first of equals. Row 0 when none scores, so a file whose
 * headers we don't know is read as before.
 */
export function findHeaderRow(
  table: readonly (readonly unknown[])[],
  score: (cells: readonly unknown[]) => number,
): number {
  let best = 0;
  let bestScore = 0;
  for (let i = 0; i < Math.min(table.length, HEADER_SCAN_ROWS); i++) {
    const s = score(table[i] ?? []);
    if (s > bestScore) {
      best = i;
      bestScore = s;
    }
  }
  return best;
}

/** A table read from its header row: the header, the rows below it, and the sheet row of the first. */
export function fromHeaderRow(
  table: readonly (readonly unknown[])[],
  headerRow: number,
): { header: string[]; rows: string[][]; firstRow: number } {
  const header = (table[headerRow] ?? []).map((cell) => String(cell ?? '').trim());
  const rows = table.slice(headerRow + 1).map((row) => row.map((cell) => String(cell ?? '')));
  // Spreadsheet rows count from 1, and the first data row is just below the header.
  return { header, rows, firstRow: headerRow + 2 };
}
