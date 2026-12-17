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
import { HEADER_ALIASES, OFFER_PRICE_ALIASES, VARIANT_NAME_ALIASES } from './import-headers';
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
  'group',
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
  'variant',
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
  group: { en: 'Product group ID', bn: 'পণ্যের গ্রুপ আইডি' },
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
  variant: { en: 'Variant', bn: 'ভ্যারিয়েন্ট' },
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
  /**
   * For an option's value column with no name column ("Size"): the option's
   * name. Without it, the column's header names the option (`mapRows`).
   */
  name?: string;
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
  for (const name of VARIANT_NAME_ALIASES) {
    if (HEADER_INDEX.has(headerKey(name)))
      HEADER_CONFLICTS.push(`${headerKey(name)}: ${HEADER_INDEX.get(headerKey(name))}, option`);
  }
}
const VARIANT_NAME_KEYS = new Set<string>(VARIANT_NAME_ALIASES.map(headerKey));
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

/**
 * A header naming one option's values ("Size", "রং (en)"): the option's
 * name as written and the values' language, if the header says it; else null.
 */
export function optionHeader(header: string): { name: string; locale?: Locale } | null {
  let text = cleanText(header);
  let lang: Locale | undefined;
  const suffix = LANGUAGE_SUFFIX.exec(text);
  if (suffix) {
    lang = LANGUAGE_WORDS.get((suffix[1] ?? suffix[2] ?? '').toLowerCase());
    text = text.slice(0, suffix.index);
  }
  if (!VARIANT_NAME_KEYS.has(headerKey(text))) return null;
  const name = optionName(text);
  return lang ? { name, locale: lang } : { name };
}

/** An option's name from a column's header: "Size*" and "size:" name "Size" and "size". */
const optionName = (header: string) =>
  cleanText(header.replace(LANGUAGE_SUFFIX, ''))
    .replace(/[*:]+$/u, '')
    .trim();

/** How many of a row's cells are headers we know: finds the header row below title rows. */
export const headerScore = (cells: readonly unknown[], defaultLocale: Locale): number =>
  cells.filter((cell) => {
    const text = String(cell ?? '');
    return matchHeader(text, { defaultLocale }) || optionHeader(text);
  }).length;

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

/** Sizes as sellers write them: "M", "XXL", "2XL", "Free size", "4Y", "6-7 years". */
const SIZE_VALUE =
  /^(?:x{0,3}s|m|x{0,4}l|[2-6]xl|free(?: size)?|ফ্রি(?: সাইজ)?|\d{1,2}(?:\s*-\s*\d{1,2})?\s*(?:y|yr|yrs|years?|m|months?|বছর|মাস))$/iu;
/** Colours in English and Bangla, with "light"/"dark" or "off" before them. */
const COLOUR_VALUE = new RegExp(
  `^(?:(?:light|dark|deep|off|sky|navy|হালকা|গাঢ়|অফ)\\s+)?(?:${[
    'red',
    'blue',
    'black',
    'white',
    'green',
    'yellow',
    'pink',
    'purple',
    'orange',
    'grey',
    'gray',
    'brown',
    'maroon',
    'navy',
    'golden',
    'gold',
    'silver',
    'cream',
    'beige',
    'olive',
    'violet',
    'magenta',
    'teal',
    'mint',
    'peach',
    'lavender',
    'multicolou?r',
    'লাল',
    'নীল',
    'কালো',
    'সাদা',
    'সবুজ',
    'হলুদ',
    'গোলাপি',
    'বেগুনি',
    'কমলা',
    'ধূসর',
    'খয়েরি',
    'মেরুন',
    'সোনালি',
    'সোনালী',
    'রুপালি',
    'হোয়াইট',
    'ব্ল্যাক',
    'রেড',
    'ব্লু',
    'নেভি',
    'পিংক',
    'গ্রিন',
  ].join('|')})(?:\\s+(?:blue|green|white))?$`,
  'iu',
);

/** Separators of several values in one cell: "M, L, XL", "M | L", "লাল; কালো". */
const VALUE_LIST = /\s*[,،;|]\s*/u;

/**
 * Whether a column's cells (the first 30 filled) are sizes or colours, one or
 * several per cell: "size", "colour" or null.
 */
function optionColumnKind(
  rows: readonly (readonly unknown[])[],
  i: number,
): 'size' | 'colour' | null {
  const cells: string[] = [];
  for (const row of rows) {
    const cell = cleanText(toLatinDigits(String(row[i] ?? '')));
    if (cell) cells.push(cell);
    if (cells.length >= 30) break;
  }
  if (cells.length < 2) return null;
  const share = (test: RegExp) =>
    cells.filter((cell) => cell.split(VALUE_LIST).every((v) => test.test(v))).length / cells.length;
  if (share(SIZE_VALUE) >= 0.8) return 'size';
  if (share(COLOUR_VALUE) >= 0.8) return 'colour';
  return null;
}

