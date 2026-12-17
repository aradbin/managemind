import { describe, expect, it } from 'vitest';
import {
  attributeKeyFor,
  chunkProducts,
  columnId,
  directImageUrl,
  dryRunImport,
  exportHeader,
  guessAttributeType,
  HEADER_CONFLICTS,
  headerScore,
  IMPORT_HEADERS,
  IMPORT_MESSAGES,
  importChunk,
  importMessage,
  importMessageKey,
  isImageLink,
  type MappedRow,
  mapRows,
  matchAttributeColumns,
  matchHeader,
  matchHeaders,
  parseBooleanCell,
  parseVariantCell,
  stagedProduct,
  VARIANT_NAME,
} from './import';

describe('headers', () => {
  it('matches the export headers in both languages, with a language suffix', () => {
    expect(matchHeader('Title (bn)')).toEqual({ field: 'title', locale: 'bn' });
    expect(matchHeader('নাম (en)')).toEqual({ field: 'title', locale: 'en' });
    expect(matchHeader('  price ')).toEqual({ field: 'price' });
    expect(matchHeader('দাম')).toEqual({ field: 'price' });
    expect(matchHeader('অপশন১ নাম (bn)')).toEqual({ field: 'option1Name', locale: 'bn' });
    expect(matchHeader('Option1 Name (en)')).toEqual({ field: 'option1Name', locale: 'en' });
    expect(matchHeader('Weight (grams)')).toEqual({ field: 'weightGrams' });
  });

  it('matches attribute columns and Shopify headers', () => {
    expect(matchHeader('Attribute: fabric')).toEqual({
      field: 'attribute',
      attributeKey: 'fabric',
    });
    expect(matchHeader('বৈশিষ্ট্য: origin (bn)')).toEqual({
      field: 'attribute',
      attributeKey: 'origin',
      locale: 'bn',
    });
    expect(matchHeader('Variant SKU')).toEqual({ field: 'sku' });
    expect(matchHeader('Vendor')).toEqual({ field: 'brand' });
    expect(matchHeader('Option1 Name')).toEqual({ field: 'option1Name' });
    expect(matchHeader('Option 2 value (bn)')).toEqual({ field: 'option2Value', locale: 'bn' });
    expect(matchHeader('অপশন ৩ মান (en)')).toEqual({ field: 'option3Value', locale: 'en' });
  });

  it('leaves unknown headers, and a language on a field without one, to the user', () => {
    expect(matchHeader('Colour notes')).toBeNull();
    expect(matchHeader('Price (bn)')).toBeNull();
    expect(matchHeader('Attribute: Bad Key')).toBeNull();
  });

  it('round-trips every export header', () => {
    for (const field of Object.keys(IMPORT_HEADERS) as (keyof typeof IMPORT_HEADERS)[]) {
      for (const lang of ['bn', 'en'] as const) {
        const ref = matchHeader(exportHeader({ field }, lang));
        if (ref?.field !== field) {
          // Localized fields need their suffix; check them with it.
          expect(matchHeader(exportHeader({ field, locale: 'en' }, lang))).toEqual({
            field,
            locale: 'en',
          });
        }
      }
    }
    expect(columnId({ field: 'attribute', attributeKey: 'fabric', locale: 'en' })).toBe(
      'attribute:fabric:en',
    );
  });
});

describe('stored messages', () => {
  it('finds every problem again from its English words, with its values', () => {
    for (const key of Object.keys(IMPORT_MESSAGES) as (keyof typeof IMPORT_MESSAGES)[]) {
      const params = { max: 50, row: 7, key: 'fabric', reason: 'variants_sku_unique' };
      const found = importMessageKey(importMessage(key, params));
      expect(found?.key, key).toBe(key);
    }
    expect(importMessageKey('no attribute with the key fabric')).toEqual({
      key: 'attributeUnknown',
      params: { key: 'fabric' },
    });
    expect(importMessageKey('something else')).toBeNull();
  });
});

