// Sheets as sellers keep them (generic-import-plan §2, §4.9), run the way the
// wizard runs them: find the header row, match the columns by themselves,
// then the dry run. Facebook sellers' hand-made sheets (FB) and custom
// stores' exports (C). Real client files join this list as they arrive.
import { describe, expect, it } from 'vitest';
import { mapCustomerHeaders, parseCustomerRow } from '../orders/customer-import';
import { findHeaderRow, fromHeaderRow } from '../spreadsheet';
import { dryRunImport, headerScore, mapRows, matchHeaders } from './import';

function importSheet(table: string[][], defaultLocale: 'bn' | 'en' = 'bn') {
  const { header, rows, firstRow } = fromHeaderRow(
    table,
    findHeaderRow(table, (cells) => headerScore(cells, defaultLocale)),
  );
  const refs = matchHeaders(header, { defaultLocale, rows });
  return dryRunImport(mapRows(rows, refs), { defaultLocale, firstRow });
}

const summary = (result: ReturnType<typeof importSheet>) => ({
  products: result.products.map((p) => [
    p.translations.bn?.title ?? p.translations.en?.title,
    p.variants.map((v) => [v.price, v.compareAtPrice, v.stock]),
  ]),
  errors: result.errors.map((e) => [e.row, e.column, e.key]),
});

describe('sheets sellers keep, matched with no help', () => {
  it('FB1: English headers, one row per product', () => {
    const result = importSheet([
      ['Product Name', 'Price', 'Stock', 'Category', 'Image'],
      ['Cotton Panjabi', '1450', '12', 'Panjabi', 'https://i.ibb.co/x/a.jpg'],
      ['Silk Saree', '3200', '4', 'Saree', 'https://i.ibb.co/x/b.jpg'],
      ['Kids Frock', '650', '20', 'Kids', 'https://i.ibb.co/x/c.jpg'],
    ]);
    expect(summary(result)).toEqual({
      products: [
        ['Cotton Panjabi', [[145_000, null, 12]]],
        ['Silk Saree', [[320_000, null, 4]]],
        ['Kids Frock', [[65_000, null, 20]]],
      ],
      errors: [],
    });
    expect(result.products[0]?.categories).toEqual([['Panjabi']]);
    expect(result.products[0]?.images).toEqual(['https://i.ibb.co/x/a.jpg']);
  });

  it('FB2: Bangla headers and digits', () => {
    const result = importSheet([
      ['পণ্যের নাম', 'দাম', 'স্টক', 'ক্যাটাগরি', 'ছবি'],
      ['সুতি পাঞ্জাবি', '১৪৫০', '১২', 'পাঞ্জাবি', 'https://i.ibb.co/x/a.jpg'],
      ['সিল্ক শাড়ি', '৩২০০', '৪', 'শাড়ি', 'https://i.ibb.co/x/b.jpg'],
    ]);
    expect(summary(result)).toEqual({
      products: [
        ['সুতি পাঞ্জাবি', [[145_000, null, 12]]],
        ['সিল্ক শাড়ি', [[320_000, null, 4]]],
      ],
      errors: [],
    });
  });

  it('FB3: Banglish headers', () => {
    const result = importSheet([
      ['Product', 'Dam', 'Qty', 'Photo'],
      ['Cotton Panjabi', '1450', '12', 'https://i.ibb.co/x/a.jpg'],
      ['Silk Saree', '3200', '4', 'https://i.ibb.co/x/b.jpg'],
    ]);
    expect(summary(result).products).toHaveLength(2);
    expect(result.errors).toEqual([]);
  });

  it('FB6: prices written by hand, with the regular price beside the offer', () => {
    const result = importSheet([
      ['Name', 'Regular Price', 'Offer Price', 'Stock'],
      ['Cotton Panjabi', '1800/-', '1450/-', '12'],
      ['Silk Saree', 'Tk 3,500', 'Tk 3,200', '4'],
      ['Kids Frock', '৮০০ টাকা', '৬৫০ টাকা', '20'],
    ]);
    expect(summary(result)).toEqual({
      products: [
        ['Cotton Panjabi', [[145_000, 180_000, 12]]],
        ['Silk Saree', [[320_000, 350_000, 4]]],
        ['Kids Frock', [[65_000, 80_000, 20]]],
      ],
      errors: [],
    });
  });

  it('FB7: the shop’s name above the header row', () => {
    const result = importSheet([
      ['Rina Fashion House - Product List', '', '', ''],
      ['', '', '', ''],
      ['Name', 'Price', 'Stock', 'Category'],
      ['Cotton Panjabi', '1450', '12', 'Panjabi'],
      ['Silk Saree', '3200', '4', 'Saree'],
    ]);
    expect(summary(result).products.map(([title]) => title)).toEqual([
      'Cotton Panjabi',
      'Silk Saree',
    ]);
    expect(result.errors).toEqual([]);
    // Row numbers are the sheet's: the first product is on row 4.
    expect(result.products[0]?.row).toBe(4);
  });

  it('FB9: photos as Google Drive links, under a header we don’t know', () => {
    const result = importSheet([
      ['Name', 'Price', 'Link'],
      ['Cotton Panjabi', '1450', 'https://drive.google.com/file/d/1AbC/view?usp=sharing'],
      ['Silk Saree', '3200', 'https://drive.google.com/file/d/2DeF/view?usp=sharing'],
    ]);
    expect(result.errors).toEqual([]);
    expect(result.products.map((p) => p.images.length)).toEqual([1, 1]);
  });

  it('FB10: photos in several columns, and a price with no number', () => {
    const result = importSheet([
      ['Name', 'Price', 'Image 1', 'Image 2'],
      ['Cotton Panjabi', '1450', 'https://x.test/a.jpg', 'https://x.test/b.jpg'],
      ['Bridal Lehenga', 'inbox', 'https://x.test/c.jpg', ''],
    ]);
    expect(result.products.map((p) => p.images)).toEqual([
      ['https://x.test/a.jpg', 'https://x.test/b.jpg'],
    ]);
    expect(summary(result).errors).toEqual([[3, 'price', 'notPrice']]);
  });

  it('C1: a custom store’s export, with an empty sale price on some rows', () => {
    const result = importSheet([
      [
        'id',
        'name',
        'description',
        'price',
        'sale_price',
        'quantity',
        'category',
        'image_url',
        'sku',
      ],
      [
        '1',
        'Cotton Panjabi',
        'Soft cotton',
        '1800',
        '1450',
        '12',
        'Panjabi',
        'https://shop.example/a.jpg',
        'PNJ-1',
      ],
      [
        '2',
        'Silk Saree',
        'Pure silk',
        '3500',
        '',
        '4',
        'Saree',
        'https://shop.example/b.jpg',
        'SAR-1',
      ],
      ['3', 'Kids Frock', '', '800', '650', '20', 'Kids', 'https://shop.example/c.jpg', 'FRK-1'],
    ]);
    // "sale_price" is the price and "price" the compare-at price; a row
    // without a sale price sells at its full price.
    expect(summary(result)).toEqual({
      products: [
        ['Cotton Panjabi', [[145_000, 180_000, 12]]],
        ['Silk Saree', [[350_000, null, 4]]],
        ['Kids Frock', [[65_000, 80_000, 20]]],
      ],
      errors: [],
    });
  });

  // Step 2 (generic-import-plan §4.2) brings these in.
  it.todo('FB4: sizes listed in one cell ("M, L, XL")');
  it.todo('FB5: one row per size and colour, the name repeated');
  it.todo('FB8: products without a price, imported as drafts');
  it.todo('C2: variants as rows under a parent ID, "Size: M" cells');
});