/**
 * The wizard's first matching of a file's columns: `matchHeader` for each,
 * then what the headers alone can't settle.
 *
 * - A column the headers don't name whose cells are image links is photos.
 * - "Size", "Color", "রং" columns, and unnamed columns of sizes or colours,
 *   are options' values, named after the header, in the option slots the
 *   file's own "Option1 value" columns leave free.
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
  const usedSlots = new Set(
    refs.flatMap((r) => {
      const slot = r && /^option([123])(?:Name|Value)$/.exec(r.field)?.[1];
      return slot ? [Number(slot)] : [];
    }),
  );
  const freeSlots = [1, 2, 3].filter((n) => !usedSlots.has(n));
  headers.forEach((header, i) => {
    if (refs[i]) return;
    let option = optionHeader(header);
    if (!option && rows && !HEADER_INDEX.has(headerKey(header))) {
      const kind = optionColumnKind(rows, i);
      const own = optionName(header);
      if (kind === 'size')
        option = { name: own || (options.defaultLocale === 'bn' ? 'সাইজ' : 'Size') };
      if (kind === 'colour')
        option = { name: own || (options.defaultLocale === 'bn' ? 'রং' : 'Color') };
    }
    const slot = option && freeSlots.shift();
    if (!option || !slot) return;
    refs[i] = {
      field: `option${slot}Value` as ImportField,
      locale: option.locale ?? options.defaultLocale,
      name: option.name,
    };
  });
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
 *
 * An option's value column with no name column ("Size") names the option
 * after its `name`, else its header: a row with a value gets the name too.
 * A "Variant" column's header is under `VARIANT_NAME`, for plain values.
 */
export function mapRows(
  rows: readonly (readonly unknown[])[],
  refs: readonly (ColumnRef | null)[],
  headers: readonly string[] = [],
): MappedRow[] {
  const ids = new Set(refs.map((r) => (r ? columnId(r) : '')));
  const names = refs.map((ref, i) => {
    if (ref?.field === 'variant') return optionName(headers[i] ?? '');
    const slot = ref && /^option([123])Value$/.exec(ref.field)?.[1];
    if (!ref || !slot || ids.has(`option${slot}Name:${ref.locale}`)) return null;
    const own = ref.name || optionName(headers[i] ?? '');
    return own || (ref.locale === 'bn' ? `ভ্যারিয়েন্ট ${slot}` : `Variant ${slot}`);
  });
  return rows.map((row) => {
    const out: Record<string, string> = {};
    refs.forEach((ref, i) => {
      if (!ref) return;
      const id = columnId(ref);
      const value = String(row[i] ?? '');
      const before = out[id];
      if (before?.trim() && !value.trim()) return;
      out[id] = before?.trim() && LIST_FIELDS.has(ref.field) ? `${before}, ${value}` : value;
      const name = names[i];
      if (name && value.trim()) {
        if (ref.field === 'variant') out[VARIANT_NAME] = name;
        else out[id.replace('Value', 'Name')] = name;
      }
    });
    return out;
  });
}

/** Where `mapRows` puts a "Variant" column's header. */
export const VARIANT_NAME = 'variant#name';

/** The export header of a column, in the user's language. */
export function exportHeader(ref: ColumnRef, lang: Locale): string {
  const base =
    ref.field === 'attribute'
      ? `${lang === 'bn' ? 'বৈশিষ্ট্য' : 'Attribute'}: ${ref.attributeKey}`
      : IMPORT_HEADERS[ref.field][lang];
  return ref.locale ? `${base} (${ref.locale})` : base;
}

// ---- Staged products: what the server validates --------------------------------

const isHttpLink = (u: string) => {
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};
const MEDIA_REF = /^media:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_REF = /^file:[^\n]{1,255}$/u;

/**
 * A product's or variant's photo: an http(s) link the image step fetches,
 * `media:<id>` for a photo uploaded before the import, or, in the browser
 * only, `file:<name>` for a photo dropped with the sheet, which is uploaded
 * and becomes `media:<id>` before anything is sent (generic-import-plan §4.5).
 */
const photo = z
  .string()
  .trim()
  .max(2048)
  .refine((u) => isHttpLink(u) || MEDIA_REF.test(u) || FILE_REF.test(u), 'must be an http(s) link');

/** A photo the browser has as a file (`file:<name>`): its name, else null. */
export const photoFile = (ref: string): string | null =>
  ref.startsWith('file:') ? ref.slice(5) : null;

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
  image: photo.nullable(),
});
export type ImportVariant = z.infer<typeof importVariant>;