describe('variant columns', () => {
  const refs = (headers: string[], rows?: string[][]) =>
    matchHeaders(headers, { defaultLocale: 'bn', ...(rows ? { rows } : {}) }).map(
      (r) => r && columnId(r) + (r.name ? `=${r.name}` : ''),
    );

  it('reads "Size" and "Color" headers as options, in the slots left free', () => {
    expect(refs(['Name', 'Size', 'Colour (en)', 'রং', 'Length'])).toEqual([
      'title:bn',
      'option1Value:bn=Size',
      'option2Value:en=Colour',
      'option3Value:bn=রং',
      null,
    ]);
    expect(refs(['Option1 name', 'Option1 value', 'Size'])).toEqual([
      'option1Name:bn',
      'option1Value:bn',
      'option2Value:bn=Size',
    ]);
    expect(refs(['Variant', 'Product ID'])).toEqual(['variant', 'group']);
  });

  it('guesses unnamed size and colour columns from their values, not numbers', () => {
    const rows = [
      ['ক', 'M, L', 'Red', '12', 'x'],
      ['খ', 'XXL', 'off white', '4', 'y'],
      ['গ', '4Y', 'নীল', '8', 'z'],
    ];
    expect(refs(['Name', '', 'Shade it', 'Qty?', 'Note'], rows)).toEqual([
      'title:bn',
      'option1Value:bn=সাইজ',
      'option2Value:bn=Shade it',
      null,
      null,
    ]);
  });

  it('names an option after its header, only on rows with a value', () => {
    const header = ['Name', 'Size', 'Variant'];
    const mapped = mapRows(
      [
        ['ক', 'M', 'Red'],
        ['খ', '', ''],
      ],
      matchHeaders(header, { defaultLocale: 'en' }),
      header,
    );
    expect(mapped).toEqual([
      {
        'title:en': 'ক',
        'option1Value:en': 'M',
        'option1Name:en': 'Size',
        variant: 'Red',
        [VARIANT_NAME]: 'Variant',
      },
      { 'title:en': 'খ', 'option1Value:en': '', variant: '' },
    ]);
  });

  it('reads "Name: value" variant cells', () => {
    expect(parseVariantCell('Size: M / Color: Red', 'Variant')).toEqual([
      { name: 'Size', value: 'M' },
      { name: 'Color', value: 'Red' },
    ]);
    expect(parseVariantCell('size=M, L; colour = Navy Blue', 'Variant')).toEqual([
      { name: 'size', value: 'M, L' },
      { name: 'colour', value: 'Navy Blue' },
    ]);
    expect(parseVariantCell('XL', 'সাইজ')).toEqual([{ name: 'সাইজ', value: 'XL' }]);
    expect(parseVariantCell('  ', 'Variant')).toEqual([]);
  });

  it('makes one variant per listed value, both languages together, codes left out', () => {
    const rows: MappedRow[] = [
      {
        'title:en': 'Tee',
        'option1Name:en': 'Size',
        'option1Value:en': 'S, M',
        'option1Name:bn': 'সাইজ',
        'option1Value:bn': 'ছোট, মাঝারি',
        variant: 'Color: Red | Blue',
        sku: 'TEE',
        price: '300',
      },
    ];
    const { products, errors, warnings } = dryRunImport(rows, { defaultLocale: 'en' });
    expect(errors).toEqual([]);
    expect(products[0]?.options.map((o) => o.name)).toEqual([
      { en: 'Size', bn: 'সাইজ' },
      { en: 'Color' },
    ]);
    expect(products[0]?.variants.map((v) => [v.values, v.sku])).toEqual([
      [[{ en: 'S', bn: 'ছোট' }, { en: 'Red' }], null],
      [[{ en: 'S', bn: 'ছোট' }, { en: 'Blue' }], null],
      [[{ en: 'M', bn: 'মাঝারি' }, { en: 'Red' }], null],
      [[{ en: 'M', bn: 'মাঝারি' }, { en: 'Blue' }], null],
    ]);
    expect(warnings.map((w) => [w.column, w.key])).toEqual([['sku', 'listedCodes']]);
  });

  it('refuses a fourth option and more variants than a product may have', () => {
    const fourth = dryRunImport(
      [
        {
          'title:en': 'A',
          'option1Value:en': 'a',
          'option1Name:en': 'One',
          variant: 'Two: b / Three: c / Four: d',
          price: '1',
        },
      ],
      { defaultLocale: 'en' },
    );
    expect(fourth.errors.map((e) => [e.column, e.key])).toEqual([['variant', 'tooManyOptions']]);
    const many = Array.from({ length: 101 }, (_, i) => `v${i}`).join(', ');
    const tooMany = dryRunImport([{ 'title:en': 'B', variant: many, price: '1' }], {
      defaultLocale: 'en',
    });
    expect(tooMany.errors.map((e) => e.key)).toEqual(['tooManyVariants']);
  });
});

