// Spreadsheet import and export columns (phase-2-plan §3.7). The browser
// maps headers, parses cells and groups rows into products (the dry run); the
// server validates each staged chunk again with `importChunk`, because the
// dry run is for the user, not a trust boundary.
//
// The format follows Shopify's: one row per variant, rows of a product share
// a handle, and product fields come from the product's first row.
import { z } from 'zod';
import { parseInteger, toLatinDigits } from '../digits';
import { parseAmount } from '../money';
import { richTextFromMarkdown } from '../rich-text';
import { HEADER_ALIASES, OFFER_PRICE_ALIASES } from './import-headers';
import { CATALOG_LIMITS as L } from './limits';
import { richTextDoc } from './rich-text-schema';
import {
  attributeKey,
  barcode,
  catalogSlug,
  cleanString,
  LOCALE_VALUES,
  locale,
  type ProductStatus,
  perLocale,
  price,
  productStatus,
  sku,
  tags,
} from './schemas';
import { cleanText, headerText, normalizeKey, normalizeTag } from './text';

type Locale = (typeof LOCALE_VALUES)[number];

// ---- Columns ------------------------------------------------------------------

export const IMPORT_FIELDS = [
  'handle',
  'title',
  'slug',
  'description',
  'seoTitle',
  'seoDescription',
  'status',
  'categories',
  'tags',
  'brand',
  'vatCategory',
  'option1Name',
  'option1Value',
  'option2Name',
  'option2Value',
  'option3Name',
  'option3Value',
  'sku',
  'barcode',
  'price',
  'compareAtPrice',
  'costPrice',
  'weightGrams',
  'stock',
  'trackInventory',
  'allowBackorder',
  'lowStockThreshold',
  'images',
  'variantImage',
  'attribute',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** Fields with one column per language, e.g. "Title (bn)" and "Title (en)". */
const LOCALIZED = new Set<ImportField>([
  'title',
  'slug',
  'description',
  'seoTitle',
  'seoDescription',
  'option1Name',
  'option1Value',
  'option2Name',
  'option2Value',
  'option3Name',
  'option3Value',
]);
export const isLocalizedField = (field: ImportField): boolean => LOCALIZED.has(field);

/** The export's headers, in English and Bangla. Both are recognized on import. */
export const IMPORT_HEADERS: Record<
  Exclude<ImportField, 'attribute'>,
  { en: string; bn: string }
> = {
  handle: { en: 'Handle', bn: 'হ্যান্ডেল' },
  title: { en: 'Title', bn: 'নাম' },
  slug: { en: 'URL slug', bn: 'ইউআরএল' },
  description: { en: 'Description', bn: 'বিবরণ' },
  seoTitle: { en: 'SEO title', bn: 'এসইও শিরোনাম' },
  seoDescription: { en: 'SEO description', bn: 'এসইও বিবরণ' },
  status: { en: 'Status', bn: 'অবস্থা' },
  categories: { en: 'Categories', bn: 'ক্যাটাগরি' },
  tags: { en: 'Tags', bn: 'ট্যাগ' },
  brand: { en: 'Brand', bn: 'ব্র্যান্ড' },
  vatCategory: { en: 'VAT category', bn: 'ভ্যাট ক্যাটাগরি' },
  option1Name: { en: 'Option1 name', bn: 'অপশন১ নাম' },
  option1Value: { en: 'Option1 value', bn: 'অপশন১ মান' },
  option2Name: { en: 'Option2 name', bn: 'অপশন২ নাম' },
  option2Value: { en: 'Option2 value', bn: 'অপশন২ মান' },
  option3Name: { en: 'Option3 name', bn: 'অপশন৩ নাম' },
  option3Value: { en: 'Option3 value', bn: 'অপশন৩ মান' },
  sku: { en: 'SKU', bn: 'এসকেইউ' },
  barcode: { en: 'Barcode', bn: 'বারকোড' },
  price: { en: 'Price', bn: 'দাম' },
  compareAtPrice: { en: 'Compare-at price', bn: 'আগের দাম' },
  costPrice: { en: 'Cost price', bn: 'ক্রয়মূল্য' },
  weightGrams: { en: 'Weight (grams)', bn: 'ওজন (গ্রাম)' },
  stock: { en: 'Stock', bn: 'স্টক' },
  trackInventory: { en: 'Track stock', bn: 'স্টক হিসাব' },
  allowBackorder: { en: 'Sell when out of stock', bn: 'স্টক শেষেও বিক্রি' },
  lowStockThreshold: { en: 'Low stock alert', bn: 'কম স্টকের সতর্কতা' },
  images: { en: 'Image URLs', bn: 'ছবির লিংক' },
  variantImage: { en: 'Variant image URL', bn: 'ভ্যারিয়েন্টের ছবির লিংক' },
};

/** A mapped column: which field, and which language or attribute it carries. */
export interface ColumnRef {
  field: ImportField;
  locale?: Locale;
  /** For `attribute` columns: the attribute's key. */
  attributeKey?: string;
}

export const columnId = (ref: ColumnRef): string =>
  [ref.field, ref.attributeKey, ref.locale].filter(Boolean).join(':');

/**
 * Fields a file may spread over several columns ("Image 1", "Image 2"):
 * their cells are joined into one list.
 */
export const LIST_FIELDS: ReadonlySet<ImportField> = new Set(['images', 'tags', 'categories']);

/** A header as matched (`headerText`), with "Option 1" read as "Option1". */
const headerKey = (header: string) =>
  headerText(header)
    // "Option 1 name" as well as Shopify's "Option1 Name".
    .replace(/(option|অপশন) ([123])/g, '$1$2');

/** Every recognized header, by its key; the first field listed for a key wins. */
const HEADER_INDEX = new Map<string, ImportField>();
/** Keys listed for two fields: none, checked by a test. */
export const HEADER_CONFLICTS: string[] = [];
{
  const add = (name: string, field: ImportField) => {
    const key = headerKey(name);
    const known = HEADER_INDEX.get(key);
    if (known && known !== field) HEADER_CONFLICTS.push(`${key}: ${known}, ${field}`);
    else HEADER_INDEX.set(key, field);
  };
  for (const [field, h] of Object.entries(IMPORT_HEADERS)) {
    add(h.en, field as ImportField);
    add(h.bn, field as ImportField);
  }
  for (const [field, names] of Object.entries(HEADER_ALIASES)) {
    for (const name of names) add(name, field as ImportField);
  }
}
const OFFER_PRICE_KEYS = new Set<string>(OFFER_PRICE_ALIASES.map(headerKey));

const ATTRIBUTE_PREFIX = /^(?:attribute|বৈশিষ্ট্য)\s*:\s*/iu;

/** Language names a header may end with: "Title (bn)", "Name (Bangla)", "Title in English". */
const LANGUAGE_WORDS = new Map<string, Locale>(
  (
    [
      ['bn', 'bn'],
      ['bangla', 'bn'],
      ['bengali', 'bn'],
      ['বাংলা', 'bn'],
      ['বাংলায়', 'bn'],
      ['en', 'en'],
      ['english', 'en'],
      ['ইংরেজি', 'en'],
      ['ইংরেজিতে', 'en'],
      ['ইংলিশ', 'en'],
    ] as const
  ).map(([word, lang]) => [word.normalize('NFC'), lang]),
);
const languageAlternatives = [...LANGUAGE_WORDS.keys()].join('|');
const LANGUAGE_SUFFIX = new RegExp(
  `\\s*(?:[([]\\s*(${languageAlternatives})\\s*[)\\]]|\\s+in\\s+(bangla|bengali|english))$`,
  'iu',
);
/** "Price (Tk)", "দাম (টাকা)": a currency in brackets says nothing about the column. */
const CURRENCY_SUFFIX = /\s*\(\s*(?:tk|taka|bdt|৳|টাকা)\s*\)$/u;

function fieldOf(text: string): ImportField | undefined {
  const key = headerKey(text);
  const direct = HEADER_INDEX.get(key);
  if (direct) return direct;
  const plain = key.replace(CURRENCY_SUFFIX, '').trim();
  if (plain !== key) {
    const field = HEADER_INDEX.get(plain);
    if (field) return field;
  }
  // "Image 1", "Photo 2", "ছবি ৩": one of several columns of a list field.
  const numbered = /^(.*\D)\s*\d{1,2}$/u.exec(plain);
  if (numbered?.[1]) {
    const field = HEADER_INDEX.get(numbered[1].trim());
    if (field && LIST_FIELDS.has(field)) return field;
  }
  return undefined;
}

/**
 * Recognizes a header in English, Bangla or Banglish, as our export writes
 * it or as sellers do ("Product Name", "পণ্যের নাম", "dam"), with an
 * optional language suffix: "Title (bn)", "নাম (en)", "Name (Bangla)",
 * "Attribute: fabric (en)". A field with one column per language and no
 * suffix gets `defaultLocale` when it's given (the store's language).
 * Unknown headers return null, and the wizard asks the user to map them.
 */
export function matchHeader(
  header: string,
  options: { defaultLocale?: Locale } = {},
): ColumnRef | null {
  let text = cleanText(header);
  let lang: Locale | undefined;
  const suffix = LANGUAGE_SUFFIX.exec(text);
  if (suffix) {
    lang = LANGUAGE_WORDS.get((suffix[1] ?? suffix[2] ?? '').toLowerCase());
    text = text.slice(0, suffix.index);
  }
  const attr = ATTRIBUTE_PREFIX.exec(text);
  if (attr) {
    const key = attributeKey.safeParse(text.slice(attr[0].length).toLowerCase());
    if (!key.success) return null;
    return lang
      ? { field: 'attribute', attributeKey: key.data, locale: lang }
      : { field: 'attribute', attributeKey: key.data };
  }
  const field = fieldOf(text);
  if (!field) return null;
  if (!isLocalizedField(field)) return lang ? null : { field };
  const locale = lang ?? options.defaultLocale;
  return locale ? { field, locale } : { field };
}

/** How many of a row's cells are headers we know: finds the header row below title rows. */
export const headerScore = (cells: readonly unknown[], defaultLocale: Locale): number =>
  cells.filter((cell) => matchHeader(String(cell ?? ''), { defaultLocale })).length;

const IMAGE_HOSTS =
  /(^|\.)(drive\.google\.com|googleusercontent\.com|dropbox\.com|dropboxusercontent\.com|ibb\.co|imgur\.com|fbcdn\.net|cloudinary\.com|imagekit\.io|postimg\.cc|imgbb\.com)$/i;
const IMAGE_PATH = /\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i;

/** A link that is very likely an image: by its file type or its image host. */
export function isImageLink(text: string): boolean {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    return IMAGE_PATH.test(url.pathname) || IMAGE_HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}

/** A column whose filled cells (the first 30) are image links, one or several per cell. */
function isImageColumn(rows: readonly (readonly unknown[])[], i: number): boolean {
  const cells: string[] = [];
  for (const row of rows) {
    const cell = String(row[i] ?? '').trim();
    if (cell) cells.push(cell);
    if (cells.length >= 30) break;
  }
  if (!cells.length) return false;
  const links = cells.filter((cell) => splitList(cell).every(isImageLink)).length;
  return links / cells.length >= 0.8;
}

/**
 * The wizard's first matching of a file's columns: `matchHeader` for each,
 * then what the headers alone can't settle.
 *
 * - A column the headers don't name whose cells are image links is photos.
 * - With two price columns, the offer price ("Offer price", "Sale price")
 *   is the price and the other the compare-at price; a lone compare-at
 *   column ("Regular price", "MRP") is the price.
 * - One column per field: a later column for the same field is left
 *   unmatched, except for list fields (photos, tags, categories), whose
 *   columns are joined.
 */
export function matchHeaders(
  headers: readonly string[],
  options: { defaultLocale: Locale; rows?: readonly (readonly unknown[])[] },
): (ColumnRef | null)[] {
  const refs = headers.map((h) => matchHeader(h, options));
  const { rows } = options;
  if (rows) {
    refs.forEach((ref, i) => {
      if (!ref && isImageColumn(rows, i)) refs[i] = { field: 'images' };
    });
  }
  const priceColumns = refs.flatMap((r, i) => (r?.field === 'price' ? [i] : []));
  if (priceColumns.length > 1 && !refs.some((r) => r?.field === 'compareAtPrice')) {
    const isOffer = (i: number) => {
      const key = headerKey(cleanText(headers[i] ?? ''));
      return OFFER_PRICE_KEYS.has(key) || OFFER_PRICE_KEYS.has(key.replace(CURRENCY_SUFFIX, ''));
    };
    const offer = priceColumns.find(isOffer);
    const full = priceColumns.find((i) => !isOffer(i));
    if (offer !== undefined && full !== undefined) refs[full] = { field: 'compareAtPrice' };
  }
  if (!refs.some((r) => r?.field === 'price')) {
    const i = refs.findIndex((r) => r?.field === 'compareAtPrice');
    if (i >= 0) refs[i] = { field: 'price' };
  }
  const taken = new Set<string>();
  return refs.map((ref) => {
    if (!ref) return null;
    if (LIST_FIELDS.has(ref.field)) return ref;
    const id = columnId(ref);
    if (taken.has(id)) return null;
    taken.add(id);
    return ref;
  });
}

/**
 * A file's rows as the dry run reads them: the cell text under each mapped
 * column's ID. Several columns of a list field are joined with commas; for
 * any other field, a later filled cell wins.
 */
export function mapRows(
  rows: readonly (readonly unknown[])[],
  refs: readonly (ColumnRef | null)[],
): MappedRow[] {
  return rows.map((row) => {
    const out: Record<string, string> = {};
    refs.forEach((ref, i) => {
      if (!ref) return;
      const id = columnId(ref);
      const value = String(row[i] ?? '');
      const before = out[id];
      if (before?.trim() && !value.trim()) return;
      out[id] = before?.trim() && LIST_FIELDS.has(ref.field) ? `${before}, ${value}` : value;
    });
    return out;
  });
}

/** The export header of a column, in the user's language. */
export function exportHeader(ref: ColumnRef, lang: Locale): string {
  const base =
    ref.field === 'attribute'
      ? `${lang === 'bn' ? 'বৈশিষ্ট্য' : 'Attribute'}: ${ref.attributeKey}`
      : IMPORT_HEADERS[ref.field][lang];
  return ref.locale ? `${base} (${ref.locale})` : base;
}

// ---- Staged products: what the server validates --------------------------------

const url = z
  .string()
  .trim()
  .max(2048)
  .refine((u) => {
    try {
      const parsed = new URL(u);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'must be an http(s) link');

const row = z.int().min(1);

export const importVariant = z.object({
  row,
  /** One label per option, in option order. */
  values: z.array(perLocale(cleanString(L.nameLength))).max(L.optionsPerProduct),
  sku: sku.nullable(),
  barcode: barcode.nullable(),
  price,
  compareAtPrice: price.nullable(),
  costPrice: price.nullable(),
  weightGrams: z.int().min(0).max(1_000_000).nullable(),
  trackInventory: z.boolean().nullable(),
  allowBackorder: z.boolean().nullable(),
  lowStockThreshold: z.int().min(0).max(L.maxStock).nullable(),
  /** The new on-hand count at the default location; null leaves stock alone. */
  stock: z.int().min(0).max(L.maxStock).nullable(),
  image: url.nullable(),
});
export type ImportVariant = z.infer<typeof importVariant>;

export const importProduct = z
  .object({
    handle: z.string().trim().min(1).max(L.slugLength),
    row,
    status: productStatus,
    translations: perLocale(
      z.object({
        title: cleanString(L.titleLength),
        slug: catalogSlug.nullable(),
        description: richTextDoc.nullable(),
        seoTitle: cleanString(L.seoTitleLength).nullable(),
        seoDescription: cleanString(L.seoDescriptionLength).nullable(),
      }),
    ),
    /** Category paths by name, root first: [["Clothing", "Saree"]]. */
    categories: z.array(z.array(cleanString(L.nameLength)).min(1).max(L.categoryDepth)).max(20),
    tags,
    brand: cleanString(L.nameLength).nullable(),
    vatCategory: z
      .string()
      .regex(/^[a-z][a-z0-9_]{0,31}$/)
      .nullable(),
    options: z
      .array(z.object({ name: perLocale(cleanString(L.nameLength)) }))
      .max(L.optionsPerProduct),
    variants: z.array(importVariant).min(1).max(L.variantsPerProduct),
    images: z.array(url).max(L.imagesPerProduct),
    /** Raw cell values; the server types them by each attribute's type. */
    attributes: z
      .array(
        z.object({
          key: attributeKey,
          locale: locale.nullable(),
          values: z.array(cleanString(1_000)).max(L.valuesPerAttribute),
        }),
      )
      .max(L.attributesPerStore * 2),
  })
  .superRefine((product, ctx) => {
    const combos = new Set<string>();
    const skus = new Set<string>();
    product.variants.forEach((v, i) => {
      if (v.values.length !== product.options.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants', i, 'values'],
          message: 'one value per option',
        });
      }
      // Labels in the first language present (every row has the store's language).
      const key = v.values
        .map((value) => normalizeKey(LOCALE_VALUES.map((l) => value[l]).find(Boolean) ?? ''))
        .join('\u0000');
      if (combos.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants', i, 'values'],
          message: 'duplicate combination',
        });
      }
      combos.add(key);
      if (v.sku) {
        if (skus.has(v.sku.toLowerCase())) {
          ctx.addIssue({ code: 'custom', path: ['variants', i, 'sku'], message: 'duplicate SKU' });
        }
        skus.add(v.sku.toLowerCase());
      }
      if (v.compareAtPrice !== null && v.compareAtPrice <= v.price) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants', i, 'compareAtPrice'],
          message: 'must be above the price',
        });
      }
    });
  });