export const importProduct = z
  .object({
    handle: z.string().trim().min(1).max(L.slugLength),
    row,
    status: productStatus,
    /**
     * Whether the file gave the status. When it didn't, an existing product
     * keeps its own, and `status` (the wizard's choice) is for new ones.
     */
    statusGiven: z.boolean().default(true),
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
    images: z.array(photo).max(L.imagesPerProduct),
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
/** A product as the server takes it: photos are links or uploaded images, never files. */
export const stagedProduct = importProduct.superRefine((product, ctx) => {
  const files = [
    ...product.images.map((ref, i) => [ref, ['images', i]] as const),
    ...product.variants.map((v, i) => [v.image ?? '', ['variants', i, 'image']] as const),
  ];
  for (const [ref, path] of files) {
    if (photoFile(ref) !== null)
      ctx.addIssue({ code: 'custom', path: [...path], message: 'must be an http(s) link' });
  }
});

export const importChunk = z.array(stagedProduct).min(1).max(100);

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
  noPrice: 'no price: imported as a draft at ৳0; add a price before publishing',
  sameName:
    'the same name as row {row}; rows of one product need a Size, Color or other variant column',
  tooManyOptions: 'at most {max} options (such as size and color) per product',
  listedCodes: 'one SKU or barcode can’t belong to several variants, so it is left out',
  listedStock: 'the stock can’t be split between the listed values, so it is left empty',
  // The server's, as it writes products (`processImportChunk`).
  publishNeedsPrice: 'a product without a price stays a draft',
  sameNameInStore: 'several products in the store have this name; add a SKU column to say which',
  skuOwners: 'these SKUs belong to different products',
  vatUnknown: 'not one of the store’s VAT categories',
  productDeleted: 'the product was deleted',
  planLimit: 'the plan allows no more products',
  slugTaken: 'another product uses this URL',
  skuTaken: 'another product uses this SKU',
  optionsDiffer: 'the options differ from the existing product’s',
  valueWithoutOption: 'a value without its option',
  tooManyValues: 'too many values for this option',
  combinationTaken: 'another variant has this combination',
  attributeUnknown: 'no attribute with the key {key}',
  oneValueOnly: 'one value only',
  notNumber: 'not a number',
  databaseRefused: 'refused by the database ({reason})',
  photoNotFound: 'no photo named {name}: add the photos (a folder or .zip) with the sheet',
  photoFolderLink: 'a link to a folder, not to one photo',
  facebookLink: 'a Facebook photo link: these stop working after a few days, so import soon',
  driveNotShared: 'Google Drive didn’t give the photo: share it with “Anyone with the link”',
  photoUploadLost: 'its uploaded photo is missing: add the photos and import again',
  // Customer imports (generic-import-plan §4.6).
  customerPhone: 'not a Bangladeshi mobile number',
  customerName: 'a name is required',
  customerEmail: 'not an email address; left out',
  customerArea: 'the area did not match the list; the address is kept in the note',
  customerNameDiffers: 'the same phone has the name {name} on row {row}; that name is kept',
  customerTooManyAddresses: 'the customer already has {max} addresses; this one is left out',
  // Order history imports (generic-import-plan §4.7).
  orderAmount: 'not an amount; write a number like 1450',
  orderDate: 'the date can’t be read; write it like 14/03/2025',
  orderDateRange: 'the date is in the future or before 2000',
  orderQuantity: 'the quantity is a whole number from 1 to {max}',
  orderTooManyLines: 'at most {max} products in one order',
  orderStatus: 'unknown status; write delivered, cancelled, returned or pending',
  orderPayment: 'unknown payment method; cash on delivery is used',
  orderSource: 'unknown source; the one chosen for the import is used',
  orderPhoneDiffers: 'another phone than the order’s on row {row}; that one is kept',
  orderProduct: 'a product is needed',
  orderPricesShared: 'no price for each product: the amount is shared between them by quantity',
  orderNoPrice: 'no price, and no total to work it out from',
  orderDiscountFromTotal: 'the total is {amount} less than the products: taken as a discount',
  orderDeliveryFromTotal:
    'the total is {amount} more than the products: taken as the delivery charge',
  orderTotalMismatch:
    'the total {total} doesn’t match the products, delivery and discount ({computed})',
  orderDiscountTooBig: 'the discount is more than the products’ total',
  orderOpenSkipped: 'not delivered yet: left out',
  orderOpenCompleted: 'not delivered yet: imported as completed',
  // The server's, as it writes orders (`processOrderChunk`).
  orderAlreadyImported: 'this order was imported before; left out',
} as const;
export type ImportMessageKey = keyof typeof IMPORT_MESSAGES;

const fill = (text: string, params: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (all, name: string) => String(params[name] ?? all));

/** A problem's English words, as stored with a job's errors. */
export const importMessage = (
  key: ImportMessageKey,
  params?: Record<string, string | number>,
): string => fill(IMPORT_MESSAGES[key], params);

const escapeRegExp = (text: string) => text.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
const MESSAGE_PATTERNS = (Object.entries(IMPORT_MESSAGES) as [ImportMessageKey, string][]).map(
  ([key, text]) => {
    const names: string[] = [];
    const source = text
      .split(/(\{\w+\})/)
      .map((part) => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1];
        if (!name) return escapeRegExp(part);
        names.push(name);
        return '(.+?)';
      })
      .join('');
    return { key, names, pattern: new RegExp(`^${source}$`, 'u') };
  },
);

