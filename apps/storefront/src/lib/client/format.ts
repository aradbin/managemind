// Text, digits and prices in the browser, the same as the server draws them
// (lib/format.ts): messages with {placeholders} and plural forms, the store's
// numerals, and BDT amounts in poisha. No DOM, so any theme's scripts can
// use it and it is unit-tested.

export type Locale = 'bn' | 'en';
export type Numerals = 'bengali' | 'latin';
export type Localized = { bn?: string; en?: string };
/** Messages by key; plural ones as both forms. */
export type Messages = Record<string, string | { one: string; other: string }>;

const BANGLA = '০১২৩৪৫৬৭৮৯';

/** Bangla digits back to Latin ones, for numbers a shopper typed. */
export const latin = (s: string) => s.replace(/[০-৯]/g, (d) => String(BANGLA.indexOf(d)));

export interface Format {
  locale: Locale;
  /** A message with {placeholders} filled; numbers in the store's numerals; plurals by {count}. */
  t(key: string, params?: Record<string, string | number>): string;
  /** Latin digits in the store's numerals. */
  digits(s: string): string;
  /** "৳1,250" or "৳1,250.50" from poisha; whole taka show no decimals. */
  money(amount: number): string;
  /** A localized value in the page's language, else the other one. */
  pick(v: Localized | null | undefined): string;
}

export function createFormat(options: {
  locale: Locale;
  numerals: Numerals;
  msg?: Messages;
}): Format {
  const { locale, numerals } = options;
  const msg = options.msg ?? {};
  const plurals = new Intl.PluralRules(locale === 'bn' ? 'bn-BD' : 'en-BD');
  const formatter = new Intl.NumberFormat(locale === 'bn' ? 'bn-BD' : 'en-BD', {
    style: 'currency',
    currency: 'BDT',
    currencyDisplay: 'narrowSymbol',
    numberingSystem: numerals === 'bengali' ? 'beng' : 'latn',
  });
  const digits = (s: string) =>
    numerals === 'bengali' ? s.replace(/\d/g, (d) => BANGLA[Number(d)] ?? d) : s;
  return {
    locale,
    digits,
    t(key, params = {}) {
      const message = msg[key] ?? key;
      const text =
        typeof message === 'string'
          ? message
          : plurals.select(Number(params.count ?? 0)) === 'one'
            ? message.one
            : message.other;
      return text.replace(/\{(\w+)\}/g, (m, name: string) => {
        const v = params[name];
        if (v === undefined) return m;
        return typeof v === 'number' ? digits(String(v)) : v;
      });
    },
    money(amount) {
      const whole = Math.trunc(Math.abs(amount) / 100);
      const fraction = Math.abs(amount) % 100;
      const text = formatter.format(
        `${amount < 0 ? '-' : ''}${whole}.${String(fraction).padStart(2, '0')}` as unknown as number,
      );
      return fraction === 0 ? text.replace(/[.,]?[0০]{2}(?=[^0-9০-৯]*$)/u, '') : text;
    },
    pick: (v) => (v?.[locale] ?? v?.bn ?? v?.en ?? '').trim(),
  };
}