describe('headers sellers write', () => {
  const bn = { defaultLocale: 'bn' } as const;
  const ids = (headers: string[], rows?: string[][]) =>
    matchHeaders(headers, { defaultLocale: 'bn', ...(rows ? { rows } : {}) }).map((r) =>
      r ? columnId(r) : null,
    );

  it('lists no header for two fields', () => {
    expect(HEADER_CONFLICTS).toEqual([]);
  });

  it('gives a header without a language the store’s language', () => {
    expect(matchHeader('Title', bn)).toEqual({ field: 'title', locale: 'bn' });
    expect(matchHeader('Option1 name', { defaultLocale: 'en' })).toEqual({
      field: 'option1Name',
      locale: 'en',
    });
    expect(matchHeader('Price', bn)).toEqual({ field: 'price' });
    // An explicit language still wins.
    expect(matchHeader('Title (en)', bn)).toEqual({ field: 'title', locale: 'en' });
  });

  it('reads English, Bangla and Banglish names, loosely', () => {
    const cases: [string, string][] = [
      ['Product Name', 'title:bn'],
      ['product_name', 'title:bn'],
      ['PRODUCT-NAME*', 'title:bn'],
      ['Name:', 'title:bn'],
      ['পণ্যের নাম', 'title:bn'],
      ['Ponner nam', 'title:bn'],
      ['Selling Price', 'price'],
      ['Dam', 'price'],
      ['মূল্য', 'price'],
      ['Price (Tk)', 'price'],
      ['দাম (টাকা)', 'price'],
      ['Regular Price', 'compareAtPrice'],
      ['MRP', 'compareAtPrice'],
      ['Buying price', 'costPrice'],
      ['কেনা দাম', 'costPrice'],
      ['Qty', 'stock'],
      ['পরিমাণ', 'stock'],
      ['Poriman', 'stock'],
      ['Catagory', 'categories'],
      ['ক্যাটেগরি', 'categories'],
      ['Photo', 'images'],
      ['Image 1', 'images'],
      ['ছবি ২', 'images'],
      ['Product Code', 'sku'],
      ['Brand Name', 'brand'],
      ['Details', 'description:bn'],
    ];
    for (const [header, id] of cases) {
      const ref = matchHeader(header, bn);
      expect(ref && columnId(ref), header).toBe(id);
    }
  });

  it('reads a language written out: "Name (English)", "Title in Bangla", "নাম (ইংরেজি)"', () => {
    expect(matchHeader('Name (English)', bn)).toEqual({ field: 'title', locale: 'en' });
    expect(matchHeader('Title in Bangla', { defaultLocale: 'en' })).toEqual({
      field: 'title',
      locale: 'bn',
    });
    expect(matchHeader('নাম (ইংরেজি)', bn)).toEqual({ field: 'title', locale: 'en' });
    expect(matchHeader('Description [en]', bn)).toEqual({ field: 'description', locale: 'en' });
  });

  it('leaves headers that would mislead unmatched', () => {
    // A VAT rate, a full link, a yes/no "available" and a weight in kilograms aren't what
    // the fields hold; numbered columns join only for lists.
    for (const header of ['VAT', 'URL', 'Available', 'Weight (kg)', 'Price 2', 'Colour notes'])
      expect(matchHeader(header, bn), header).toBeNull();
  });

  it('takes the offer price as the price beside a full price', () => {
    expect(ids(['Name', 'Price', 'Offer Price'])).toEqual(['title:bn', 'compareAtPrice', 'price']);
    expect(ids(['Name', 'Sale price (Tk)', 'Price'])).toEqual([
      'title:bn',
      'price',
      'compareAtPrice',
    ]);
    // A lone "Regular price" or "MRP" is the price.
    expect(ids(['Name', 'Regular Price'])).toEqual(['title:bn', 'price']);
    expect(ids(['Name', 'MRP', 'Stock'])).toEqual(['title:bn', 'price', 'stock']);
  });

  it('keeps one column per field, except lists, whose columns are joined', () => {
    const headers = ['Name', 'Product Name', 'Image 1', 'Image 2', 'Price'];
    const refs = matchHeaders(headers, { defaultLocale: 'bn' });
    expect(refs.map((r) => r && columnId(r))).toEqual([
      'title:bn',
      null,
      'images',
      'images',
      'price',
    ]);
    const [row] = mapRows(
      [['Panjabi', 'ignored', 'https://x.test/a.jpg', 'https://x.test/b.jpg', '1450']],
      refs,
    );
    expect(row).toEqual({
      'title:bn': 'Panjabi',
      images: 'https://x.test/a.jpg, https://x.test/b.jpg',
      price: '1450',
    });
  });

  it('takes an unnamed column of image links as photos', () => {
    const rows = [
      ['Panjabi', '1450', 'https://drive.google.com/file/d/1AbC/view', 'cotton'],
      ['Saree', '3200', 'https://i.ibb.co/x/b.png, https://i.ibb.co/x/c.png', 'silk'],
      ['Frock', '650', '', ''],
    ];
    expect(ids(['Name', 'Price', 'Link', 'Fabric'], rows)).toEqual([
      'title:bn',
      'price',
      'images',
      null,
    ]);
    expect(isImageLink('https://shop.example/p/cotton-panjabi')).toBe(false);
    expect(isImageLink('https://shop.example/a.JPG?w=600')).toBe(true);
    expect(isImageLink('javascript:alert(1)')).toBe(false);
  });

  it('scores the header row above a title row', () => {
    expect(headerScore(['Rina Fashion House - Product List', '', ''], 'bn')).toBe(0);
    expect(headerScore(['Name', 'Price', 'Stock', 'Category'], 'bn')).toBe(4);
    expect(headerScore(['Cotton Panjabi', '1450', '12', 'Panjabi'], 'bn')).toBe(0);
  });
});

