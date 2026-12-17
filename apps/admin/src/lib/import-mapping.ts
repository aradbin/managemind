// The import wizard's column matching (generic-import-plan §4.4): the field
// menu in plain words, grouped as Basic, Variants and More (F11); a store's
// matchings remembered by the file's headers; and the cell a dry-run
// problem points at, for fixing it in place.

import { normalizeKey } from '@managemind/shared/catalog';
import {
  type ColumnRef,
  columnId,
  IMPORT_FIELDS,
  type ImportField,
  type ImportMessageKey,
  importMessageKey,
  isLocalizedField,
} from '@managemind/shared/catalog/import';

type Lang = 'bn' | 'en';

/** A column's matching: one of the import's columns, or not imported. */
export type Choice = ColumnRef | null;

/** Menu values that aren't a column yet: a variant column, a new attribute. */
export const NEW_VARIANT = 'new:variant';
export const NEW_ATTRIBUTE = 'new:attribute';

export const refValue = (ref: Choice) => (ref ? columnId(ref) : '');

/** A menu value back as a column; `name` (an option's) isn't in the value. */
export function refFrom(value: string): Choice {
  if (!value || value.startsWith('new:')) return null;
  const [field, a, b] = value.split(':') as [ImportField, string?, string?];
  if (field === 'attribute')
    return b
      ? { field, attributeKey: a as string, locale: b as Lang }
      : { field, attributeKey: a as string };
  return a ? { field, locale: a as Lang } : { field };
}

const slotOf = (ref: Choice) => {
  const slot = ref && /^option([123])(?:Name|Value)$/.exec(ref.field)?.[1];
  return slot ? Number(slot) : null;
};

/** The first of the 3 option slots no other column uses, or null. */
export function freeSlot(choices: readonly Choice[], except: number): number | null {
  const used = new Set(choices.flatMap((c, i) => (i === except ? [] : [slotOf(c)])));
  return [1, 2, 3].find((n) => !used.has(n)) ?? null;
}

export type MenuGroup = 'basic' | 'variants' | 'more';

/** One choice in a column's menu: its value, its group, and its words (an i18n key). */
export interface MenuItem {
  value: string;
  group: MenuGroup;
  label: { key: string; params?: Record<string, string> } | { text: string };
  disabled?: boolean;
}

export interface MenuAttribute {
  key: string;
  type: string;
  name: Partial<Record<Lang, string>>;
}

const other = (lang: Lang): Lang => (lang === 'bn' ? 'en' : 'bn');

/**
 * The choices for column `index`: the fields a seller's sheet has, in plain
 * words, then everything else under More. The column's current choice is
 * always listed, in the words it was matched with when the menu has no
 * other (our own export's "Option1 name", a slug in the other language).
 */
