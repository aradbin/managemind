// Order history imports (generic-import-plan §4.7): a store's past orders
// from CSV or Excel, as completed, cancelled or returned history. Three
// shapes are read: one row per order line (a custom store's export, rows of
// one order sharing its number), one row per order with its products in one
// cell ("Cotton Panjabi x2, Silk Saree"), and a Facebook seller's order
// sheet, whose orders are told apart by date and phone. Headers are matched
// in English, Bangla and Banglish; dates are read in the usual ways people
// type them, day first unless a column shows otherwise. Prices missing from
// the lines are shared out of the order's total, and a total that doesn't
// add up becomes the discount or the delivery charge, each with a warning.
import { z } from 'zod';
import { type ImportMessageKey, importMessage } from '../catalog/import';
import { cleanText, headerText, normalizeKey } from '../catalog/text';
import { parseInteger, toLatinDigits } from '../digits';
import { amountToDecimal, parseAmount } from '../money';
import {
  type CustomerField,
  type ImportCustomer,
  importCustomer,
  matchCustomerColumns,
  parseCustomerRow,
} from './customer-import';
import { ORDER_SOURCES, type OrderSource } from './machines';
import { MANUAL_METHODS } from './schemas';

export const ORDER_IMPORT_LIMITS = {
  rows: 20_000,
  /** Orders a queue message carries. */
  chunk: 100,
  lines: 100,
  quantity: 10_000,
} as const;

/** Header aliases, matched as `headerText` reads them; the first matching column wins. */
const HEADERS = {
  number: [
    'order id',
    'order no',
    'order number',
    'order #',
    'order',
    'id',
    'invoice',
    'invoice no',
    'invoice number',
    'অর্ডার নং',
    'অর্ডার নম্বর',
    'অর্ডার আইডি',
    'ইনভয়েস',
  ],
  date: [
    'date',
    'order date',
    'date created',
    'created',
    'created at',
    'placed at',
    'order time',
    'তারিখ',
    'অর্ডারের তারিখ',
    'tarikh',
    'tarik',
  ],
  product: [
    'product',
    'products',
    'product name',
    'product title',
    'product details',
    'item',
    'items',
    'item name',
    'line item',
    'lineitem name',
    'order details',
    'পণ্য',
    'পণ্যের নাম',
    'প্রোডাক্ট',
    'প্রোডাক্টের নাম',
    'অর্ডারের বিবরণ',
    'ki nilo',
    'কি নিলো',
    'কী নিলো',
    'কি নিল',
    'কী নিল',
    'কি নিয়েছে',
    'অর্ডার আইটেম',
    'mal',
  ],
  sku: ['sku', 'product code', 'item code', 'code', 'lineitem sku', 'কোড', 'প্রোডাক্ট কোড'],
  variant: [
    'variant',
    'variation',
    'option',
    'size',
    'color',
    'colour',
    'সাইজ',
    'কালার',
    'রং',
    'সাইজ কালার',
  ],
  quantity: [
    'qty',
    'quantity',
    'pcs',
    'piece',
    'pieces',
    'lineitem quantity',
    'পরিমাণ',
    'পিস',
    'সংখ্যা',
    'poriman',
    'koto pis',
  ],
  unitPrice: [
    'price',
    'unit price',
    'rate',
    'item price',
    'lineitem price',
    'selling price',
    'দাম',
    'মূল্য',
    'একক মূল্য',
    'dam',
  ],
  lineAmount: ['line total', 'item total', 'line amount', 'item amount', 'line subtotal'],
  deliveryCharge: [
    'delivery charge',
    'delivery fee',
    'delivery',
    'shipping',
    'shipping charge',
    'shipping fee',
    'shipping total',
    'courier charge',
    'ডেলিভারি চার্জ',
    'ডেলিভারি',
    'কুরিয়ার চার্জ',
  ],
  discount: [
    'discount',
    'discount amount',
    'cart discount',
    'less',
    'ছাড়',
    'ডিসকাউন্ট',
    'discount taka',
  ],
  total: [
    'total',
    'order total',
    'total amount',
    'grand total',
    'amount',
    'net amount',
    'bill',
    'cod',
    'cod amount',
    'collect amount',
    'collectable',
    'টাকা',
    'মোট',
    'মোট টাকা',
    'বিল',
    'taka',
  ],
  status: ['status', 'order status', 'delivery status', 'স্ট্যাটাস', 'অবস্থা', 'অর্ডারের অবস্থা'],
  payment: [
    'payment',
    'payment method',
    'payment type',
    'paid by',
    'method',
    'পেমেন্ট',
    'পেমেন্ট মেথড',
  ],
  source: ['source', 'order source', 'channel', 'platform', 'from', 'মাধ্যম', 'সোর্স'],
  note: [
    'note',
    'notes',
    'order note',
    'customer note',
    'remarks',
    'remark',
    'comment',
    'comments',
    'নোট',
    'মন্তব্য',
  ],
  cost: ['cost', 'cost price', 'buying price', 'purchase price', 'ক্রয়মূল্য', 'কেনা দাম', 'kena dam'],
} as const;
type OwnField = keyof typeof HEADERS;