describe('customer sheets, matched with no help', () => {
  const customers = (table: string[][]) => {
    const [header = [], ...rows] = table;
    const columns = mapCustomerHeaders(header);
    return rows.map((cells, i) => parseCustomerRow(cells, columns, i + 2));
  };

  it('K3: a custom store’s export with full_name and mobile', () => {
    const results = customers([
      ['id', 'full_name', 'email', 'mobile', 'address', 'city'],
      ['1', 'Rafiq Ahmed', 'rafiq@example.com', '8801712345678', 'House 12 Road 5', 'Dhanmondi'],
      ['2', 'Nasrin Akter', 'nasrin@example.com', '01812345678', 'Mirpur 10', 'Mirpur'],
    ]);
    expect(results.map((r) => [r.customer?.name, r.customer?.phone, r.errors])).toEqual([
      ['Rafiq Ahmed', '+8801712345678', []],
      ['Nasrin Akter', '+8801812345678', []],
    ]);
  });

  it('K4: Bangla and Banglish headers written loosely', () => {
    const header = ['ক্রেতার নাম', 'Mobile No.', 'Delivery_Address', 'থানা', 'জেলা', 'Remarks'];
    expect(mapCustomerHeaders(header)).toEqual({
      name: 0,
      phone: 1,
      address: 2,
      area: 3,
      district: 4,
      note: 5,
    });
  });
});