export type ImportProduct = z.infer<typeof importProduct>;

/** One staged chunk: whole products only, so a chunk never needs another's rows. */
export const importChunk = z.array(importProduct).min(1).max(100);

// ---- Cells and rows: the browser's dry run --------------------------------------

export type ImportErrorCode =
  | 'required'
  | 'invalid'
  | 'duplicate'
  | 'conflict'
  | 'too_many'
  | 'warning';

/**
 * Every problem the dry run reports, in English with its placeholders. The
 * admin shows each one from its own messages (`importProblem.<key>`), in
 * the user's language; these strings are the fallback and the API's.
 */
export const IMPORT_MESSAGES = {
  titleForLanguage: 'a title is needed for this language',
  titleRequired: 'a title in the store’s language is needed',
  statusWords: 'draft, active or archived',
  tagLength: 'tags are 1–{max} characters',
  tooManyTags: 'at most {max} tags',
  tooManyImages: 'at most {max} images',
  optionNameRequired: 'an option name in the store’s language is needed',
  optionValueRequired: 'an option value in the store’s language is needed',
  needsOptions: 'a product with several rows needs options',
  tooManyVariants: 'at most {max} variants per product',
  priceRequired: 'a price is needed',
  notPrice: 'not a price',
  notWholeNumber: 'not a whole number',
  yesNo: 'yes or no',
  skuCharacters: 'letters, digits and . _ - / #',
  barcodeCharacters: 'letters, digits and hyphens',
  skuOnRow: 'SKU also on row {row}',
  differsFromFirstRow: 'differs from the product’s first row',
  oneValuePerOption: 'one value per option',
  duplicateCombination: 'duplicate combination',
  duplicateSku: 'duplicate SKU',
  compareAbovePrice: 'must be above the price',
  imageLink: 'must be an http(s) link',
  tooLong: 'at most {max} characters',
  invalid: 'not valid',
  pricesSwapped: 'the compare-at price was below the price, so the two were swapped',
  compareSameAsPrice: 'the compare-at price is the same as the price, so it is left out',
} as const;
export type ImportMessageKey = keyof typeof IMPORT_MESSAGES;

