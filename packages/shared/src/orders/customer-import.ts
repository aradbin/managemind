// Customer imports (phase-4-plan §3.10, generic-import-plan §4.6): rows from
// CSV or Excel, matched by phone. Headers are recognized in English, Bangla
// and Banglish, and WooCommerce's customer export works as it is. Districts
// and areas are matched by name in either language, from their own columns
// or found in a whole address written in one cell; a row whose area isn't
// found keeps its address as text in the note and gets a warning, since
// couriers need the area. Rows with the same phone are one customer, with
// each of their addresses. A Facebook seller's order sheet is read for its
// customers; its orders come with order history (§4.7).
import { z } from 'zod';
import { type ImportMessageKey, importMessage } from '../catalog/import';
import { headerText, normalizeKey, normalizeTag } from '../catalog/text';
import { type Area, GEOGRAPHY, geoIndex } from '../geo/index';
import { normalizePhone } from '../phone';

export const CUSTOMER_IMPORT_LIMITS = { rows: 20_000, chunk: 500 } as const;

/** Header aliases, matched as `headerText` reads them; the first matching column wins. */
const HEADERS = {
  name: [
    'name',
    'full name',
    'customer name',
    'customer full name',
    'customer',
    'client',
    'client name',
    'buyer',
    'buyer name',
    'contact name',
    'billing name',
    'shipping name',
    'recipient name',
    'receiver name',
    'নাম',
    'পুরো নাম',
    'ক্রেতা',
    'ক্রেতার নাম',
    'গ্রাহক',
    'গ্রাহকের নাম',
    'কাস্টমার',
    'কাস্টমারের নাম',
    'nam',
    'naam',
    'kreta',
    'kretar nam',
    'grahok',
    'grahoker nam',
    'customer er nam',
    'customer nam',
    'recipient',
    'recipient name',
    'receiver',
    'receiver name',
    'প্রাপকের নাম',
    'প্রাপক',
  ],
  firstName: ['first name', 'billing first name', 'shipping first name'],
  lastName: ['last name', 'billing last name', 'shipping last name'],
  phone: [
    'phone',
    'mobile',
    'phone number',
    'mobile number',
    'phone no',
    'mobile no',
    'contact',
    'contact no',
    'contact number',
    'cell',
    'cell phone',
    'whatsapp',
    'whatsapp number',
    'customer phone',
    'customer mobile',
    'billing phone',
    'shipping phone',
    'ফোন',
    'মোবাইল',
    'ফোন নম্বর',
    'ফোন নাম্বার',
    'মোবাইল নম্বর',
    'মোবাইল নাম্বার',
    'মোবাইল নং',
    'নম্বর',
    'নাম্বার',
    'mobile nambar',
    'mobile nombor',
    'phone nambar',
    'nambar',
    'number',
    'ph',
    'ph no',
    'contact info',
    'recipient phone',
    'receiver phone',
    'যোগাযোগ',
    'যোগাযোগ নম্বর',
    'হোয়াটসঅ্যাপ',
  ],
  email: [
    'email',
    'e mail',
    'email address',
    'email id',
    'mail',
    'billing email',
    'ইমেইল',
    'ই মেইল',
  ],
  address: [
    'address',
    'street',
    'address line',
    'address 1',
    'full address',
    'customer address',
    'delivery address',
    'shipping address',
    'shipping address 1',
    'billing address 1',
    'ঠিকানা',
    'পূর্ণ ঠিকানা',
    'বিস্তারিত ঠিকানা',
    'ডেলিভারি ঠিকানা',
    'thikana',
    'thikana o area',
    'delivery thikana',
    'location',
    'customer location',
    'recipient address',
    'লোকেশন',
    'প্রাপকের ঠিকানা',
  ],
  address2: ['address 2', 'billing address 2', 'shipping address 2'],
  area: [
    'area',
    'thana',
    'upazila',
    'police station',
    'city',
    'billing city',
    'shipping city',
    'থানা',
    'উপজেলা',
    'এলাকা',
    'elaka',
    'upojela',
    'zone',
    'এরিয়া',
  ],
  district: [
    'district',
    'zilla',
    'zila',
    'billing state',
    'shipping state',
    'state',
    'জেলা',
    'jela',
    'zela',
  ],
  division: ['division', 'বিভাগ'],
  tags: ['tags', 'tag', 'group', 'groups', 'ট্যাগ'],
  note: [
    'note',
    'notes',
    'comment',
    'comments',
    'remarks',
    'remark',
    'নোট',
    'মন্তব্য',
    'customer note',
  ],
} as const;
export type CustomerField = keyof typeof HEADERS;