describe('parseBooleanCell', () => {
  it('reads yes and no in both languages', () => {
    expect(parseBooleanCell('Yes')).toBe(true);
    expect(parseBooleanCell('হ্যাঁ')).toBe(true);
    expect(parseBooleanCell('১')).toBe(true);
    expect(parseBooleanCell('না')).toBe(false);
    expect(parseBooleanCell('FALSE')).toBe(false);
    expect(parseBooleanCell(' ')).toBeNull();
    expect(parseBooleanCell('maybe')).toBeUndefined();
  });
});

const shirt: MappedRow[] = [
  {
    handle: 'Cotton-Shirt',
    'title:bn': 'সুতির শার্ট',
    'title:en': 'Cotton shirt',
    'description:en': 'Soft **cotton**\n- Machine wash',
    status: 'active',
    categories: 'Clothing > Shirts',
    tags: 'Summer, eid sale',
    brand: 'Aarong',
    'option1Name:bn': 'সাইজ',
    'option1Name:en': 'Size',
    'option1Value:bn': 'এম',
    'option1Value:en': 'M',
    sku: 'CS-M',
    price: '৳১,২৫০',
    compareAtPrice: '1500',
    stock: '১০',
    images: 'https://img.example.test/a.jpg, https://img.example.test/b.jpg',
    'attribute:fabric': 'Cotton',
    'attribute:care:en': 'Machine wash',
  },
  {
    handle: 'cotton-shirt',
    'title:bn': 'সুতির শার্ট',
    'option1Value:bn': 'এল',
    'option1Value:en': 'L',
    sku: 'CS-L',
    price: '1250.50',
    stock: '',
    trackInventory: 'yes',
  },
];