const fill = (text: string, params: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (all, name: string) => String(params[name] ?? all));

/** The key of a message the product schema's own checks give (`importProduct`). */
const SCHEMA_MESSAGE_KEYS = new Map<string, ImportMessageKey>(
  (
    [
      'oneValuePerOption',
      'duplicateCombination',
      'duplicateSku',
      'compareAbovePrice',
      'imageLink',
    ] as const
  ).map((key) => [IMPORT_MESSAGES[key], key]),
);

export interface ImportRowError {
  /** The spreadsheet row, 1-based, counting the header row. */
  row: number;
  /** The column's ID (see `columnId`), or '' for the whole row. */
  column: string;
  code: ImportErrorCode;
  /** Which problem, for the admin's own wording; `message` is the English. */
  key: ImportMessageKey;
  params?: Record<string, string | number>;
  message: string;
}

const problem = (
  row: number,
  column: string,
  code: ImportErrorCode,
  key: ImportMessageKey,
  params?: Record<string, string | number>,
): ImportRowError => ({
  row,
  column,
  code,
  key,
  ...(params ? { params } : {}),
  message: fill(IMPORT_MESSAGES[key], params),
});

const TRUE = new Set(['yes', 'y', 'true', '1', 'হ্যাঁ', 'হ্যা', 'হাঁ']);
const FALSE = new Set(['no', 'n', 'false', '0', 'না']);