/**
 * Which problem a stored message is, with its placeholders' values: a job's
 * errors keep only the English words, and the admin shows its own.
 */
export function importMessageKey(
  message: string,
): { key: ImportMessageKey; params: Record<string, string> } | null {
  for (const { key, names, pattern } of MESSAGE_PATTERNS) {
    const match = pattern.exec(message);
    if (!match) continue;
    const params: Record<string, string> = {};
    names.forEach((name, i) => {
      params[name] = match[i + 1] ?? '';
    });
    return { key, params };
  }
  return null;
}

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
  /** Photos dropped with the sheet that no product took (`options.photos`). */
  unusedPhotos: string[];
}

export interface DryRunOptions {
  defaultLocale: Locale;
  /** The spreadsheet row of rows[0]: 2 when row 1 is the header. */
  firstRow?: number;
  /**
   * The names of photos dropped with the sheet (a folder, a .zip, or
   * pictures in the workbook): a photo cell can name one, and a product
   * with no photo cells takes those named after its SKU, else its name.
   */
  photos?: readonly string[];
  /**
   * The status of a product whose row gives none: the wizard's "publish
   * now or keep as drafts" (generic-import-plan D2). Draft by default.
   */
  status?: ProductStatus;
}

type SheetRow = { n: number; cells: MappedRow };

// ---- Photos (generic-import-plan §4.5) -------------------------------------------

/**
 * A sharing site's link as a direct download: a Google Drive file's page
 * (`/file/d/<id>/view`, `open?id=`) and a Dropbox page (`?dl=0`). Null for
 * a folder's link, which holds no one photo. Any other link is kept.
 */