describe('dryRunImport', () => {
  it('groups rows into a product with variants, in both languages', () => {
    const { products, errors, skippedRows } = dryRunImport(shirt, { defaultLocale: 'bn' });
    expect(errors).toEqual([]);
    expect(skippedRows).toBe(0);
    expect(products).toHaveLength(1);
    const [product] = products;
    expect(product).toMatchObject({
      handle: 'cotton-shirt',
      row: 2,
      status: 'active',
      categories: [['Clothing', 'Shirts']],
      tags: ['summer', 'eid sale'],
      brand: 'Aarong',
      options: [{ name: { bn: 'সাইজ', en: 'Size' } }],
      images: ['https://img.example.test/a.jpg', 'https://img.example.test/b.jpg'],
      attributes: [
        { key: 'fabric', locale: null, values: ['Cotton'] },
        { key: 'care', locale: 'en', values: ['Machine wash'] },
      ],
    });
    expect(product?.translations.bn?.title).toBe('সুতির শার্ট');
    expect(product?.translations.en?.description?.content?.[1]?.type).toBe('bulletList');
    expect(
      product?.variants.map((v) => [v.row, v.sku, v.price, v.stock, v.trackInventory]),
    ).toEqual([
      [2, 'CS-M', 125_000, 10, null],
      [3, 'CS-L', 125_050, null, true],
    ]);
    expect(importChunk.safeParse(products).success).toBe(true);
  });

  it('reports errors per row and leaves the whole product out', () => {
    const rows: MappedRow[] = [
      { ...shirt[0], price: '12x', stock: '-1', trackInventory: 'maybe' },
      { ...shirt[1], 'title:bn': 'অন্য নাম', sku: 'CS-M' },
    ];
    const { products, errors, skippedRows } = dryRunImport(rows, { defaultLocale: 'bn' });
    expect(products).toEqual([]);
    expect(skippedRows).toBe(2);
    expect(errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, 'price', 'invalid'],
      [2, 'stock', 'invalid'],
      [2, 'trackInventory', 'invalid'],
      [3, 'title:bn', 'conflict'],
      [3, 'sku', 'duplicate'],
    ]);
  });

  it('needs a title and option values in the store’s language', () => {
    const rows: MappedRow[] = [
      { handle: 'a', 'title:en': 'Only English', price: '10' },
      {
        handle: 'b',
        'title:bn': 'খ',
        'option1Name:bn': 'রং',
        'option1Value:en': 'Red',
        price: '10',
      },
    ];
    const { errors } = dryRunImport(rows, { defaultLocale: 'bn' });
    expect(errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, 'title:bn', 'required'],
      [3, 'option1Value:bn', 'required'],
    ]);
  });

  it('refuses several rows without options and duplicate combinations', () => {
    const rows: MappedRow[] = [
      { handle: 'x', 'title:en': 'X', price: '10' },
      { handle: 'x', price: '20' },
      {
        handle: 'y',
        'title:en': 'Y',
        'option1Name:en': 'Size',
        'option1Value:en': 'M',
        price: '1',
      },
      { handle: 'y', 'option1Value:en': 'm', price: '1' },
    ];
    const { products, errors } = dryRunImport(rows, { defaultLocale: 'en' });
    expect(products).toEqual([]);
    expect(errors.map((e) => [e.row, e.column, e.message])).toEqual([
      [3, 'handle', 'a product with several rows needs options'],
      [5, 'values', 'duplicate combination'],
    ]);
  });

  it('imports a product without a price as a draft at 0, and says so (D1)', () => {
    const rows: MappedRow[] = [
      { 'title:en': 'Blank', price: '', status: 'active' },
      { 'title:en': 'Inbox', price: 'inbox' },
      { 'title:en': 'Zero', price: '0' },
      { 'title:en': 'Dash', price: '-' },
      { 'title:en': 'Typo', price: '1o0' },
      {
        'title:en': 'Half',
        'option1Name:en': 'Size',
        'option1Value:en': 'M',
        price: '500',
      },
      { 'title:en': 'Half', 'option1Value:en': 'L', price: '' },
    ];
    const { products, errors, warnings } = dryRunImport(rows, {
      defaultLocale: 'en',
      status: 'active',
    });
    expect(
      products.map((p) => [p.translations.en?.title, p.status, p.variants.map((v) => v.price)]),
    ).toEqual([
      ['Blank', 'draft', [0]],
      ['Inbox', 'draft', [0]],
      ['Zero', 'draft', [0]],
      ['Dash', 'draft', [0]],
      ['Half', 'draft', [50_000, 0]],
    ]);
    expect(warnings.map((w) => [w.row, w.column, w.key])).toEqual([
      [2, 'price', 'noPrice'],
      [3, 'price', 'noPrice'],
      [4, 'price', 'noPrice'],
      [5, 'price', 'noPrice'],
      [8, 'price', 'noPrice'],
    ]);
    // Text with digits that isn't a price is a mistake, not a missing price.
    expect(errors.map((e) => [e.row, e.key])).toEqual([[6, 'notPrice']]);
  });

  it('gives new products the chosen status, and the file’s status wins (D2)', () => {
    const rows: MappedRow[] = [
      { 'title:en': 'A', price: '10' },
      { 'title:en': 'B', price: '10', status: 'draft' },
    ];
    const chosen = dryRunImport(rows, { defaultLocale: 'en', status: 'active' }).products;
    expect(chosen.map((p) => [p.status, p.statusGiven])).toEqual([
      ['active', false],
      ['draft', true],
    ]);
    const plain = dryRunImport(rows, { defaultLocale: 'en' }).products;
    expect(plain.map((p) => p.status)).toEqual(['draft', 'draft']);
  });

  it('gives each problem a key for the admin’s own words', () => {
    const rows: MappedRow[] = [
      { handle: 'a', 'title:bn': 'ক', price: '1o0', tags: 'x'.repeat(60) },
      { handle: 'b', 'title:bn': 'খ', price: '10', sku: 'B 1' },
      { handle: 'c', 'title:bn': 'গ', price: '10', sku: 'B-1' },
      { handle: 'd', 'title:bn': 'ঘ', price: '10', sku: 'B-1' },
    ];
    const { errors } = dryRunImport(rows, { defaultLocale: 'bn' });
    expect(errors.map((e) => [e.row, e.column, e.key, e.params])).toEqual([
      [2, 'tags', 'tagLength', { max: 50 }],
      [2, 'price', 'notPrice', undefined],
      [3, 'sku', 'skuCharacters', undefined],
      [5, 'sku', 'skuOnRow', { row: 4 }],
    ]);
    expect(errors[0]?.message).toBe('tags are 1–50 characters');
    expect(errors[3]?.message).toBe('SKU also on row 4');
    for (const e of errors) expect(Object.keys(IMPORT_MESSAGES)).toContain(e.key);
  });

  it('swaps an offer and a full price given the wrong way round, and says so', () => {
    const rows: MappedRow[] = [
      { 'title:bn': 'ক', price: '1800', compareAtPrice: '1450' },
      { 'title:bn': 'খ', price: '500', compareAtPrice: '500' },
      { 'title:bn': 'গ', price: '500', compareAtPrice: '700' },
    ];
    const { products, errors, warnings } = dryRunImport(rows, { defaultLocale: 'bn' });
    expect(errors).toEqual([]);
    expect(products.map((p) => [p.variants[0]?.price, p.variants[0]?.compareAtPrice])).toEqual([
      [145_000, 180_000],
      [50_000, null],
      [50_000, 70_000],
    ]);
    expect(warnings.map((w) => [w.row, w.key, w.code])).toEqual([
      [2, 'pricesSwapped', 'warning'],
      [3, 'compareSameAsPrice', 'warning'],
    ]);
  });

  it('drops the warnings of a product that is left out', () => {
    const rows: MappedRow[] = [
      { 'title:bn': 'ক', price: '1800', compareAtPrice: '1450', stock: 'x' },
    ];
    const { warnings, errors } = dryRunImport(rows, { defaultLocale: 'bn' });
    expect(errors.map((e) => e.key)).toEqual(['notWholeNumber']);
    expect(warnings).toEqual([]);
  });

  it('treats a row without a handle as its own product and skips blank rows', () => {
    const rows: MappedRow[] = [
      { 'title:en': 'A', price: '1' },
      { sku: '  ', price: '' },
      { 'title:en': 'B', price: '2' },
    ];
    const { products, errors } = dryRunImport(rows, { defaultLocale: 'en' });
    expect(errors).toEqual([]);
    expect(products.map((p) => [p.handle, p.row])).toEqual([
      ['row-2', 2],
      ['row-4', 4],
    ]);
  });

  it('without a handle, joins variant rows to the product above by title', () => {
    const rows: MappedRow[] = [
      { 'title:bn': 'শাড়ি', price: '1800', 'option1Name:bn': 'রং', 'option1Value:bn': 'লাল' },
      { 'title:bn': 'শাড়ি', price: '1800', 'option1Value:bn': 'নীল' },
      { price: '1900', 'option1Value:bn': 'সবুজ' },
      { 'title:bn': 'পাঞ্জাবি', price: '950', 'option1Name:bn': 'সাইজ', 'option1Value:bn': 'এম' },
      { 'title:bn': 'শাড়ি', price: '1800', 'option1Value:bn': 'কালো' },
    ];
    const { products, errors } = dryRunImport(rows, { defaultLocale: 'bn' });
    expect(errors).toEqual([]);
    expect(products.map((p) => [p.handle, p.variants.length])).toEqual([
      ['row-2', 4],
      ['row-5', 1],
    ]);
  });

  it('flags rows with the same name and no variants, unless each has its own SKU', () => {
    const rows: MappedRow[] = [
      { 'title:en': 'Panjabi', price: '10' },
      { 'title:en': 'Saree', price: '10' },
      { 'title:en': ' panjabi ', price: '12' },
      { 'title:en': 'Tee', price: '5', sku: 'T-1' },
      { 'title:en': 'Tee', price: '6', sku: 'T-2' },
    ];
    const { products, errors } = dryRunImport(rows, { defaultLocale: 'en' });
    expect(errors.map((e) => [e.row, e.column, e.key, e.params])).toEqual([
      [4, 'title:en', 'sameName', { row: 2 }],
    ]);
    expect(products.map((p) => [p.handle, p.variants[0]?.sku])).toEqual([
      ['row-3', null],
      ['row-5', 'T-1'],
      ['row-6', 'T-2'],
    ]);
  });

  it('groups rows by a product group ID, which never becomes the URL', () => {
    const rows: MappedRow[] = [
      { group: '10', 'title:en': 'Panjabi', variant: 'Size: M', price: '10' },
      { group: '11', 'title:en': 'Saree', price: '20' },
      { group: '10', 'title:en': 'Panjabi', variant: 'Size: L', price: '10' },
    ];
    const { products, errors } = dryRunImport(rows, { defaultLocale: 'en' });
    expect(errors).toEqual([]);
    expect(
      products.map((p) => [p.handle, p.options.map((o) => o.name.en), p.variants.length]),
    ).toEqual([
      ['row-2', ['Size'], 2],
      ['row-3', [], 1],
    ]);
  });

  it('runs 500 products with 3 variants each quickly', () => {
    const rows: MappedRow[] = [];
    for (let p = 0; p < 500; p++) {
      for (const size of ['S', 'M', 'L']) {
        rows.push({
          handle: `p${p}`,
          'title:bn': `পণ্য ${p}`,
          'title:en': `Product ${p}`,
          'option1Name:en': 'Size',
          'option1Name:bn': 'সাইজ',
          'option1Value:en': size,
          'option1Value:bn': size,
          sku: `P${p}-${size}`,
          price: '৳৯৯৯',
          stock: '5',
        });
      }
    }
    // Timed after one warm-up run: the budget is for how the work grows with
    // 500 products, not for module start-up on a CI runner shared with the
    // database suites (a cold first call took 2.1 s there, 0.1 s locally).
    dryRunImport(rows.slice(0, 3), { defaultLocale: 'bn' });
    const started = performance.now();
    const { products, errors } = dryRunImport(rows, { defaultLocale: 'bn' });
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(errors).toEqual([]);
    expect(products).toHaveLength(500);
    expect(chunkProducts(products, 10)).toHaveLength(50);
  });
});