/** "yes", "হ্যাঁ", "TRUE", "1" -> true; "" -> null; anything else -> undefined (an error). */
export function parseBooleanCell(cell: string): boolean | null | undefined {
  const text = toLatinDigits(normalizeKey(cell));
  if (!text) return null;
  if (TRUE.has(text)) return true;
  if (FALSE.has(text)) return false;
  return undefined;
}

const STATUS_WORDS: Record<string, ProductStatus> = {
  draft: 'draft',
  active: 'active',
  archived: 'archived',
  খসড়া: 'draft',
  সক্রিয়: 'active',
  আর্কাইভ: 'archived',
};

/** Comma-separated values, trimmed, empty ones dropped. */
export const splitList = (cell: string): string[] =>
  cell.split(/[,،]/u).map(cleanText).filter(Boolean);

/** A row as read from the file: the cell text under each mapped column's ID. */
export type MappedRow = Readonly<Record<string, string | undefined>>;

export interface DryRunResult {
  products: ImportProduct[];
  errors: ImportRowError[];
  /** What the dry run changed or left out, in products that are imported. */
  warnings: ImportRowError[];
  /** Rows that belong to a product with errors; nothing of theirs is imported. */
  skippedRows: number;
}

/**
 * Groups mapped rows into products and checks every cell: the import's dry
 * run. `firstRow` is the spreadsheet row of rows[0] (2 when row 1 is the
 * header). A product with any error is left out whole, so a half-imported
 * product never appears.
 */
