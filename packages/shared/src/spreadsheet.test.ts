import { describe, expect, it } from 'vitest';
import { dropTrailingBlankRows, findHeaderRow, fromHeaderRow, isBlankRow } from './spreadsheet';

describe('spreadsheets as people keep them', () => {
  it('keeps blank rows inside the table, so row numbers match the file', () => {
    const table = [
      ['Shop name'],
      [''],
      ['Name', 'Price'],
      ['A', '1'],
      ['', ' '],
      ['B', '2'],
      [''],
      [],
    ];
    const trimmed = dropTrailingBlankRows(table);
    expect(trimmed).toHaveLength(6);
    const at = findHeaderRow(
      trimmed,
      (cells) => cells.filter((c) => c === 'Name' || c === 'Price').length,
    );
    const { header, rows, firstRow } = fromHeaderRow(trimmed, at);
    expect([header, firstRow]).toEqual([['Name', 'Price'], 4]);
    // "B" is on row 6 of the file: firstRow + its index.
    expect(firstRow + rows.findIndex((r) => r[0] === 'B')).toBe(6);
    expect(rows.map(isBlankRow)).toEqual([false, true, false]);
  });
});