/** The customer's columns an order sheet has: who ordered and where it went. */
const CUSTOMER_PART = [
  'name',
  'firstName',
  'lastName',
  'phone',
  'email',
  'address',
  'address2',
  'area',
  'district',
  'division',
] as const satisfies readonly CustomerField[];
type CustomerPart = (typeof CUSTOMER_PART)[number];

export type OrderField = OwnField | CustomerPart;

/** The fields in the order the matching menu lists them, in three groups. */
export const ORDER_FIELDS: readonly { field: OrderField; group: 'basic' | 'lines' | 'more' }[] = [
  { field: 'date', group: 'basic' },
  { field: 'name', group: 'basic' },
  { field: 'phone', group: 'basic' },
  { field: 'address', group: 'basic' },
  { field: 'area', group: 'basic' },
  { field: 'district', group: 'basic' },
  { field: 'total', group: 'basic' },
  { field: 'status', group: 'basic' },
  { field: 'product', group: 'lines' },
  { field: 'quantity', group: 'lines' },
  { field: 'unitPrice', group: 'lines' },
  { field: 'lineAmount', group: 'lines' },
  { field: 'variant', group: 'lines' },
  { field: 'sku', group: 'lines' },
  { field: 'cost', group: 'lines' },
  { field: 'number', group: 'more' },
  { field: 'deliveryCharge', group: 'more' },
  { field: 'discount', group: 'more' },
  { field: 'payment', group: 'more' },
  { field: 'source', group: 'more' },
  { field: 'note', group: 'more' },
  { field: 'email', group: 'more' },
  { field: 'firstName', group: 'more' },
  { field: 'lastName', group: 'more' },
  { field: 'address2', group: 'more' },
  { field: 'division', group: 'more' },
];
const FIELD_SET: ReadonlySet<string> = new Set(ORDER_FIELDS.map((f) => f.field));
export const isOrderField = (value: unknown): value is OrderField =>
  typeof value === 'string' && FIELD_SET.has(value);

const HEADER_KEYS = new Map<OwnField, ReadonlySet<string>>(
  (Object.entries(HEADERS) as [OwnField, readonly string[]][]).map(([field, aliases]) => [
    field,
    new Set(aliases.map(headerText)),
  ]),
);

/** A column's choice in the matching screen: an order field, or left out. */
export type OrderChoice = OrderField | null;

/**
 * Each column's field, from its header: the order's own words first, then
 * the customer's (with a column of mobile numbers taken as the phone). Each
 * field takes one column, but variant takes every column named like one
 * (Size and Color).
 */
export function matchOrderColumns(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[] = [],
): OrderChoice[] {
  const keys = headers.map((h) => headerText(String(h ?? '')));
  const choices: OrderChoice[] = headers.map(() => null);
  for (const [field, aliases] of HEADER_KEYS) {
    keys.forEach((key, i) => {
      if (choices[i] !== null || !aliases.has(key)) return;
      if (field !== 'variant' && choices.includes(field)) return;
      choices[i] = field;
    });
  }
  const customer = matchCustomerColumns(headers, rows);
  customer.forEach((field, i) => {
    if (choices[i] !== null || field === null) return;
    if (!(CUSTOMER_PART as readonly string[]).includes(field)) return;
    if (choices.includes(field as CustomerPart)) return;
    choices[i] = field as CustomerPart;
  });
  return choices;
}

export type OrderColumns = Partial<Record<Exclude<OrderField, 'variant'>, number>> & {
  variant?: number[];
};

/** The matching screen's choices as the parser takes them: each field's column. */
export function orderColumns(choices: readonly OrderChoice[]): OrderColumns {
  const out: OrderColumns = {};
  choices.forEach((field, i) => {
    if (!field) return;
    if (field === 'variant') out.variant = [...(out.variant ?? []), i];
    else if (out[field] === undefined) out[field] = i;
  });
  return out;
}

// ---------------------------------------------------------------- dates

const MONTHS: readonly (readonly string[])[] = [
  ['jan', 'january', 'জানুয়ারি', 'জানুয়ারী', 'জানু'],
  ['feb', 'february', 'ফেব্রুয়ারি', 'ফেব্রুয়ারী', 'ফেব্রু'],
  ['mar', 'march', 'মার্চ'],
  ['apr', 'april', 'এপ্রিল'],
  ['may', 'মে'],
  ['jun', 'june', 'জুন'],
  ['jul', 'july', 'জুলাই'],
  ['aug', 'august', 'আগস্ট', 'অগাস্ট'],
  ['sep', 'sept', 'september', 'সেপ্টেম্বর'],
  ['oct', 'october', 'অক্টোবর'],
  ['nov', 'november', 'নভেম্বর'],
  ['dec', 'december', 'ডিসেম্বর'],
];
const MONTH_OF = new Map<string, number>(
  MONTHS.flatMap((names, i) => names.map((n) => [n.normalize('NFC'), i + 1] as const)),
);