export function dryRunImport(
  rows: readonly MappedRow[],
  options: { defaultLocale: Locale; firstRow?: number },
): DryRunResult {
  const firstRow = options.firstRow ?? 2;
  const errors: ImportRowError[] = [];
  const warnings: ImportRowError[] = [];
  const groups = new Map<string, { rows: { n: number; cells: MappedRow }[] }>();

  // Without a handle, a row with option values continues the product above
  // when its title is blank or the same: sheets made by hand rarely have a
  // handle column. Otherwise the row is a product of its own.
  const titleColumn = columnId({ field: 'title', locale: options.defaultLocale });
  let previous: { key: string; title: string } | null = null;
  rows.forEach((cells, i) => {
    const n = firstRow + i;
    if (Object.values(cells).every((v) => !v?.trim())) return; // blank row
    const handle = cleanText(cells.handle ?? '').toLowerCase();
    const title = cleanText(cells[titleColumn] ?? '');
    const hasOptionValue = Object.entries(cells).some(
      ([column, value]) => /^option[123]Value:/.test(column) && value?.trim(),
    );
    const continues = !handle && previous && hasOptionValue && (!title || title === previous.title);
    const key = handle || (continues && previous ? previous.key : `row-${n}`);
    previous = handle ? null : { key, title: continues && previous ? previous.title : title };
    const group = groups.get(key) ?? { rows: [] };
    group.rows.push({ n, cells });
    groups.set(key, group);
  });

  const products: ImportProduct[] = [];
  const skusInFile = new Map<string, number>();
  let skippedRows = 0;

  for (const [handle, group] of groups) {
    const before = errors.length;
    const warned = warnings.length;
    const product = buildProduct(handle, group.rows, options.defaultLocale, errors, warnings);
    for (const v of product?.variants ?? []) {
      if (!v.sku) continue;
      const seen = skusInFile.get(v.sku.toLowerCase());
      if (seen !== undefined) {
        errors.push(problem(v.row, 'sku', 'duplicate', 'skuOnRow', { row: seen }));
      } else {
        skusInFile.set(v.sku.toLowerCase(), v.row);
      }
    }
    if (product && errors.length === before) {
      const checked = importProduct.safeParse(product);
      if (checked.success) {
        products.push(checked.data);
        continue;
      }
      for (const issue of checked.error.issues) {
        const [first, index, field] = issue.path;
        const variant = first === 'variants' ? product.variants[Number(index)] : undefined;
        const column =
          first === 'translations' && typeof field === 'string'
            ? `${field}:${String(index)}`
            : variant && typeof field === 'string'
              ? field
              : String(first ?? '');
        const row = variant?.row ?? product.row;
        const known = SCHEMA_MESSAGE_KEYS.get(issue.message);
        if (known) errors.push(problem(row, column, 'invalid', known));
        else if (issue.code === 'too_big' && issue.origin === 'string')
          errors.push(problem(row, column, 'invalid', 'tooLong', { max: Number(issue.maximum) }));
        // Anything else keeps the schema's own English words.
        else errors.push({ ...problem(row, column, 'invalid', 'invalid'), message: issue.message });
      }
    }
    // A product left out has nothing to warn about.
    warnings.splice(warned);
    skippedRows += group.rows.length;
  }
  const byRow = (a: ImportRowError, b: ImportRowError) => a.row - b.row;
  return { products, errors: errors.sort(byRow), warnings: warnings.sort(byRow), skippedRows };
}

