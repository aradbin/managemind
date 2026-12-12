import { describe, expect, it } from 'vitest';
import { createFormat, latin } from './format';

const msg = {
  hello: 'Hello {name}',
  items: { one: '{count} item', other: '{count} items' },
};

describe('createFormat', () => {
  it('fills placeholders and picks plural forms', () => {
    const f = createFormat({ locale: 'en', numerals: 'latin', msg });
    expect(f.t('hello', { name: 'Rima' })).toBe('Hello Rima');
    expect(f.t('items', { count: 1 })).toBe('1 item');
    expect(f.t('items', { count: 3 })).toBe('3 items');
    expect(f.t('missing')).toBe('missing');
    expect(f.t('hello')).toBe('Hello {name}');
  });

  it('writes numbers in the store’s numerals', () => {
    const f = createFormat({ locale: 'bn', numerals: 'bengali', msg });
    expect(f.digits('2025')).toBe('২০২৫');
    expect(f.t('items', { count: 12 })).toBe('১২ items');
    expect(createFormat({ locale: 'bn', numerals: 'latin' }).digits('12')).toBe('12');
  });

  it('formats poisha as taka, without decimals for whole taka', () => {
    const en = createFormat({ locale: 'en', numerals: 'latin' });
    expect(en.money(125_000)).toBe('৳1,250');
    expect(en.money(125_050)).toBe('৳1,250.50');
    expect(en.money(-6_000)).toBe('-৳60');
    const bn = createFormat({ locale: 'bn', numerals: 'bengali' });
    expect(bn.money(125_000)).not.toMatch(/[0-9]/);
    expect(bn.money(125_000)).toContain('৳');
  });

  it('picks the page’s language, then the other one', () => {
    const en = createFormat({ locale: 'en', numerals: 'latin' });
    expect(en.pick({ bn: 'শার্ট', en: ' Shirt ' })).toBe('Shirt');
    expect(en.pick({ bn: 'শার্ট' })).toBe('শার্ট');
    expect(en.pick(null)).toBe('');
  });
});

describe('latin', () => {
  it('turns Bangla digits into Latin ones', () => {
    expect(latin('০১৭১২৩৪৫৬৭৮')).toBe('01712345678');
  });
});
