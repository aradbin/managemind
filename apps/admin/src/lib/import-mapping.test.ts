import type { ColumnRef } from '@managemind/shared/catalog/import';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  type Choice,
  columnMenu,
  freeSlot,
  NEW_ATTRIBUTE,
  NEW_VARIANT,
  problemCell,
  recallMapping,
  refFrom,
  refValue,
  rememberMapping,
} from './import-mapping';
import { parsePasted } from './sheet';

const menu = (
  choices: Choice[],
  index = 0,
  extra: Partial<Parameters<typeof columnMenu>[0]> = {},
) =>
  columnMenu({
    index,
    header: 'Fabric',
    choices,
    defaultLang: 'bn',
    userLang: 'en',
    attributes: [
      { key: 'fabric', type: 'choice', name: { en: 'Fabric', bn: 'কাপড়' } },
      { key: 'care', type: 'text', name: { en: 'Care' } },
      { key: 'brand', type: 'choice', name: { en: 'Brand' } },
    ],
    newAttributes: new Set(),
    ...extra,
  });

describe('the column menu (generic-import-plan §4.4, F11)', () => {
  it('lists the fields in plain words, Basic first, with no "Option1"', () => {
    const items = menu([null]);
    expect(items.slice(0, 7).map((i) => [i.group, i.value])).toEqual([
      ['basic', 'title:bn'],
      ['basic', 'price'],
      ['basic', 'compareAtPrice'],
      ['basic', 'stock'],
      ['basic', 'images'],
      ['basic', 'categories'],
      ['basic', 'description:bn'],
    ]);
    expect(items.some((i) => /^option/.test(i.value))).toBe(false);
    expect(items.find((i) => i.value === NEW_VARIANT)).toMatchObject({ group: 'variants' });
    // The other language's name, the store's attributes (not the brand), a new one.
    expect(items.find((i) => i.value === 'title:en')?.label).toEqual({
      key: 'import.field.titleIn',
      params: { lang: 'import.lang.en' },
    });
    expect(items.filter((i) => i.value.startsWith('attribute:')).map((i) => i.value)).toEqual([
      'attribute:fabric',
      'attribute:care:bn',
      'attribute:care:en',
    ]);
    expect(items.at(-1)).toMatchObject({
      value: NEW_ATTRIBUTE,
      label: { key: 'import.field.newAttribute', params: { name: 'Fabric' } },
    });
  });

  it('offers a variant column only while one of the 3 is free', () => {
    const size: ColumnRef = { field: 'option1Value', locale: 'bn' };
    const colour: ColumnRef = { field: 'option2Value', locale: 'bn' };
    const fit: ColumnRef = { field: 'option3Name', locale: 'en' };
    expect(freeSlot([size, null], 1)).toBe(2);
    expect(freeSlot([size, colour, fit, null], 3)).toBeNull();
    // A column's own slot is free for itself.
    expect(freeSlot([size, colour, fit], 0)).toBe(1);
    expect(menu([size, colour, fit, null], 3).find((i) => i.value === NEW_VARIANT)).toMatchObject({
      disabled: true,
      label: { key: 'import.field.noVariantSlot' },
    });
  });

  it('keeps a column’s current choice in the menu, in words for it', () => {
    const size: ColumnRef = { field: 'option1Value', locale: 'bn', name: 'সাইজ' };
    expect(menu([size]).find((i) => i.value === 'option1Value:bn')).toEqual({
      value: 'option1Value:bn',
      group: 'variants',
      label: { key: 'import.field.variantNamed', params: { name: 'সাইজ' } },
    });
    // Our export's pair of columns keeps the export's words.
    const named = menu([{ field: 'option1Name', locale: 'bn' }, size], 1);
    expect(named.find((i) => i.value === 'option1Value:bn')?.label).toEqual({
      key: 'import.field.exportHeader',
      params: { ref: 'option1Value:bn' },
    });
    const created = menu([{ field: 'attribute', attributeKey: 'material' }], 0, {
      newAttributes: new Set(['material']),
    });
    expect(created.find((i) => i.value === 'attribute:material')?.label).toEqual({
      key: 'import.field.newAttribute',
      params: { name: 'Fabric' },
    });
    expect(refFrom(refValue({ field: 'attribute', attributeKey: 'care', locale: 'en' }))).toEqual({
      field: 'attribute',
      attributeKey: 'care',
      locale: 'en',
    });
    expect(refFrom(NEW_VARIANT)).toBeNull();
  });
});