/** Which way round a column writes its numeric dates: day first, as in Bangladesh, unless it shows otherwise. */
export type DateOrder = 'dmy' | 'mdy';

const NUMERIC_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/;

export function dateOrderOf(cells: readonly string[]): DateOrder {
  let dayFirst = 0;
  let monthFirst = 0;
  for (const cell of cells.slice(0, 500)) {
    const m = NUMERIC_DATE.exec(toLatinDigits(cell.trim()));
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst += 1;
    else if (Number(m[2]) > 12) monthFirst += 1;
  }
  return monthFirst > dayFirst ? 'mdy' : 'dmy';
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A date as people type it, in Dhaka time: "2025-03-14", "14/03/2025",
 * "14-3-25", "14 Mar 2025", "March 14, 2025", "১৪ মার্চ ২০২৫" or an Excel
 * day number, with an optional time ("3:45 PM"). Null when it isn't a real
 * date. A date without a time is taken at noon.
 */
export function parseOrderDate(input: string, order: DateOrder = 'dmy'): string | null {
  const text = toLatinDigits(cleanText(input)).toLowerCase();
  if (!text) return null;
  let y: number | undefined;
  let mo: number | undefined;
  let d: number | undefined;
  let rest = '';
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t\s,]+(.*))?$/u.exec(text);
  const numeric = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[\s,]+(.*))?$/u.exec(text);
  const dayMonth =
    /^(\d{1,2})(?:st|nd|rd|th)?[\s,.-]+(\p{L}[\p{L}\p{M}]*)\.?[\s,.-]+(\d{2}|\d{4})(?:[\s,]+(.*))?$/u.exec(
      text,
    );
  const monthDay =
    /^(\p{L}[\p{L}\p{M}]*)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?:[\s,]+(.*))?$/u.exec(text);
  if (iso) {
    [y, mo, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    rest = iso[4] ?? '';
  } else if (numeric) {
    const [a, b] = [Number(numeric[1]), Number(numeric[2])];
    [d, mo] = order === 'mdy' ? [b, a] : [a, b];
    y = Number(numeric[3]);
    rest = numeric[4] ?? '';
  } else if (dayMonth) {
    d = Number(dayMonth[1]);
    mo = MONTH_OF.get((dayMonth[2] ?? '').normalize('NFC'));
    y = Number(dayMonth[3]);
    rest = dayMonth[4] ?? '';
  } else if (monthDay) {
    mo = MONTH_OF.get((monthDay[1] ?? '').normalize('NFC'));
    d = Number(monthDay[2]);
    y = Number(monthDay[3]);
    rest = monthDay[4] ?? '';
  } else if (/^\d{5}(\.\d+)?$/.test(text)) {
    // An Excel day number, counted from 1899-12-30.
    const days = Number(text);
    if (days < 36_526 || days > 73_051) return null;
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(days) * 86_400_000);
    return `${date.toISOString().slice(0, 10)}T12:00:00+06:00`;
  } else return null;
  if (y === undefined || mo === undefined || d === undefined) return null;
  if (y < 100) y += 2000;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    return null;
  }
  let time = '12:00:00';
  if (rest.trim()) {
    const t =
      /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(am|pm|a\.m\.|p\.m\.)?\s*(z|[+-]\d{2}:?\d{2})?$/u.exec(
        rest.trim(),
      );
    if (!t) return null;
    let h = Number(t[1]);
    const ampm = t[4]?.replace(/\./g, '');
    if (ampm && (h < 1 || h > 12)) return null;
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    if (h > 23 || Number(t[2]) > 59 || Number(t[3] ?? 0) > 59) return null;
    time = `${pad(h)}:${t[2]}:${pad(Number(t[3] ?? 0))}`;
  }
  return `${y}-${pad(mo)}-${pad(d)}T${time}+06:00`;
}

// ---------------------------------------------------------------- words

const words = (entries: Record<string, readonly string[]>) => {
  const out = new Map<string, string>();
  for (const [value, list] of Object.entries(entries)) {
    for (const w of list) out.set(normalizeKey(w), value);
  }
  return out;
};

/** `fake` is a cancelled order the seller called fake, which counts against the phone. */
export type ImportedStatus = 'completed' | 'cancelled' | 'fake' | 'returned' | 'open';