/** The fields in the order the matching menu lists them, in two groups. */
export const CUSTOMER_FIELDS: readonly { field: CustomerField; group: 'basic' | 'more' }[] = [
  { field: 'name', group: 'basic' },
  { field: 'phone', group: 'basic' },
  { field: 'address', group: 'basic' },
  { field: 'area', group: 'basic' },
  { field: 'district', group: 'basic' },
  { field: 'firstName', group: 'more' },
  { field: 'lastName', group: 'more' },
  { field: 'email', group: 'more' },
  { field: 'address2', group: 'more' },
  { field: 'division', group: 'more' },
  { field: 'tags', group: 'more' },
  { field: 'note', group: 'more' },
];

/**
 * An order sheet's own columns: a seller's sheet with these is an order
 * sheet, read for its customers now and for its orders with §4.7.
 */
const ORDER_HEADERS = {
  date: ['date', 'order date', 'তারিখ', 'অর্ডারের তারিখ', 'tarikh', 'tarik'],
  product: [
    'product',
    'products',
    'product name',
    'product details',
    'item',
    'items',
    'order',
    'order details',
    'পণ্য',
    'পণ্যের নাম',
    'প্রোডাক্ট',
    'অর্ডার',
    'অর্ডারের বিবরণ',
    'ki nilo',
    'কি নিলো',
    'কী নিলো',
    'কি নিল',
    'কী নিল',
    'কি নিয়েছে',
    'অর্ডার আইটেম',
  ],
  quantity: ['qty', 'quantity', 'pcs', 'পরিমাণ', 'পিস', 'সংখ্যা'],
  amount: [
    'amount',
    'total',
    'total amount',
    'price',
    'bill',
    'cod',
    'cod amount',
    'collect amount',
    'টাকা',
    'মূল্য',
    'দাম',
    'মোট',
    'মোট টাকা',
    'dam',
    'taka',
  ],
  status: ['status', 'order status', 'delivery status', 'স্ট্যাটাস', 'অবস্থা'],
  orderId: [
    'order id',
    'order no',
    'order number',
    'invoice',
    'invoice no',
    'অর্ডার নং',
    'অর্ডার নম্বর',
  ],
  deliveryCharge: ['delivery charge', 'delivery fee', 'shipping charge', 'ডেলিভারি চার্জ'],
} as const;
export type OrderSheetField = keyof typeof ORDER_HEADERS;
const ORDER_KEYS = new Map<OrderSheetField, ReadonlySet<string>>(
  (Object.entries(ORDER_HEADERS) as [OrderSheetField, readonly string[]][]).map(
    ([field, aliases]) => [field, new Set(aliases.map(headerText))],
  ),
);

/** The order columns of a sheet: each column's order field, or null. */
export function orderSheetColumns(headers: readonly string[]): (OrderSheetField | null)[] {
  return headers.map((h) => {
    const key = headerText(String(h ?? ''));
    for (const [field, keys] of ORDER_KEYS) if (keys.has(key)) return field;
    return null;
  });
}

/**
 * Whether the sheet is a list of orders (a Facebook seller's order sheet):
 * a phone column and at least two order columns, one of them the product
 * or the amount.
 */
export function isOrderSheet(headers: readonly string[]): boolean {
  const order = orderSheetColumns(headers);
  const found = new Set(order.filter((f): f is OrderSheetField => f !== null));
  return (
    mapCustomerHeaders(headers).phone !== undefined &&
    found.size >= 2 &&
    (found.has('product') || found.has('amount'))
  );
}