export function columnMenu(input: {
  index: number;
  header: string;
  choices: readonly Choice[];
  defaultLang: Lang;
  userLang: Lang;
  attributes: readonly MenuAttribute[];
  /** Keys of attributes the wizard creates before the import (F15). */
  newAttributes: ReadonlySet<string>;
}): MenuItem[] {
  const { index, choices, defaultLang, userLang, attributes } = input;
  const main = defaultLang;
  const second = other(main);
  const item = (
    group: MenuGroup,
    ref: ColumnRef,
    key: string,
    params?: Record<string, string>,
  ): MenuItem => ({
    value: columnId(ref),
    group,
    label: params ? { key, params } : { key },
  });
  const field = (group: MenuGroup, name: Exclude<ImportField, 'attribute'>, lang?: Lang) =>
    item(group, lang ? { field: name, locale: lang } : { field: name }, `import.field.${name}`);
  const inOther = (name: 'title' | 'description' | 'slug' | 'seoTitle' | 'seoDescription') =>
    item('more', { field: name, locale: second }, `import.field.${name}In`, {
      lang: `import.lang.${second}`,
    });
  const slot = freeSlot(choices, index);
  const items: MenuItem[] = [
    field('basic', 'title', main),
    field('basic', 'price'),
    field('basic', 'compareAtPrice'),
    field('basic', 'stock'),
    field('basic', 'images'),
    field('basic', 'categories'),
    field('basic', 'description', main),
    {
      value: NEW_VARIANT,
      group: 'variants',
      label: { key: slot ? 'import.field.newVariant' : 'import.field.noVariantSlot' },
      ...(slot ? {} : { disabled: true }),
    },
    field('variants', 'sku'),
    field('variants', 'variantImage'),
    field('variants', 'variant'),
    field('variants', 'group'),
    inOther('title'),
    inOther('description'),
    field('more', 'brand'),
    field('more', 'tags'),
    field('more', 'costPrice'),
    field('more', 'barcode'),
    field('more', 'weightGrams'),
    field('more', 'status'),
    field('more', 'trackInventory'),
    field('more', 'allowBackorder'),
    field('more', 'lowStockThreshold'),
    field('more', 'slug', main),
    field('more', 'seoTitle', main),
    field('more', 'seoDescription', main),
    field('more', 'handle'),
    field('more', 'vatCategory'),
  ];
  for (const a of attributes) {
    if (a.key === 'brand') continue;
    const name = a.name[userLang] || a.name[other(userLang)] || a.key;
    if (a.type === 'text') {
      for (const lang of [main, second]) {
        items.push(
          item(
            'more',
            { field: 'attribute', attributeKey: a.key, locale: lang },
            'import.field.attributeIn',
            {
              name,
              lang: `import.lang.${lang}`,
            },
          ),
        );
      }
    } else {
      items.push(
        item('more', { field: 'attribute', attributeKey: a.key }, 'import.field.attribute', {
          name,
        }),
      );
    }
  }
  items.push({
    value: NEW_ATTRIBUTE,
    group: 'more',
    label: { key: 'import.field.newAttribute', params: { name: input.header } },
  });

  const current = choices[index];
  if (current && !items.some((i) => i.value === columnId(current))) {
    const slotNumber = slotOf(current);
    const group: MenuGroup = slotNumber || current.field === 'variant' ? 'variants' : 'more';
    items.unshift({
      value: columnId(current),
      group,
      label:
        current.field.endsWith('Value') &&
        slotNumber &&
        !choices.some((c) => c?.field === `option${slotNumber}Name` && c.locale === current.locale)
          ? { key: 'import.field.variantNamed', params: { name: current.name || input.header } }
          : current.field === 'attribute' && input.newAttributes.has(current.attributeKey ?? '')
            ? { key: 'import.field.newAttribute', params: { name: input.header } }
            : { key: 'import.field.exportHeader', params: { ref: columnId(current) } },
    });
  }
  // Basic first, then Variants, then More: the menu's groups in order.
  const order: MenuGroup[] = ['basic', 'variants', 'more'];
  return order.flatMap((g) => items.filter((i) => i.group === g));
}

/** A field the menu can show: any import field, checked when a matching is read back. */
function isRef(value: unknown): value is ColumnRef {
  if (!value || typeof value !== 'object') return false;
  const ref = value as ColumnRef;
  if (!(IMPORT_FIELDS as readonly string[]).includes(ref.field)) return false;
  if (ref.locale !== undefined && ref.locale !== 'bn' && ref.locale !== 'en') return false;
  if (ref.locale && ref.field !== 'attribute' && !isLocalizedField(ref.field)) return false;
  if (ref.field === 'attribute' && typeof ref.attributeKey !== 'string') return false;
  return ref.name === undefined || typeof ref.name === 'string';
}

// ---- Remembered matchings ------------------------------------------------------------

const STORAGE = 'mm.import-mappings';
/** Matchings kept per store and kind of import: the most recent ones. */
const KEEP = 20;

type Saved = Record<string, { choices: unknown[]; at: number }>;