describe('remembered matchings', () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    } as Storage;
  });

  it('matches a file of the same shape, in the same store, the same way', () => {
    const choices: Choice[] = [{ field: 'title', locale: 'bn' }, null, { field: 'price' }];
    rememberMapping('store-a', 'products', ['Name', 'Notes', 'Dam'], choices);
    expect(recallMapping('store-a', 'products', [' name ', 'NOTES', 'dam'])).toEqual(choices);
    expect(recallMapping('store-b', 'products', ['Name', 'Notes', 'Dam'])).toBeNull();
    expect(recallMapping('store-a', 'customers', ['Name', 'Notes', 'Dam'])).toBeNull();
    expect(recallMapping('store-a', 'products', ['Name', 'Dam'])).toBeNull();
  });

  it('keeps a customer import’s matching, checked by the customer fields', () => {
    const isField = (c: unknown): c is 'name' | 'phone' => c === 'name' || c === 'phone';
    rememberMapping('store-a', 'customers', ['Nam', 'Mobile', 'Date'], ['name', 'phone', null]);
    expect(recallMapping('store-a', 'customers', ['nam', 'mobile', 'date'], isField)).toEqual([
      'name',
      'phone',
      null,
    ]);
    // A product import's matching isn't a customer import's.
    rememberMapping('store-a', 'customers', ['X'], [{ field: 'price' }]);
    expect(recallMapping('store-a', 'customers', ['X'], isField)).toBeNull();
  });

  it('keeps the 20 most recent, and ignores what it can’t trust', () => {
    for (let i = 0; i < 25; i++) rememberMapping('s', 'products', [`h${i}`], [{ field: 'price' }]);
    expect(recallMapping('s', 'products', ['h0'])).toBeNull();
    expect(recallMapping('s', 'products', ['h24'])).toEqual([{ field: 'price' }]);
    localStorage.setItem(
      'mm.import-mappings',
      JSON.stringify({ s: { 'products\u0000x': { choices: [{ field: 'nope' }], at: 1 } } }),
    );
    expect(recallMapping('s', 'products', ['x'])).toBeNull();
    localStorage.setItem('mm.import-mappings', 'not json');
    expect(recallMapping('s', 'products', ['x'])).toBeNull();
  });
});

describe('fixing problems in place', () => {
  const choices: Choice[] = [
    { field: 'title', locale: 'bn' },
    { field: 'images' },
    { field: 'images' },
    { field: 'price' },
  ];
  const rows = [
    ['শাড়ি', '', 'https://x.test/a.jpg', '1o0'],
    ['', '', '', ''],
  ];

  it('finds the file’s cell a problem is about', () => {
    expect(problemCell({ row: 2, column: 'price' }, choices, rows, 2)).toEqual({ row: 0, col: 3 });
    // Of two photo columns, the one with something in it.
    expect(problemCell({ row: 2, column: 'images' }, choices, rows, 2)).toEqual({ row: 0, col: 2 });
    expect(problemCell({ row: 3, column: 'images' }, choices, rows, 2)).toEqual({ row: 1, col: 1 });
    // The whole row, a column the file hasn't got, a row outside the file.
    expect(problemCell({ row: 2, column: '' }, choices, rows, 2)).toBeNull();
    expect(problemCell({ row: 2, column: 'option1Name:bn' }, choices, rows, 2)).toBeNull();
    expect(problemCell({ row: 9, column: 'price' }, choices, rows, 2)).toBeNull();
  });
});

describe('pasted cells', () => {
  it('reads cells copied from a sheet, below any title rows', async () => {
    const text = 'Rina Fashion\t\t\nName\tPrice\tSize\nশাড়ি\t1450/-\t"M, L"\r\nপাঞ্জাবি\t950\t\n';
    const score = (cells: readonly unknown[]) =>
      cells.filter((c) => ['Name', 'Price', 'Size'].includes(String(c))).length;
    const parsed = await parsePasted(text, 'Pasted cells', score);
    expect(parsed).toMatchObject({
      fileName: 'Pasted cells',
      header: ['Name', 'Price', 'Size'],
      rows: [
        ['শাড়ি', '1450/-', 'M, L'],
        ['পাঞ্জাবি', '950', ''],
      ],
      firstRow: 3,
    });
  });

  it('reads comma-separated text too', async () => {
    const parsed = await parsePasted('Name,Price\nশাড়ি,1450', 'Pasted cells');
    expect(parsed.rows).toEqual([['শাড়ি', '1450']]);
  });
});