export function directImageUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return link;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'drive.google.com' || host === 'docs.google.com') {
    if (/\/folders\//.test(url.pathname)) return null;
    const id = /\/file\/d\/([\w-]+)/.exec(url.pathname)?.[1] ?? url.searchParams.get('id');
    return id && /^[\w-]{10,}$/.test(id)
      ? `https://drive.google.com/uc?export=download&id=${id}`
      : link;
  }
  if (host === 'dropbox.com' || host === 'www.dropbox.com') {
    if (/^\/(sh|scl\/fo)\//.test(url.pathname)) return null;
    url.searchParams.delete('dl');
    url.searchParams.set('raw', '1');
    return url.toString();
  }
  return link;
}

const isFacebookLink = (link: string) => {
  try {
    return /(^|\.)(fbcdn\.net|facebook\.com|fb\.com)$/i.test(new URL(link).hostname);
  } catch {
    return false;
  }
};

/** A photo's name as a cell, SKU or product name says it: no folder or file type, case and separators aside. */
const photoKey = (name: string) =>
  normalizeKey(name.replace(/^.*[\\/]/u, '').replace(/\.[a-z0-9]{2,5}$/iu, ''))
    .replace(/[\s_.-]+/gu, ' ')
    .trim();
/** A trailing number: "panjabi-2", "panjabi (3)" are panjabi's 2nd and 3rd photos. */
const PHOTO_NUMBER = /\s*\(?(\d{1,2})\)?$/u;

interface PhotoIndex {
  /** By the name a cell gives ("IMG_1023", "panjabi-2.jpg"). */
  byName: Map<string, string>;
  /** By the SKU or product name it's named after, numbered photos in order. */
  byBase: Map<string, string[]>;
}

function photoIndex(names: readonly string[]): PhotoIndex {
  const byName = new Map<string, string>();
  const based = new Map<string, { name: string; n: number }[]>();
  const add = (key: string, name: string, n: number) => {
    if (!key) return;
    const list = based.get(key) ?? [];
    if (!list.some((p) => p.name === name)) list.push({ name, n });
    based.set(key, list);
  };
  for (const name of names) {
    const key = photoKey(name);
    if (!key) continue;
    if (!byName.has(key)) byName.set(key, name);
    add(key, name, 0);
    const numbered = PHOTO_NUMBER.exec(key);
    if (numbered?.[1]) add(key.slice(0, numbered.index), name, Number(numbered[1]));
  }
  const byBase = new Map(
    [...based].map(([key, list]) => [key, list.sort((a, b) => a.n - b.n).map((p) => p.name)]),
  );
  return { byName, byBase };
}

const hasOptionValue = (cells: MappedRow) =>
  Object.entries(cells).some(
    ([column, value]) =>
      (/^option[123]Value:/.test(column) || column === 'variant') && value?.trim(),
  );

/**
 * Groups mapped rows into products and checks every cell: the import's dry
 * run. A product with any error is left out whole, so a half-imported
 * product never appears.
 *
 * Rows are one product when they have the same handle (our export) or
 * product group ID ("product_id", "parent"); else the same name, wherever
 * they are in the file; a row with no name but a variant continues the
 * product above. Rows with the same name, no variants and a SKU each are
 * different products that share a name.
 */
export function dryRunImport(rows: readonly MappedRow[], options: DryRunOptions): DryRunResult {
  const firstRow = options.firstRow ?? 2;
  const photos = photoIndex(options.photos ?? []);
  const errors: ImportRowError[] = [];
  const warnings: ImportRowError[] = [];
  let groups = new Map<string, { handle: string; byTitle: boolean; rows: SheetRow[] }>();

  const titleColumn = columnId({ field: 'title', locale: options.defaultLocale });
  let previous: string | null = null;
  rows.forEach((cells, i) => {
    const n = firstRow + i;
    if (Object.values(cells).every((v) => !v?.trim())) return; // blank row
    const handle = cleanText(cells.handle ?? '').toLowerCase();
    const groupId = normalizeKey(cells.group ?? '');
    const title = normalizeKey(cells[titleColumn] ?? '');
    let key: string;
    if (handle) key = `h\u0000${handle}`;
    else if (groupId) key = `g\u0000${groupId}`;
    else if (title) key = `t\u0000${title}`;
    else if (previous && hasOptionValue(cells)) key = previous;
    else key = `r\u0000${n}`;
    previous = key;
    const group = groups.get(key) ?? {
      handle: handle || `row-${n}`,
      byTitle: key.startsWith('t\u0000'),
      rows: [],
    };
    group.rows.push({ n, cells });
    groups.set(key, group);
  });
  // Same name, no variants, a SKU on every row: products that share a name.
  const split = new Map<string, { handle: string; byTitle: boolean; rows: SheetRow[] }>();
  for (const [key, group] of groups) {
    const apart =
      group.byTitle &&
      group.rows.length > 1 &&
      !group.rows.some(({ cells }) => hasOptionValue(cells)) &&
      group.rows.every(({ cells }) => cleanText(cells.sku ?? ''));
    if (!apart) split.set(key, group);
    else
      for (const r of group.rows)
        split.set(`r\u0000${r.n}`, { handle: `row-${r.n}`, byTitle: false, rows: [r] });
  }
  groups = split;

  const products: ImportProduct[] = [];
  const skusInFile = new Map<string, number>();
  let skippedRows = 0;

  for (const group of groups.values()) {
    const before = errors.length;
    const warned = warnings.length;
    const product = buildProduct(group, options, errors, warnings, photos);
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
  const used = new Set(
    products.flatMap((p) =>
      [...p.images, ...p.variants.map((v) => v.image ?? '')].flatMap((ref) => {
        const name = photoFile(ref);
        return name === null ? [] : [name];
      }),
    ),
  );
  return {
    products,
    errors: errors.sort(byRow),
    warnings: warnings.sort(byRow),
    skippedRows,
    unusedPhotos: (options.photos ?? []).filter((name) => !used.has(name)),
  };
}

/**
 * A "Variant" cell's options: "Size: M / Color: Red" names its own;
 * a plain value ("M", "M, L") is one option named `fallback`.
 */
export function parseVariantCell(
  cell: string,
  fallback: string,
): { name: string; value: string }[] {
  const text = cleanText(cell);
  if (!text) return [];
  if (!/[:=]/u.test(text)) return [{ name: fallback, value: text }];
  // Split before each "name:", so "Size: M, L / Color: Red" keeps "M, L" together.
  return text.split(/\s*[/|;,]\s*(?=[^/|;,:=]+[:=])/u).flatMap((part) => {
    const at = part.search(/[:=]/u);
    const name = cleanText(at < 0 ? '' : part.slice(0, at));
    const value = cleanText(at < 0 ? part : part.slice(at + 1));
    return value ? [{ name: name || fallback, value }] : [];
  });
}

/** Every combination of the lists, first list slowest: [[a, b], [1, 2]] -> a1 a2 b1 b2. */
function combinations<T>(lists: readonly (readonly T[])[]): T[][] {
  return lists.reduce<T[][]>(
    (combos, list) => combos.flatMap((combo) => list.map((item) => [...combo, item])),
    [[]],
  );
}

function buildProduct(
  group: { handle: string; byTitle: boolean; rows: SheetRow[] },
  options: DryRunOptions,
  errors: ImportRowError[],
  warnings: ImportRowError[],
  photos: PhotoIndex,
): ImportProduct | null {
  const { handle, rows } = group;
  const defaultLocale = options.defaultLocale;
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
      // Case and spacing aside: "Panjabi" and " panjabi" are the same name.
      if (other && normalizeKey(other) !== normalizeKey(value))
        error(n, column, 'conflict', 'differsFromFirstRow');
    }
    return value;
  };
  /** Like `productCell`, from the first row that has it. */
  const anyRowCell = (column: string): string => {
    let value = '';
    for (const { n, cells } of rows) {
      const own = cleanText(cells[column] ?? '');
      if (!own) continue;
      if (!value) value = own;
      else if (normalizeKey(own) !== normalizeKey(value))
        error(n, column, 'conflict', 'differsFromFirstRow');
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
  const statusGiven = statusCell ? STATUS_WORDS[normalizeKey(statusCell)] : undefined;
  if (statusCell && !statusGiven) error(first.n, 'status', 'invalid', 'statusWords');
  let status: ProductStatus = statusGiven ?? options.status ?? 'draft';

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

  // Photos (§4.5): links, made direct where a sharing site gives a page;
  // names of photos dropped with the sheet. Every row's: a sheet with a
  // photo per colour row keeps them all, each also its row's variant's.
  let warnedFacebook = false;
  const resolvePhoto = (row: number, column: string, text: string): string | null => {
    if (/^(https?:\/\/|www\.)/iu.test(text)) {
      const link = directImageUrl(/^www\./iu.test(text) ? `https://${text}` : text);
      if (link === null) {
        error(row, column, 'invalid', 'photoFolderLink');
        return null;
      }
      if (!warnedFacebook && isFacebookLink(link)) {
        warnedFacebook = true;
        warnings.push(problem(row, column, 'warning', 'facebookLink'));
      }
      return link;
    }
    const name = photos.byName.get(photoKey(text));
    if (!name) {
      error(row, column, 'invalid', 'photoNotFound', { name: text });
      return null;
    }
    return `file:${name}`;
  };
  const rowPhotos = new Map<number, string[]>();
  for (const { n, cells } of rows) {
    const refs = splitList(cells.images ?? '').flatMap((text) => {
      const ref = resolvePhoto(n, 'images', text);
      return ref ? [ref] : [];
    });
    if (refs.length) rowPhotos.set(n, refs);
  }
  const images = [...new Set([...rowPhotos.values()].flat())];
  if (images.length > L.imagesPerProduct) {
    error(first.n, 'images', 'too_many', 'tooManyImages', { max: L.imagesPerProduct });
  }
  const photoPerRow = rowPhotos.size > 1;

  // Options: the file's option columns ("Option1 value", "Size"), then the
  // ones a "Variant" column names ("Size: M / Color: Red"). Each row's value
  // per option, by language.
  type Label = Partial<Record<Locale, string>>;
  const opts: { name: Label; column: string; values: Label[] }[] = [];
  for (const slot of [1, 2, 3]) {
    const valueColumn = (lang: Locale) => `option${slot}Value:${lang}`;
    const named = LOCALE_VALUES.some((lang) =>
      cleanText(first.cells[`option${slot}Name:${lang}`] ?? ''),
    );
    const valued = rows.some(({ cells }) =>
      LOCALE_VALUES.some((lang) => cleanText(cells[valueColumn(lang)] ?? '')),
    );
    if (!named && !valued) continue;
    const name: Label = {};
    for (const lang of LOCALE_VALUES) {
      const value = anyRowCell(`option${slot}Name:${lang}`);
      if (value) name[lang] = value;
    }
    if (!name[defaultLocale]) {
      error(first.n, `option${slot}Name:${defaultLocale}`, 'required', 'optionNameRequired');
    }
    opts.push({
      name,
      column: valueColumn(defaultLocale),
      values: rows.map(({ cells }) => {
        const value: Label = {};
        for (const lang of LOCALE_VALUES) {
          const label = cleanText(cells[valueColumn(lang)] ?? '');
          if (label) value[lang] = label;
        }
        return value;
      }),
    });
  }
  rows.forEach(({ cells }, r) => {
    const fallback = cleanText(cells[VARIANT_NAME] ?? '') || IMPORT_HEADERS.variant[defaultLocale];
    for (const { name, value } of parseVariantCell(cells.variant ?? '', fallback)) {
      let opt = opts.find((o) => normalizeKey(o.name[defaultLocale] ?? '') === normalizeKey(name));
      if (!opt) {
        opt = { name: { [defaultLocale]: name }, column: 'variant', values: rows.map(() => ({})) };
        opts.push(opt);
      }
      const values = opt.values;
      if (!values[r]?.[defaultLocale]) values[r] = { [defaultLocale]: value };
    }
  });
  const extra = opts[L.optionsPerProduct];
  if (extra) {
    error(first.n, extra.column, 'too_many', 'tooManyOptions', { max: L.optionsPerProduct });
  }
  if (opts.length === 0 && rows.length > 1) {
    for (const { n } of rows.slice(1)) {
      if (group.byTitle) {
        error(n, columnId({ field: 'title', locale: defaultLocale }), 'duplicate', 'sameName', {
          row: first.n,
        });
      } else error(n, 'handle', 'conflict', 'needsOptions');
    }
  }

  const variants: ImportVariant[] = [];
  let unpriced = false;
  rows.forEach(({ n, cells }, r) => {
    const cell = (column: string) => cleanText(cells[column] ?? '');
    // Each option's labels on this row: several when the cell lists them ("M, L, XL").
    const lists = opts.slice(0, L.optionsPerProduct).map((opt) => {
      const value = opt.values[r] ?? {};
      const main = (value[defaultLocale] ?? '').split(VALUE_LIST).filter(Boolean);
      if (!main.length) {
        error(n, opt.column, 'required', 'optionValueRequired');
        return [value];
      }
      const others = LOCALE_VALUES.filter((l) => l !== defaultLocale).map(
        (lang) => [lang, (value[lang] ?? '').split(VALUE_LIST).filter(Boolean)] as const,
      );
      return main.map((label, i) => {
        const out: Label = { [defaultLocale]: label };
        // Another language's labels go with them only when they list as many.
        for (const [lang, list] of others) {
          const other = list.length === main.length ? list[i] : undefined;
          if (other) out[lang] = other;
        }
        return out;
      });
    });
    const combos = combinations(lists);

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

    // A price with no digits ("inbox", "call", "-") is no price (D1).
    const priceText = cell('price');
    const priceWord = Boolean(priceText) && !/\p{Nd}/u.test(priceText);
    let price = priceWord ? null : amount('price');
    let compareAtPrice = amount('compareAtPrice');
    // A row whose only price is the full one (an empty "sale price") sells at it.
    if ((!priceText || priceWord) && compareAtPrice !== null) {
      price = compareAtPrice;
      compareAtPrice = null;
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
    // No price (blank, a word, or 0): imported at ৳0, and the product stays a draft.
    const badPrice = Boolean(priceText) && !priceWord && price === null;
    if (!badPrice && !price) {
      unpriced = true;
      warnings.push(problem(n, 'price', 'warning', 'noPrice'));
    }

    // Several variants from one row: their SKU, barcode and stock can't be shared.
    let stock = whole('stock');
    const listed = combos.length > 1;
    if (listed && (skuValue || barcodeValue)) {
      warnings.push(problem(n, skuValue ? 'sku' : 'barcode', 'warning', 'listedCodes'));
    }
    if (listed && stock !== null) {
      warnings.push(problem(n, 'stock', 'warning', 'listedStock'));
      stock = null;
    }
    const shared = {
      row: n,
      price: price ?? 0,
      compareAtPrice,
      costPrice: amount('costPrice'),
      weightGrams: whole('weightGrams'),
      trackInventory: flag('trackInventory'),
      allowBackorder: flag('allowBackorder'),
      lowStockThreshold: whole('lowStockThreshold'),
      image: cell('variantImage')
        ? resolvePhoto(n, 'variantImage', cell('variantImage'))
        : photoPerRow
          ? (rowPhotos.get(n)?.[0] ?? null)
          : null,
    };
    for (const values of combos) {
      variants.push({
        ...shared,
        values,
        sku: !listed && skuValue?.success ? skuValue.data : null,
        barcode: !listed && barcodeValue?.success ? barcodeValue.data : null,
        stock,
      });
    }
  });
  if (variants.length > L.variantsPerProduct) {
    error(first.n, 'handle', 'too_many', 'tooManyVariants', { max: L.variantsPerProduct });
  }
  // A product that can't be bought at a price isn't shown in the shop (D1, F9).
  if (unpriced && status === 'active') status = 'draft';

  // No photo cells: the dropped photos named after its SKUs, else its name.
  if (!images.length && !variants.some((v) => v.image) && photos.byBase.size) {
    for (const v of variants) {
      const own = v.sku ? (photos.byBase.get(photoKey(v.sku)) ?? []) : [];
      if (own[0]) v.image = `file:${own[0]}`;
      for (const name of own) if (!images.includes(`file:${name}`)) images.push(`file:${name}`);
    }
    if (!images.length) {
      const title = translations[defaultLocale]?.title ?? '';
      for (const name of photos.byBase.get(photoKey(title)) ?? []) images.push(`file:${name}`);
    }
    images.splice(L.imagesPerProduct);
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
    status,
    statusGiven: Boolean(statusGiven),
    translations,
    categories,
    tags: tagList.slice(0, L.tagsPerProduct),
    brand: productCell('brand') || null,
    vatCategory: productCell('vatCategory').toLowerCase() || null,
    options: opts.slice(0, L.optionsPerProduct).map((o) => ({ name: o.name })),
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

// ---- Attributes from plain columns (generic-import-plan §4.4, F15) -------------

/** One of the store's attributes, as the wizard knows it. */
export interface KnownAttribute {
  key: string;
  type: string;
  name: Partial<Record<Locale, string>>;
}

export type AttributeTypeGuess = 'choice' | 'multi_choice' | 'number' | 'boolean' | 'text';

/**
 * Columns neither the headers nor the cells placed that name one of the
 * store's attributes, by its name in either language or by its key
 * ("Fabric", "কাপড়", "fabric"). The brand has its own column.
 */
export function matchAttributeColumns(
  headers: readonly string[],
  refs: readonly (ColumnRef | null)[],
  attributes: readonly KnownAttribute[],
): (ColumnRef | null)[] {
  const byName = new Map<string, KnownAttribute>();
  for (const a of attributes) {
    if (a.key === 'brand') continue;
    for (const name of [a.key, a.name.bn, a.name.en]) {
      const key = name && normalizeKey(name);
      if (key && !byName.has(key)) byName.set(key, a);
    }
  }
  const taken = new Set(refs.flatMap((r) => (r?.field === 'attribute' ? [r.attributeKey] : [])));
  return refs.map((ref, i) => {
    if (ref) return ref;
    let text = cleanText(headers[i] ?? '');
    const suffix = LANGUAGE_SUFFIX.exec(text);
    const lang = suffix
      ? LANGUAGE_WORDS.get((suffix[1] ?? suffix[2] ?? '').toLowerCase())
      : undefined;
    if (suffix) text = text.slice(0, suffix.index);
    const attribute = byName.get(normalizeKey(text));
    if (!attribute) return null;
    // A text attribute takes one column per language; any other, one column.
    if (attribute.type !== 'text' && taken.has(attribute.key)) return null;
    taken.add(attribute.key);
    return attribute.type === 'text' && lang
      ? { field: 'attribute', attributeKey: attribute.key, locale: lang }
      : { field: 'attribute', attributeKey: attribute.key };
  });
}

const NUMBER_CELL = /^-?\d+(?:\.\d+)?$/;

/**
 * An attribute's type from its column's cells: yes or no words, numbers,
 * lists ("Eid, Wedding"), a few repeated words (a choice), else text.
 */
export function guessAttributeType(cells: readonly string[]): AttributeTypeGuess {
  const filled = cells.map((c) => cleanText(String(c ?? ''))).filter(Boolean);
  if (!filled.length) return 'choice';
  const booleans = filled.map(parseBooleanCell);
  // "1" and "0" alone read as numbers: a yes/no column has a word in it.
  if (
    booleans.every((b) => b !== undefined) &&
    filled.some((c) => !NUMBER_CELL.test(toLatinDigits(c)))
  )
    return 'boolean';
  if (filled.every((c) => NUMBER_CELL.test(toLatinDigits(c).replace(/,/g, '')))) return 'number';
  const lists = filled.filter((c) => splitList(c).length > 1).length;
  const long = filled.filter((c) => c.length > 40).length;
  if (long > filled.length / 4) return 'text';
  if (lists > 0) return 'multi_choice';
  const distinct = new Set(filled.map(normalizeKey)).size;
  return distinct <= Math.max(12, filled.length / 3) ? 'choice' : 'text';
}

/**
 * A key for a new attribute named after a column's header: its Latin
 * letters and digits ("Fabric type" → fabric_type), else "attribute", made
 * unique among `taken` with _2, _3…
 */
export function attributeKeyFor(header: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let base = cleanText(header.replace(LANGUAGE_SUFFIX, ''))
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!/^[a-z]/.test(base)) base = base ? `a_${base}` : 'attribute';
  base = base.slice(0, 36).replace(/_+$/, '');
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const key = `${base}_${n}`;
    if (!used.has(key)) return key;
  }
}