const HEADER_KEYS = new Map<CustomerField, ReadonlySet<string>>(
  (Object.entries(HEADERS) as [CustomerField, readonly string[]][]).map(([field, aliases]) => [
    field,
    new Set(aliases.map(headerText)),
  ]),
);

/** A column's choice in the matching screen: a customer field, or left out. */
export type CustomerChoice = CustomerField | null;

const isPhoneColumn = (rows: readonly (readonly unknown[])[], col: number) => {
  const cells = rows
    .slice(0, 200)
    .map((r) => String(r[col] ?? '').trim())
    .filter(Boolean);
  return cells.length >= 2 && cells.filter((c) => normalizePhone(c)).length >= cells.length * 0.8;
};

/**
 * Each column's field, from its header; with the rows, a column of mobile
 * numbers is the phone when no header says so.
 */
export function matchCustomerColumns(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[] = [],
): CustomerChoice[] {
  const choices: CustomerChoice[] = headers.map(() => null);
  for (const [field, i] of Object.entries(mapCustomerHeaders(headers)) as [
    CustomerField,
    number,
  ][]) {
    choices[i] = field;
  }
  if (!choices.includes('phone')) {
    const i = headers.findIndex((_, col) => choices[col] === null && isPhoneColumn(rows, col));
    if (i >= 0) choices[i] = 'phone';
  }
  return choices;
}

/** The matching screen's choices as the parser takes them: each field's column. */
export function customerColumns(
  choices: readonly CustomerChoice[],
): Partial<Record<CustomerField, number>> {
  const out: Partial<Record<CustomerField, number>> = {};
  choices.forEach((field, i) => {
    if (field && out[field] === undefined) out[field] = i;
  });
  return out;
}

/** Which column holds each field, from the header row. */
export function mapCustomerHeaders(
  headers: readonly string[],
): Partial<Record<CustomerField, number>> {
  const keys = headers.map((h) => headerText(String(h ?? '')));
  const out: Partial<Record<CustomerField, number>> = {};
  for (const field of Object.keys(HEADERS) as CustomerField[]) {
    const i = keys.findIndex((h) => HEADER_KEYS.get(field)?.has(h));
    if (i >= 0) out[field] = i;
  }
  return out;
}

const fold = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/\b(sadar|thana|upazila|district|zila|zilla)\b/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

let byName: { districts: Map<string, number>; areas: Map<string, Area[]> } | undefined;
function names() {
  if (byName) return byName;
  const districts = new Map<string, number>();
  for (const d of GEOGRAPHY.districts) {
    districts.set(fold(d.en), d.id);
    districts.set(fold(d.bn), d.id);
  }
  // Old spellings people still type.
  for (const [old, code] of [
    ['comilla', 'cumilla'],
    ['chittagong', 'chattogram'],
    ['barisal', 'barishal'],
    ['jessore', 'jashore'],
    ['bogra', 'bogura'],
    ['coxsbazar', 'coxs-bazar'],
  ] as const) {
    const d = GEOGRAPHY.districts.find((x) => x.code === code);
    if (d) districts.set(old, d.id);
  }
  const areas = new Map<string, Area[]>();
  for (const a of GEOGRAPHY.areas) {
    if (a.active === false) continue;
    for (const n of [fold(a.en), fold(a.bn)]) areas.set(n, [...(areas.get(n) ?? []), a]);
  }
  byName = { districts, areas };
  return byName;
}

type Place = { divisionId: number; districtId: number; areaId: number };
const placeOf = (area: Area): Place | null => {
  const d = geoIndex().district(area.districtId);
  return d ? { divisionId: d.divisionId, districtId: d.id, areaId: area.id } : null;
};

/**
 * A place found in a whole address written in one cell ("House 5, Mirpur
 * 10, Dhaka"): the district it names (or `district`, from its own column)
 * and an area of that district it names, the last one written. Without a
 * district, only when every area it names is one and the same, so "3rd
 * tala, Mirpur" isn't taken for Tala in Satkhira.
 */