describe('importChunk (server-side check)', () => {
  it('refuses rows the browser would have refused', () => {
    const [product] = dryRunImport(shirt, { defaultLocale: 'bn' }).products;
    const tampered = [
      { ...product, variants: [{ ...product?.variants[0], price: -5 }] },
      { ...product, images: ['javascript:alert(1)'] },
      { ...product, variants: [product?.variants[0], product?.variants[0]] },
    ];
    for (const p of tampered) expect(importChunk.safeParse([p]).success).toBe(false);
    expect(importChunk.safeParse([]).success).toBe(false);
  });
});

describe('attributes from plain columns (generic-import-plan §4.4, F15)', () => {
  const attributes = [
    { key: 'fabric', type: 'choice', name: { en: 'Fabric', bn: 'কাপড়' } },
    { key: 'care', type: 'text', name: { en: 'Care', bn: 'যত্ন' } },
    { key: 'brand', type: 'choice', name: { en: 'Brand', bn: 'ব্র্যান্ড' } },
  ];

  it('matches a column to an attribute by its name in either language, or its key', () => {
    const headers = ['কাপড়', 'Care (en)', 'যত্ন (bn)', 'Fabric', 'Brand name', 'Colour'];
    const refs = [null, null, null, null, null, { field: 'option1Value' as const }];
    expect(matchAttributeColumns(headers, refs, attributes)).toEqual([
      { field: 'attribute', attributeKey: 'fabric' },
      { field: 'attribute', attributeKey: 'care', locale: 'en' },
      { field: 'attribute', attributeKey: 'care', locale: 'bn' },
      // One column per choice attribute; the brand has its own field.
      null,
      null,
      { field: 'option1Value' },
    ]);
  });

  it.each([
    [['হ্যাঁ', 'no', ''], 'boolean'],
    [['1', '0', '1'], 'number'],
    [['০.৫', '1,200', '3'], 'number'],
    [['Eid, Wedding', 'Casual'], 'multi_choice'],
    [['Cotton', 'Silk', 'Cotton', 'Linen'], 'choice'],
    [
      [
        'Hand wash in cold water and dry in the shade, away from the sun',
        'Dry clean only, iron on a low heat',
      ],
      'text',
    ],
    [[], 'choice'],
  ] as const)('guesses the type of %j: %s', (cells, type) => {
    expect(guessAttributeType(cells)).toBe(type);
  });

  it('makes a Latin key for a new attribute, unique among the store’s', () => {
    expect(attributeKeyFor('Fabric type', [])).toBe('fabric_type');
    expect(attributeKeyFor('Fabric (en)', ['fabric'])).toBe('fabric_2');
    expect(attributeKeyFor('কাপড়', [])).toBe('attribute');
    expect(attributeKeyFor('কাপড়', ['attribute', 'attribute_2'])).toBe('attribute_3');
    expect(attributeKeyFor('100% cotton', [])).toBe('a_100_cotton');
    expect(attributeKeyFor('Café', [])).toBe('cafe');
  });
});