/** The file's shape: its headers, case and spacing aside, in order. */
export const headerSignature = (headers: readonly string[]) =>
  headers.map((h) => normalizeKey(h)).join('\u0001');

function readAll(): Record<string, Saved> {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE) ?? '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * The matching last used for a file with these headers in this store, or
 * null. A matching of the wrong length, or with a column the import no
 * longer knows, is not used.
 */
export function recallMapping(
  store: string,
  kind: string,
  headers: readonly string[],
): Choice[] | null;
export function recallMapping<T>(
  store: string,
  kind: string,
  headers: readonly string[],
  valid: (choice: unknown) => choice is T,
): (T | null)[] | null;
export function recallMapping(
  store: string,
  kind: string,
  headers: readonly string[],
  valid: (choice: unknown) => boolean = isRef,
): unknown[] | null {
  const saved = readAll()[store]?.[`${kind}\u0000${headerSignature(headers)}`];
  if (!saved || !Array.isArray(saved.choices) || saved.choices.length !== headers.length)
    return null;
  if (!saved.choices.every((c) => c === null || valid(c))) return null;
  return saved.choices;
}

/** Keeps a store's matching for the next file of the same shape (on this device). */
export function rememberMapping(
  store: string,
  kind: string,
  headers: readonly string[],
  choices: readonly unknown[],
): void {
  const all = readAll();
  const key = `${kind}\u0000${headerSignature(headers)}`;
  // Saved again, it moves to the end: the last KEEP saved are kept.
  const { [key]: _, ...rest } = all[store] ?? {};
  const kept = [
    ...Object.entries(rest),
    [key, { choices: [...choices], at: Date.now() }] as const,
  ].slice(-KEEP);
  try {
    localStorage.setItem(STORAGE, JSON.stringify({ ...all, [store]: Object.fromEntries(kept) }));
  } catch {
    // Full or unavailable storage: the next file is matched afresh.
  }
}

// ---- Fixing problems in place --------------------------------------------------------

/**
 * The file cell a problem is about: its row in `rows` and its column, or
 * null when the problem is the whole row's or no column of the file holds
 * it (an option's name taken from a header).
 */
export function problemCell(
  problem: { row: number; column: string },
  choices: readonly Choice[],
  rows: readonly (readonly string[])[],
  firstRow: number,
): { row: number; col: number } | null {
  const row = problem.row - firstRow;
  if (!problem.column || row < 0 || row >= rows.length) return null;
  const cols = choices.flatMap((c, i) => (c && columnId(c) === problem.column ? [i] : []));
  if (!cols.length) return null;
  // Of several columns (Image 1, Image 2), the first with something in it.
  const col = cols.find((i) => String(rows[row]?.[i] ?? '').trim()) ?? (cols[0] as number);
  return { row, col };
}

/** A row's problem as the import pages show it. */
export type RowError = {
  row: number;
  column?: string;
  field?: string;
  code: string;
  /** A product import problem, worded by the admin in the user's language. */
  key?: ImportMessageKey;
  params?: Record<string, string | number>;
  message: string;
};

/** A problem in the user's language when the admin has words for it, else as sent. */
export function problemText(
  e: RowError,
  t: (key: never, params?: Record<string, string | number>) => string,
): string {
  const say = t as (key: string, params?: Record<string, string | number>) => string;
  if (e.key) return say(`importProblem.${e.key}`, e.params);
  // A job's errors keep the English words: find the problem again by them.
  const known = importMessageKey(e.message);
  if (known) return say(`importProblem.${known.key}`, known.params);
  // A photo that failed is stored as "<link>: <why>".
  const split = e.message.indexOf(': ');
  const why = split > 0 ? importMessageKey(e.message.slice(split + 2)) : null;
  return why
    ? `${e.message.slice(0, split)}: ${say(`importProblem.${why.key}`, why.params)}`
    : e.message;
}