export function matchPlaceInText(text: string, district?: string): Place | null {
  const n = names();
  const found: { key: string; areas: Area[] }[] = [];
  const districts: number[] = [];
  for (const part of text.split(/[,\n;|।/()]+|\s-\s/u)) {
    const words = part.split(/\s+/u).filter(Boolean);
    for (let size = 3; size >= 1; size -= 1) {
      for (let at = 0; at + size <= words.length; at += 1) {
        const key = fold(words.slice(at, at + size).join(' '));
        // Too short to be a name, or a house or road number.
        if (key.replace(/\p{M}/gu, '').length < 2 || /^\d+$/.test(key)) continue;
        const d = n.districts.get(key);
        if (d) districts.push(d);
        const areas = n.areas.get(key);
        if (areas) found.push({ key, areas });
      }
    }
  }
  const districtId = (district ? n.districts.get(fold(district)) : undefined) ?? districts.at(-1);
  if (districtId) {
    // An area named like its district (Cumilla Sadar) only when no other is named.
    const inDistrict = found
      .map((f) => ({ ...f, area: f.areas.find((a) => a.districtId === districtId) }))
      .filter((f): f is typeof f & { area: Area } => f.area !== undefined);
    const own = inDistrict.filter((f) => !n.districts.has(f.key));
    const hit = (own.at(-1) ?? inDistrict.at(-1))?.area;
    return hit ? placeOf(hit) : null;
  }
  const ids = new Set(found.flatMap((f) => f.areas.map((a) => a.id)));
  if (ids.size !== 1) return null;
  const only = found[0]?.areas[0];
  return only ? placeOf(only) : null;
}

/**
 * A place from names: the district and the area within it, or an area
 * whose name is unique in the country when no district is given.
 */
export function matchPlace(
  area: string | undefined,
  district: string | undefined,
): { divisionId: number; districtId: number; areaId: number } | null {
  if (!area?.trim()) return null;
  const n = names();
  const districtId = district ? n.districts.get(fold(district)) : undefined;
  const candidates = n.areas.get(fold(area)) ?? [];
  let hit: Area | undefined;
  if (districtId) hit = candidates.find((a) => a.districtId === districtId);
  else if (candidates.length === 1) hit = candidates[0];
  // "Dhaka" as the area with no thana: no single area to pick.
  if (!hit) return null;
  const d = geoIndex().district(hit.districtId);
  return d ? { divisionId: d.divisionId, districtId: d.id, areaId: hit.id } : null;
}

/** The addresses a customer can have (phase-4-plan §3.3). */
export const ADDRESSES_PER_CUSTOMER = 10;

const importAddress = z
  .object({
    divisionId: z.int(),
    districtId: z.int(),
    areaId: z.int(),
    line: z.string().min(1).max(250),
  })
  .strict();
export type ImportAddress = z.infer<typeof importAddress>;

export const importCustomer = z
  .object({
    row: z.int().min(1),
    phone: z.string().regex(/^\+8801[3-9]\d{8}$/),
    name: z.string().min(1).max(100),
    email: z.email().max(254).nullable(),
    tags: z.array(z.string().max(50)).max(20),
    note: z.string().max(2000).nullable(),
    /** The first is the default when the customer has none yet. */
    addresses: z.array(importAddress).max(ADDRESSES_PER_CUSTOMER),
  })
  .strict();
export type ImportCustomer = z.infer<typeof importCustomer>;

/** A row's problem: the field, a code, the English words and their key for the admin. */
export interface CustomerProblem {
  field: string;
  code: string;
  message: string;
  key: ImportMessageKey;
  params?: Record<string, string | number>;
}
const problem = (
  field: string,
  code: string,
  key: ImportMessageKey,
  params?: Record<string, string | number>,
): CustomerProblem => ({
  field,
  code,
  message: importMessage(key, params),
  key,
  ...(params ? { params } : {}),
});

export interface CustomerRowResult {
  customer: ImportCustomer | null;
  errors: CustomerProblem[];
  warnings: CustomerProblem[];
}