const STATUS_WORDS = words({
  completed: [
    'delivered',
    'deliverd',
    'complete',
    'completed',
    'done',
    'success',
    'successful',
    'received',
    'paid',
    'closed',
    'fulfilled',
    'ডেলিভারড',
    'ডেলিভারি হয়েছে',
    'ডেলিভারি সম্পন্ন',
    'সম্পন্ন',
    'পৌঁছেছে',
    'পেয়েছে',
    'হয়েছে',
  ],
  cancelled: [
    'cancel',
    'cancelled',
    'canceled',
    'cancelled by customer',
    'refunded',
    'বাতিল',
    'ক্যান্সেল',
  ],
  fake: ['fake', 'fake order', 'ফেক', 'ভুয়া'],
  returned: [
    'return',
    'returned',
    'failed',
    'failed delivery',
    'undelivered',
    'not delivered',
    'rejected',
    'ফেরত',
    'রিটার্ন',
    'ফেরত এসেছে',
  ],
  open: [
    'pending',
    'processing',
    'confirmed',
    'on hold',
    'hold',
    'shipped',
    'in transit',
    'on the way',
    'dispatched',
    'packed',
    'new',
    'অপেক্ষমান',
    'পেন্ডিং',
    'প্রসেসিং',
    'কনফার্ম',
    'পাঠানো হয়েছে',
  ],
});

/** A status word as history: blank is completed, as an old order usually is; null when unknown. */
export function orderStatusOf(input: string): ImportedStatus | null {
  const key = normalizeKey(input).replace(/[.!]+$/u, '');
  if (!key) return 'completed';
  return (STATUS_WORDS.get(key) as ImportedStatus | undefined) ?? null;
}

export type ImportedPayment = 'cod' | (typeof MANUAL_METHODS)[number];
const PAYMENT_WORDS = words({
  cod: ['cod', 'cash on delivery', 'cash-on-delivery', 'ক্যাশ অন ডেলিভারি', 'কন্ডিশন', 'condition'],
  bkash: ['bkash', 'b kash', 'বিকাশ'],
  nagad: ['nagad', 'নগদ'],
  rocket: ['rocket', 'রকেট'],
  bank: ['bank', 'bank transfer', 'ব্যাংক'],
  cash: ['cash', 'hand cash', 'ক্যাশ', 'নগদ টাকা'],
  other: ['card', 'online', 'sslcommerz', 'visa', 'mastercard', 'other'],
});

/** A payment word as the method paid with; blank is cash on delivery, null when unknown. */
export function paymentOf(input: string): ImportedPayment | null {
  const key = normalizeKey(input);
  if (!key) return 'cod';
  return (PAYMENT_WORDS.get(key) as ImportedPayment | undefined) ?? null;
}

const SOURCE_WORDS = words({
  facebook: ['facebook', 'fb', 'facebook page', 'page', 'ফেসবুক', 'পেজ'],
  website: ['website', 'web', 'site', 'online store', 'ওয়েবসাইট'],
  phone: ['phone', 'call', 'phone call', 'ফোন', 'কল'],
  walk_in: ['walk in', 'walk-in', 'shop', 'store', 'showroom', 'দোকান', 'শোরুম'],
  whatsapp: ['whatsapp', 'whats app', 'হোয়াটসঅ্যাপ'],
  messenger: ['messenger', 'inbox', 'মেসেঞ্জার', 'ইনবক্স'],
  instagram: ['instagram', 'insta', 'ig', 'ইনস্টাগ্রাম'],
  other: ['other', 'অন্যান্য'],
});
export function sourceOf(input: string): OrderSource | null {
  const key = normalizeKey(input);
  return (SOURCE_WORDS.get(key) as OrderSource | undefined) ?? null;
}

// ---------------------------------------------------------------- products cell

export interface ProductItem {
  title: string;
  quantity: number;
  /** The words in brackets after the name: "Panjabi (M, Red)". */
  variant: string | null;
}

const QTY_WORD = '(?:pcs?|pieces?|টি|টা|ta|ti|পিস)';
const QTY_AFTER = [
  new RegExp(`^(.+?)\\s*[x×*]\\s*(\\d+)\\s*${QTY_WORD}?$`, 'iu'),
  new RegExp(`^(.+?)\\s*[-–:(]\\s*(\\d+)\\s*${QTY_WORD}\\)?$`, 'iu'),
  new RegExp(`^(.+?)\\s+(\\d+)\\s*${QTY_WORD}$`, 'iu'),
];
const QTY_BEFORE = new RegExp(`^(\\d+)\\s*(?:${QTY_WORD}|[x×*])\\s*(.+)$`, 'iu');

/** Splits at commas, semicolons, pluses and new lines outside brackets, never inside a number. */
function splitItems(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let part = '';
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i] ?? '';
    if (c === '(' || c === '[') depth += 1;
    if ((c === ')' || c === ']') && depth > 0) depth -= 1;
    const between = /\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? '');
    if (depth === 0 && /[,;+\n|]/.test(c) && !(c === ',' && between)) {
      out.push(part);
      part = '';
    } else part += c;
  }
  out.push(part);
  return out.map((p) => cleanText(p)).filter(Boolean);
}