function buildProduct(
  handle: string,
  rows: { n: number; cells: MappedRow }[],
  defaultLocale: Locale,
  errors: ImportRowError[],
  warnings: ImportRowError[],
): ImportProduct | null {
  const first = rows[0];
  if (!first) return null;
  const error = (
    row: number,
    column: string,
    code: ImportErrorCode,
    key: ImportMessageKey,
    params?: Record<string, string | number>,
  ) => errors.push(problem(row, column, code, key, params));

  /** A product-level cell: from the first row; later rows must leave it empty or repeat it. */
  const productCell = (column: string): string => {
    const value = cleanText(first.cells[column] ?? '');
    for (const { n, cells } of rows.slice(1)) {
      const other = cleanText(cells[column] ?? '');
      if (other && other !== value) error(n, column, 'conflict', 'differsFromFirstRow');
    }
    return value;
  };

  const translations: ImportProduct['translations'] = {};
  for (const lang of LOCALE_VALUES) {
    const title = productCell(columnId({ field: 'title', locale: lang }));
    const slug = productCell(columnId({ field: 'slug', locale: lang }));
    const description = first.cells[columnId({ field: 'description', locale: lang })]?.trim() ?? '';
    const seoTitle = productCell(columnId({ field: 'seoTitle', locale: lang }));
    const seoDescription = productCell(columnId({ field: 'seoDescription', locale: lang }));
    if (!title) {
      if (slug || description || seoTitle || seoDescription) {
        error(first.n, columnId({ field: 'title', locale: lang }), 'required', 'titleForLanguage');
      }
      continue;
    }
    translations[lang] = {
      title,
      slug: slug || null,
      description: description ? richTextFromMarkdown(description) : null,
      seoTitle: seoTitle || null,
      seoDescription: seoDescription || null,
    };
  }
  if (!translations[defaultLocale]) {
    error(
      first.n,
      columnId({ field: 'title', locale: defaultLocale }),
      'required',
      'titleRequired',
    );
  }

  const statusCell = productCell('status');
  const status = statusCell ? STATUS_WORDS[normalizeKey(statusCell)] : 'draft';
  if (!status) error(first.n, 'status', 'invalid', 'statusWords');

  const categories = splitList(productCell('categories')).map((path) =>
    path.split('>').map(cleanText).filter(Boolean),
  );
  const tagList: string[] = [];
  for (const raw of splitList(productCell('tags'))) {
    const tag = normalizeTag(raw);
    if (tag === null) error(first.n, 'tags', 'invalid', 'tagLength', { max: L.tagLength });
    else if (!tagList.includes(tag)) tagList.push(tag);
  }
  if (tagList.length > L.tagsPerProduct) {
    error(first.n, 'tags', 'too_many', 'tooManyTags', { max: L.tagsPerProduct });
  }

  const images = splitList(productCell('images'));
  if (images.length > L.imagesPerProduct) {
    error(first.n, 'images', 'too_many', 'tooManyImages', { max: L.imagesPerProduct });
  }

  // Options: names from the first row; each row gives its values.
  const optionCount = [1, 2, 3].filter((i) =>
    LOCALE_VALUES.some((lang) => cleanText(first.cells[`option${i}Name:${lang}`] ?? '')),
  ).length;
  const options: ImportProduct['options'] = [];
  for (let i = 1; i <= optionCount; i++) {
    const name: Partial<Record<Locale, string>> = {};
    for (const lang of LOCALE_VALUES) {
      const value = productCell(`option${i}Name:${lang}`);
      if (value) name[lang] = value;
    }
    if (!name[defaultLocale]) {
      error(first.n, `option${i}Name:${defaultLocale}`, 'required', 'optionNameRequired');
    }
    options.push({ name });
  }
  if (optionCount === 0 && rows.length > 1) {
    for (const { n } of rows.slice(1)) {
      error(n, 'handle', 'conflict', 'needsOptions');
    }
  }
  if (rows.length > L.variantsPerProduct) {
    error(first.n, 'handle', 'too_many', 'tooManyVariants', { max: L.variantsPerProduct });
  }

  const variants: ImportVariant[] = [];
  for (const { n, cells } of rows) {
    const cell = (column: string) => cleanText(cells[column] ?? '');
    const values: Partial<Record<Locale, string>>[] = [];
    for (let i = 1; i <= optionCount; i++) {
      const value: Partial<Record<Locale, string>> = {};
      for (const lang of LOCALE_VALUES) {
        const label = cell(`option${i}Value:${lang}`);
        if (label) value[lang] = label;
      }
      if (!value[defaultLocale]) {
        error(n, `option${i}Value:${defaultLocale}`, 'required', 'optionValueRequired');
      }
      values.push(value);
    }
    const amount = (column: string): number | null => {
      const text = cell(column);
      if (!text) return null;
      const value = parseAmount(text);
      if (value === null || value < 0 || value > L.maxPrice) {
        error(n, column, 'invalid', 'notPrice');
        return null;
      }
      return value;
    };
    const whole = (column: string): number | null => {
      const text = cell(column);
      if (!text) return null;
      const value = parseInteger(text);
      if (value === null || value > L.maxStock) {
        error(n, column, 'invalid', 'notWholeNumber');
        return null;
      }
      return value;
    };
    const flag = (column: string): boolean | null => {
      const value = parseBooleanCell(cell(column));
      if (value === undefined) {
        error(n, column, 'invalid', 'yesNo');
        return null;
      }
      return value;
    };
    const skuText = cell('sku');
    const skuValue = skuText ? sku.safeParse(skuText) : null;
    if (skuValue && !skuValue.success) error(n, 'sku', 'invalid', 'skuCharacters');
    const barcodeText = cell('barcode');
    const barcodeValue = barcodeText ? barcode.safeParse(barcodeText) : null;
    if (barcodeValue && !barcodeValue.success) error(n, 'barcode', 'invalid', 'barcodeCharacters');

    let price = amount('price');
    let compareAtPrice = amount('compareAtPrice');
    if (!cell('price')) {
      // A row whose only price is the full one (an empty "sale price") sells at it.
      if (compareAtPrice !== null) {
        price = compareAtPrice;
        compareAtPrice = null;
      } else if (!cell('compareAtPrice')) error(n, 'price', 'required', 'priceRequired');
    }
    // Regular and offer prices matched the wrong way round: the lower is the price.
    if (price !== null && compareAtPrice !== null && compareAtPrice <= price) {
      if (compareAtPrice < price) {
        [price, compareAtPrice] = [compareAtPrice, price];
        warnings.push(problem(n, 'compareAtPrice', 'warning', 'pricesSwapped'));
      } else {
        compareAtPrice = null;
        warnings.push(problem(n, 'compareAtPrice', 'warning', 'compareSameAsPrice'));
      }
    }

    variants.push({
      row: n,
      values,
      sku: skuValue?.success ? skuValue.data : null,
      barcode: barcodeValue?.success ? barcodeValue.data : null,
      price: price ?? 0,
      compareAtPrice,
      costPrice: amount('costPrice'),
      weightGrams: whole('weightGrams'),
      trackInventory: flag('trackInventory'),
      allowBackorder: flag('allowBackorder'),
      lowStockThreshold: whole('lowStockThreshold'),
      stock: whole('stock'),
      image: cell('variantImage') || null,
    });
  }

  // Attributes: every "Attribute: <key>" column, with its language if it has one.
  const attributes: ImportProduct['attributes'] = [];
  const attributeColumns = new Set(
    rows.flatMap(({ cells }) => Object.keys(cells).filter((c) => c.startsWith('attribute:'))),
  );
  for (const column of attributeColumns) {
    const [, key = '', lang] = column.split(':');
    const values = splitList(productCell(column));
    if (values.length) attributes.push({ key, locale: (lang as Locale) ?? null, values });
  }

  return {
    handle,
    row: first.n,
    status: status ?? 'draft',
    translations,
    categories,
    tags: tagList.slice(0, L.tagsPerProduct),
    brand: productCell('brand') || null,
    vatCategory: productCell('vatCategory').toLowerCase() || null,
    options,
    variants,
    images,
    attributes,
  };
}

/** Splits products into staged chunks of at most `size` products. */
export function chunkProducts<T>(products: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < products.length; i += size) chunks.push(products.slice(i, i + size));
  return chunks;
}