/** One spreadsheet row as a customer to import, with its errors and warnings. */
export function parseCustomerRow(
  cells: readonly unknown[],
  columns: Partial<Record<CustomerField, number>>,
  row: number,
): CustomerRowResult {
  const cell = (f: CustomerField) => {
    const i = columns[f];
    const v = i === undefined ? undefined : cells[i];
    return v === undefined || v === null ? '' : String(v).trim();
  };
  const errors: CustomerProblem[] = [];
  const warnings: CustomerProblem[] = [];
  const phone = normalizePhone(cell('phone'));
  if (!phone) errors.push(problem('phone', 'invalid', 'customerPhone'));
  const name = (
    cell('name') || [cell('firstName'), cell('lastName')].filter(Boolean).join(' ')
  ).slice(0, 100);
  if (!name) errors.push(problem('name', 'required', 'customerName'));
  const rawEmail = cell('email').toLowerCase();
  const email = rawEmail && z.email().safeParse(rawEmail).success ? rawEmail : null;
  if (rawEmail && !email) warnings.push(problem('email', 'invalid', 'customerEmail'));
  const tags = [
    ...new Set(
      cell('tags')
        .split(/[,;|]/)
        .map((t) => normalizeTag(t))
        .filter((t): t is string => t !== null),
    ),
  ].slice(0, 20);
  let note = cell('note') || null;
  const line = [cell('address'), cell('address2')].filter(Boolean).join(', ').slice(0, 250);
  const addresses: ImportAddress[] = [];
  if (line || cell('area')) {
    // The area's own column first, then the whole address read for it.
    const text = [line, cell('area'), cell('district'), cell('division')]
      .filter(Boolean)
      .join(', ');
    const place =
      matchPlace(cell('area'), cell('district')) ??
      matchPlaceInText(text, cell('district') || undefined);
    if (place) addresses.push({ ...place, line: line || cell('area').slice(0, 250) });
    else {
      note = [note, `Address: ${text}`].filter(Boolean).join('\n').slice(0, 2000);
      warnings.push(
        problem(columns.area === undefined ? 'address' : 'area', 'unmatched', 'customerArea'),
      );
    }
  }
  if (errors.length || !phone) return { customer: null, errors, warnings };
  return { customer: { row, phone, name, email, tags, note, addresses }, errors, warnings };
}

const sameText = (a: string, b: string) => normalizeKey(a) === normalizeKey(b);

/**
 * Rows with the same phone as one customer (F16), on the row it first
 * appears: its first name and email, every tag and note, and each address,
 * up to 10, the first being the default. A different name on a later row
 * and an address past the tenth are warnings on that row.
 */
export function groupCustomers(rows: readonly ImportCustomer[]): {
  customers: ImportCustomer[];
  warnings: (CustomerProblem & { row: number })[];
  /** Rows that joined a customer from an earlier row. */
  combined: number;
} {
  const byPhone = new Map<string, ImportCustomer>();
  const warnings: (CustomerProblem & { row: number })[] = [];
  let combined = 0;
  for (const row of rows) {
    const first = byPhone.get(row.phone);
    if (!first) {
      byPhone.set(row.phone, { ...row, tags: [...row.tags], addresses: [...row.addresses] });
      continue;
    }
    combined += 1;
    if (!sameText(first.name, row.name)) {
      warnings.push({
        row: row.row,
        ...problem('name', 'name_differs', 'customerNameDiffers', {
          name: first.name,
          row: first.row,
        }),
      });
    }
    first.email ??= row.email;
    first.tags = [...new Set([...first.tags, ...row.tags])].slice(0, 20);
    if (row.note && !first.note?.split('\n').includes(row.note)) {
      first.note = [first.note, row.note].filter(Boolean).join('\n').slice(0, 2000);
    }
    for (const address of row.addresses) {
      const known = first.addresses.some(
        (a) => a.areaId === address.areaId && sameText(a.line, address.line),
      );
      if (known) continue;
      if (first.addresses.length >= ADDRESSES_PER_CUSTOMER) {
        warnings.push({
          row: row.row,
          ...problem('address', 'too_many', 'customerTooManyAddresses', {
            max: ADDRESSES_PER_CUSTOMER,
          }),
        });
        continue;
      }
      first.addresses.push(address);
    }
  }
  return { customers: [...byPhone.values()], warnings, combined };
}