describe('photos (generic-import-plan §4.5)', () => {
  const run = (rows: MappedRow[], photos?: string[]) =>
    dryRunImport(rows, { defaultLocale: 'bn', ...(photos ? { photos } : {}) });

  it('makes sharing sites’ links direct, and refuses a folder’s', () => {
    expect(
      directImageUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing'),
    ).toBe('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOp');
    expect(directImageUrl('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp')).toBe(
      'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOp',
    );
    expect(directImageUrl('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp')).toBeNull();
    expect(directImageUrl('https://www.dropbox.com/scl/fi/abc/saree.jpg?rlkey=x&dl=0')).toBe(
      'https://www.dropbox.com/scl/fi/abc/saree.jpg?rlkey=x&raw=1',
    );
    expect(directImageUrl('https://www.dropbox.com/sh/abc/xyz?dl=0')).toBeNull();
    expect(directImageUrl('https://shop.example/a.jpg')).toBe('https://shop.example/a.jpg');
  });

  it('reads links in every row, warns about Facebook’s, and gives each row’s photo to its variant', () => {
    const size = (v: string) => ({ 'option1Name:bn': 'রং', 'option1Value:bn': v });
    const result = run([
      {
        'title:bn': 'শাড়ি',
        price: '100',
        ...size('লাল'),
        images: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view',
      },
      { 'title:bn': 'শাড়ি', price: '100', ...size('নীল'), images: 'www.shop.example/blue.jpg' },
      {
        'title:bn': 'কুর্তি',
        price: '50',
        images: 'https://scontent.fdac1-1.fna.fbcdn.net/v/k.jpg',
      },
      {
        'title:bn': 'পাঞ্জাবি',
        price: '50',
        images: 'https://drive.google.com/drive/folders/1xyzxyzxyz1',
      },
    ]);
    const [saree, kurti] = result.products;
    expect(saree?.images).toEqual([
      'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOp',
      'https://www.shop.example/blue.jpg',
    ]);
    expect(saree?.variants.map((v) => v.image)).toEqual(saree?.images);
    expect(kurti?.variants[0]?.image).toBeNull();
    expect(result.warnings.map((w) => [w.row, w.key])).toEqual([[4, 'facebookLink']]);
    expect(result.errors.map((e) => [e.row, e.column, e.key])).toEqual([
      [5, 'images', 'photoFolderLink'],
    ]);
  });

  it('takes dropped photos by the name in a photo cell, with or without its file type', () => {
    const photos = ['IMG_1023.JPG', 'folder/panjabi-2.png', 'unused.jpg'];
    const result = run(
      [
        { 'title:bn': 'শাড়ি', price: '100', images: 'img_1023' },
        { 'title:bn': 'পাঞ্জাবি', price: '100', images: 'panjabi-2.png, missing.jpg' },
      ],
      photos,
    );
    expect(result.products.map((p) => p.images)).toEqual([['file:IMG_1023.JPG']]);
    expect(result.errors.map((e) => [e.row, e.key, e.params])).toEqual([
      [3, 'photoNotFound', { name: 'missing.jpg' }],
    ]);
    // A product left out uses none of its photos.
    expect(result.unusedPhotos).toEqual(['folder/panjabi-2.png', 'unused.jpg']);
  });

  it('gives a product with no photo cells the photos named after its SKUs, else its name', () => {
    const photos = [
      'PNJ-M.jpg',
      'PNJ-L.jpg',
      'cotton saree (2).jpg',
      'Cotton-Saree.jpg',
      'cotton_saree_3.webp',
      'other.jpg',
    ];
    const size = (v: string, sku: string) => ({
      'option1Name:bn': 'সাইজ',
      'option1Value:bn': v,
      sku,
    });
    const result = run(
      [
        { 'title:bn': 'পাঞ্জাবি', price: '100', ...size('M', 'PNJ-M') },
        { 'title:bn': 'পাঞ্জাবি', price: '100', ...size('L', 'PNJ-L') },
        { 'title:bn': 'Cotton Saree', price: '100' },
        { 'title:bn': 'জামা', price: '100' },
      ],
      photos,
    );
    const [panjabi, saree, jama] = result.products;
    expect(panjabi?.images).toEqual(['file:PNJ-M.jpg', 'file:PNJ-L.jpg']);
    expect(panjabi?.variants.map((v) => v.image)).toEqual(['file:PNJ-M.jpg', 'file:PNJ-L.jpg']);
    expect(saree?.images).toEqual([
      'file:Cotton-Saree.jpg',
      'file:cotton saree (2).jpg',
      'file:cotton_saree_3.webp',
    ]);
    expect(jama?.images).toEqual([]);
    expect(result.unusedPhotos).toEqual(['other.jpg']);
  });

  it('sends the server only links and uploaded photos', () => {
    const product = run([{ 'title:bn': 'শাড়ি', price: '100' }]).products[0];
    const id = '01a28345-4267-737f-b46c-9adca69e0024';
    expect(stagedProduct.safeParse({ ...product, images: [`media:${id}`] }).success).toBe(true);
    expect(stagedProduct.safeParse({ ...product, images: ['file:a.jpg'] }).success).toBe(false);
    expect(stagedProduct.safeParse({ ...product, images: ['media:nope'] }).success).toBe(false);
  });
});