/** One product cell's items: "Cotton Panjabi (M) x2, Silk Saree" is two. */
export function parseProductCell(input: string): ProductItem[] {
  return splitItems(toLatinDigits(input)).map((raw) => {
    let title = raw;
    let quantity = 1;
    const before = QTY_BEFORE.exec(title);
    const after = before ? null : QTY_AFTER.map((r) => r.exec(title)).find(Boolean);
    if (before) {
      quantity = Number(before[1]);
      title = before[2] ?? title;
    } else if (after) {
      title = after[1] ?? title;
      quantity = Number(after[2]);
    }
    let variant: string | null = null;
    const bracket = /^(.+?)\s*[([]([^()[\]]+)[)\]]$/u.exec(title.trim());
    if (bracket?.[1] && bracket[2]) {
      title = bracket[1];
      variant = cleanText(bracket[2].replace(/^(size|color|colour|সাইজ|রং)\s*[:=-]\s*/iu, ''));
    }
    return { title: cleanText(title).slice(0, 200), quantity, variant: variant || null };
  });
}

// ---------------------------------------------------------------- schema

const importOrderLine = z
  .object({
    row: z.int().min(1),
    title: z.string().min(1).max(200),
    sku: z.string().max(100).nullable(),
    /** The variant's option labels as written ("M / Red"), matched against the store's. */
    variant: z.string().max(200).nullable(),
    quantity: z.int().min(1).max(ORDER_IMPORT_LIMITS.quantity),
    unitPrice: z.int().min(0),
    /** The cost of one, from the sheet; null takes the variant's cost today. */
    costPrice: z.int().min(0).nullable(),
  })
  .strict();
export type ImportOrderLine = z.infer<typeof importOrderLine>;

export const importOrder = z
  .object({
    row: z.int().min(1),
    /** The old system's order number, kept to find the order and to skip it on a second import. */
    number: z.string().min(1).max(50).nullable(),
    placedAt: z.iso.datetime({ offset: true }),
    customer: importCustomer,
    status: z.enum(['completed', 'cancelled', 'fake', 'returned']),
    payment: z.enum(['cod', ...MANUAL_METHODS]),
    source: z.enum(ORDER_SOURCES),
    lines: z.array(importOrderLine).min(1).max(ORDER_IMPORT_LIMITS.lines),
    deliveryFee: z.int().min(0),
    discount: z.int().min(0),
    note: z.string().max(500).nullable(),
  })
  .strict()
  .refine((o) => o.discount <= o.lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0), {
    message: 'the discount is more than the products’ total',
    path: ['discount'],
  });
export type ImportOrder = z.infer<typeof importOrder>;

export const orderSubtotal = (order: Pick<ImportOrder, 'lines'>) =>
  order.lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
export const orderTotal = (order: Pick<ImportOrder, 'lines' | 'deliveryFee' | 'discount'>) =>
  orderSubtotal(order) - order.discount + order.deliveryFee;

// ---------------------------------------------------------------- rows

export interface OrderProblem {
  row: number;
  field: OrderField;
  code: string;
  message: string;
  key: ImportMessageKey;
  params?: Record<string, string | number>;
}
const problem = (
  row: number,
  field: OrderField,
  code: string,
  key: ImportMessageKey,
  params?: Record<string, string | number>,
): OrderProblem => ({
  row,
  field,
  code,
  message: importMessage(key, params),
  key,
  ...(params ? { params } : {}),
});

interface RowItem {
  title: string;
  sku: string | null;
  variant: string | null;
  quantity: number;
  unitPrice: number | null;
  costPrice: number | null;
}

/** One spreadsheet row, read: the order's part and its products. */
export interface OrderRow {
  row: number;
  number: string | null;
  placedAt: string | null;
  phone: string | null;
  customer: ImportCustomer | null;
  items: RowItem[];
  /** The row's price column when its cell names several products: shared between them. */
  rowAmount: number | null;
  /** The row's total column, kept to tell an order's total from each line's amount. */
  total: number | null;
  deliveryFee: number | null;
  discount: number | null;
  status: ImportedStatus | null;
  payment: ImportedPayment | null;
  source: OrderSource | null;
  note: string | null;
  /** Nothing but products: another line of the order above. */
  continues: boolean;
  errors: OrderProblem[];
  warnings: OrderProblem[];
}

export interface OrderParseContext {
  dateOrder: DateOrder;
}

/** The context a sheet's rows are read in: which way round its dates are. */
export function orderContext(
  rows: readonly (readonly unknown[])[],
  columns: OrderColumns,
): OrderParseContext {
  const col = columns.date;
  return {
    dateOrder:
      col === undefined ? 'dmy' : dateOrderOf(rows.map((r) => String(r[col] ?? '').trim())),
  };
}

/** One spreadsheet row of an order sheet, read. */
export function parseOrderRow(
  cells: readonly unknown[],
  columns: OrderColumns,
  row: number,
  context: OrderParseContext = { dateOrder: 'dmy' },
): OrderRow {
  const text = (i: number | undefined) => {
    const v = i === undefined ? undefined : cells[i];
    return v === undefined || v === null ? '' : String(v).trim();
  };
  const cell = (f: Exclude<OrderField, 'variant'>) => text(columns[f]);
  const errors: OrderProblem[] = [];
  const warnings: OrderProblem[] = [];
  const amount = (
    f: 'unitPrice' | 'lineAmount' | 'deliveryCharge' | 'discount' | 'total' | 'cost',
  ) => {
    const raw = cell(f);
    if (!raw || /^[-–—]+$/u.test(raw)) return null;
    const value = parseAmount(raw);
    if (value === null || value < 0) {
      errors.push(problem(row, f, 'invalid', 'orderAmount'));
      return null;
    }
    return value;
  };

  const number = cell('number').slice(0, 50) || null;
  const rawDate = cell('date');
  let placedAt: string | null = null;
  if (rawDate) {
    placedAt = parseOrderDate(rawDate, context.dateOrder);
    if (!placedAt) errors.push(problem(row, 'date', 'invalid', 'orderDate'));
  }

  // Who ordered: the customer import's own reading of these columns.
  const customerColumns: Partial<Record<CustomerField, number>> = {};
  for (const f of CUSTOMER_PART) if (columns[f] !== undefined) customerColumns[f] = columns[f];
  const hasCustomer = CUSTOMER_PART.some((f) => cell(f));
  let customer: ImportCustomer | null = null;
  let phone: string | null = null;
  if (hasCustomer) {
    const read = parseCustomerRow(cells, customerColumns, row);
    customer = read.customer;
    phone = customer?.phone ?? null;
    for (const p of read.errors) {
      errors.push(problem(row, p.field as OrderField, p.code, p.key, p.params));
    }
    for (const p of read.warnings) {
      warnings.push(problem(row, p.field as OrderField, p.code, p.key, p.params));
    }
  }

  // The products.
  const productText = cell('product');
  const sku = cell('sku').slice(0, 100) || null;
  const variantText = (columns.variant ?? [])
    .map((i) => text(i))
    .filter(Boolean)
    .join(' / ')
    .slice(0, 200);
  const unitPrice = amount('unitPrice');
  const lineAmount = amount('lineAmount');
  const costPrice = amount('cost');
  const rawQty = cell('quantity');
  let quantity: number | null = null;
  if (rawQty) {
    quantity = parseInteger(rawQty.replace(/\s*(pcs?|pieces?|টি|টা|পিস)$/iu, ''));
    if (quantity === null || quantity < 1 || quantity > ORDER_IMPORT_LIMITS.quantity) {
      errors.push(
        problem(row, 'quantity', 'invalid', 'orderQuantity', { max: ORDER_IMPORT_LIMITS.quantity }),
      );
      quantity = null;
    }
  }
  let items: RowItem[] = [];
  let rowAmount: number | null = null;
  const parsed = productText ? parseProductCell(productText) : [];
  if (parsed.length > 1) {
    // Several products in one cell: a price column is the row's, shared out.
    items = parsed.map((p) => ({
      title: p.title,
      sku: null,
      variant: p.variant,
      quantity: p.quantity,
      unitPrice: null,
      costPrice: null,
    }));
    rowAmount = lineAmount ?? unitPrice;
  } else if (parsed.length === 1 || sku) {
    const one = parsed[0];
    const qty = quantity ?? one?.quantity ?? 1;
    let price = unitPrice;
    if (price === null && lineAmount !== null) price = Math.round(lineAmount / qty);
    items = [
      {
        title: one?.title || sku || '',
        sku,
        variant: variantText || one?.variant || null,
        quantity: qty,
        unitPrice: price,
        costPrice,
      },
    ];
  }
  if (items.length > ORDER_IMPORT_LIMITS.lines) {
    errors.push(
      problem(row, 'product', 'too_many', 'orderTooManyLines', { max: ORDER_IMPORT_LIMITS.lines }),
    );
  }

  const rawStatus = cell('status');
  const status = orderStatusOf(rawStatus);
  if (status === null) errors.push(problem(row, 'status', 'invalid', 'orderStatus'));
  const rawPayment = cell('payment');
  let payment = paymentOf(rawPayment);
  if (payment === null) {
    warnings.push(problem(row, 'payment', 'unknown', 'orderPayment'));
    payment = 'cod';
  }
  const rawSource = cell('source');
  const source = rawSource ? sourceOf(rawSource) : null;
  if (rawSource && !source) warnings.push(problem(row, 'source', 'unknown', 'orderSource'));

  const total = amount('total');
  const deliveryFee = amount('deliveryCharge');
  const discount = amount('discount');
  const note = cell('note').slice(0, 500) || null;
  const continues =
    !number && !rawDate && !hasCustomer && items.length > 0 && !rawStatus && total === null;
  return {
    row,
    number,
    placedAt,
    phone,
    customer,
    items,
    rowAmount,
    total,
    deliveryFee,
    discount,
    status: rawStatus ? status : null,
    payment: rawPayment ? payment : null,
    source,
    note,
    continues,
    errors,
    warnings,
  };
}

// ---------------------------------------------------------------- orders

export interface GroupOptions {
  /** What a pending or shipped order becomes: completed history, or left out. */
  open: 'completed' | 'skip';
  /** The source of an order whose sheet names none. */
  source: OrderSource;
  /** Now, to refuse a date in the future. */
  now?: Date;
}

export interface GroupedOrders {
  orders: ImportOrder[];
  errors: OrderProblem[];
  warnings: OrderProblem[];
  /** Orders not delivered yet, left out by the wizard's choice. */
  skippedOpen: number;
  /** Orders with a problem, left out until it is fixed. */
  failed: number;
}

const taka = (poisha: number) => amountToDecimal(poisha);

/**
 * Rows as orders. Rows with one order number are one order; without numbers,
 * rows with one date and phone are; a row of nothing but products continues
 * the order above. Lines without a price share what the order's total leaves
 * for them, by quantity. A total below the lines is a discount; above them,
 * the delivery charge when the sheet gives none. Orders come out oldest
 * first, so new order numbers follow their dates.
 */
export function groupOrders(rows: readonly OrderRow[], options: GroupOptions): GroupedOrders {
  const now = options.now ?? new Date();
  const groups: OrderRow[][] = [];
  const byKey = new Map<string, OrderRow[]>();
  let last: OrderRow[] | undefined;
  for (const r of rows) {
    if (r.continues && last) {
      last.push(r);
      continue;
    }
    const key = r.number
      ? `#${normalizeKey(r.number)}`
      : r.placedAt && r.phone
        ? `${r.placedAt.slice(0, 10)}|${r.phone}`
        : null;
    const found = key ? byKey.get(key) : undefined;
    if (found) {
      found.push(r);
      last = found;
      continue;
    }
    const group = [r];
    groups.push(group);
    if (key) byKey.set(key, group);
    last = group;
  }

  const orders: ImportOrder[] = [];
  const errors: OrderProblem[] = [];
  const warnings: OrderProblem[] = [];
  let skippedOpen = 0;
  let failed = 0;
  for (const group of groups) {
    const first = group[0];
    if (!first) continue;
    const own: OrderProblem[] = group.flatMap((r) => r.errors);
    const notes: OrderProblem[] = group.flatMap((r) => r.warnings);
    const pick = <K extends keyof OrderRow>(k: K): OrderRow[K] | null => {
      for (const r of group) if (r[k] !== null && r[k] !== undefined) return r[k];
      return null;
    };
    const customer = pick('customer');
    const placedAt = pick('placedAt');
    const hasDateError = own.some((p) => p.field === 'date');
    if (!customer && !own.some((p) => p.field === 'phone' || p.field === 'name')) {
      own.push(problem(first.row, 'phone', 'required', 'customerPhone'));
    }
    if (!placedAt && !hasDateError) own.push(problem(first.row, 'date', 'required', 'orderDate'));
    if (placedAt && !hasDateError) {
      const at = Date.parse(placedAt);
      if (at > now.getTime() + 86_400_000 || at < Date.UTC(2000, 0, 1)) {
        own.push(problem(first.row, 'date', 'invalid', 'orderDateRange'));
      }
    }
    for (const r of group.slice(1)) {
      if (r.phone && customer && r.phone !== customer.phone) {
        notes.push(problem(r.row, 'phone', 'differs', 'orderPhoneDiffers', { row: first.row }));
      }
    }

    // Lines, with a price each where the sheet gives one.
    const items = group.flatMap((r) =>
      r.items.map((item) => ({ ...item, row: r.row, rowAmount: r.rowAmount })),
    );
    if (!items.length && !own.some((p) => p.field === 'product')) {
      own.push(problem(first.row, 'product', 'required', 'orderProduct'));
    }
    if (items.length > ORDER_IMPORT_LIMITS.lines) {
      own.push(
        problem(first.row, 'product', 'too_many', 'orderTooManyLines', {
          max: ORDER_IMPORT_LIMITS.lines,
        }),
      );
    }
    // Rows of one order each with its own amount in the total column, and no
    // prices: each row's amount is its line's.
    const totals = group.map((r) => r.total);
    const perLine =
      group.length > 1 &&
      items.every((i) => i.unitPrice === null && i.rowAmount === null) &&
      group.every((r) => r.items.length > 0 && r.total !== null) &&
      new Set(totals).size > 1;
    const total = perLine ? null : pick('total');
    if (perLine) {
      for (const r of group) {
        const share = r.total ?? 0;
        const units = r.items.reduce((s, i) => s + i.quantity, 0);
        for (const item of items.filter((i) => i.row === r.row)) {
          item.rowAmount = null;
          item.unitPrice = units ? Math.round(share / units) : 0;
        }
      }
    }
    // A row's amount shared between the products named in its one cell.
    for (const r of group) {
      const mine = items.filter(
        (i) => i.row === r.row && i.rowAmount !== null && i.unitPrice === null,
      );
      if (!mine.length || r.rowAmount === null) continue;
      shareOut(r.rowAmount, mine);
      notes.push(problem(r.row, 'unitPrice', 'shared', 'orderPricesShared'));
    }
    let deliveryFee = pick('deliveryFee');
    let discount = pick('discount') ?? 0;
    const priceless = items.filter((i) => i.unitPrice === null);
    if (priceless.length) {
      const known = items.reduce((s, i) => s + (i.unitPrice ?? 0) * i.quantity, 0);
      const left = total === null ? null : total - (deliveryFee ?? 0) + discount - known;
      if (left === null || left <= 0) {
        own.push(problem(priceless[0]?.row ?? first.row, 'total', 'required', 'orderNoPrice'));
      } else {
        shareOut(left, priceless);
        if (items.length > 1)
          notes.push(problem(first.row, 'total', 'shared', 'orderPricesShared'));
      }
    }
    const subtotal = items.reduce((s, i) => s + (i.unitPrice ?? 0) * i.quantity, 0);
    if (total !== null && !own.length) {
      const computed = subtotal - discount + (deliveryFee ?? 0);
      const diff = computed - total;
      if (diff > 0) {
        discount += diff;
        // A few poisha from sharing a total out is no news.
        if (diff >= 100) {
          notes.push(
            problem(first.row, 'total', 'discount', 'orderDiscountFromTotal', {
              amount: taka(diff),
            }),
          );
        }
      } else if (diff < 0 && deliveryFee === null) {
        deliveryFee = -diff;
        notes.push(
          problem(first.row, 'total', 'delivery', 'orderDeliveryFromTotal', {
            amount: taka(-diff),
          }),
        );
      } else if (diff < 0) {
        own.push(
          problem(first.row, 'total', 'mismatch', 'orderTotalMismatch', {
            total: taka(total),
            computed: taka(computed),
          }),
        );
      }
    }
    if (discount > subtotal && !own.length) {
      own.push(problem(first.row, 'discount', 'invalid', 'orderDiscountTooBig'));
    }

    let status = pick('status') ?? 'completed';
    if (status === 'open') {
      if (options.open === 'skip') {
        skippedOpen += 1;
        notes.push(problem(first.row, 'status', 'skipped', 'orderOpenSkipped'));
        warnings.push(...notes);
        continue;
      }
      notes.push(problem(first.row, 'status', 'completed', 'orderOpenCompleted'));
      status = 'completed';
    }
    if (own.length || !customer || !placedAt) {
      failed += 1;
      errors.push(...own);
      warnings.push(...notes);
      continue;
    }
    warnings.push(...notes);
    orders.push({
      row: first.row,
      number: pick('number'),
      placedAt,
      customer,
      status,
      payment: pick('payment') ?? 'cod',
      source: pick('source') ?? options.source,
      lines: items.map((i) => ({
        row: i.row,
        title: i.title || i.sku || '',
        sku: i.sku,
        variant: i.variant,
        quantity: i.quantity,
        unitPrice: i.unitPrice ?? 0,
        costPrice: i.costPrice,
      })),
      deliveryFee: deliveryFee ?? 0,
      discount,
      note:
        group
          .map((r) => r.note)
          .filter((n): n is string => !!n)
          .join('\n')
          .slice(0, 500) || null,
    });
  }
  orders.sort((a, b) => Date.parse(a.placedAt) - Date.parse(b.placedAt) || a.row - b.row);
  return { orders, errors, warnings, skippedOpen, failed };
}

/** `amount` shared between `items` by quantity, as a whole-poisha price each. */
function shareOut(amount: number, items: { quantity: number; unitPrice: number | null }[]) {
  const units = items.reduce((s, i) => s + i.quantity, 0);
  let given = 0;
  let unitsSoFar = 0;
  for (const item of items) {
    unitsSoFar += item.quantity;
    // Cumulative, so the line totals add up to the amount but for rounding a price.
    const upTo = Math.round((amount * unitsSoFar) / units);
    item.unitPrice = Math.round((upTo - given) / item.quantity);
    given = upTo;
  }
}
