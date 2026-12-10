import { describe, expect, it } from 'vitest';
import { ShopError } from './api';
import {
  type Cart,
  type CartLine,
  changeError,
  chatOrder,
  codeStatus,
  freeDeliveryProgress,
  lineHref,
  lineName,
  lineProblem,
  totalRows,
  whatsappLink,
} from './cart';
import { createFormat } from './format';

const f = createFormat({
  locale: 'en',
  numerals: 'latin',
  msg: {
    'cart.subtotal': 'Subtotal',
    'cart.delivery': 'Delivery',
    'cart.deliveryFrom': 'from {price}',
    'cart.free': 'Free',
    'cart.total': 'Total',
    'cart.vat': 'VAT',
    'cart.rounding': 'Rounding',
    'cart.discount': 'Discount',
    'cart.insufficient': { one: 'Only {count} left', other: 'Only {count} left' },
    'cart.codeApplied': '{code} applied',
    'cart.code.used_up': 'Used up',
    'cart.code.other': 'Not valid',
    'cart.error': 'Error',
    'cart.freeDelivery': '{amount} to free delivery',
    'cart.orderWhatsappIntro': 'Hi, I want to order:',
  },
});

const line: CartLine = {
  productId: 'p1',
  variantId: 'v1',
  title: { en: 'Shirt', bn: 'শার্ট' },
  slugs: { en: 'shirt' },
  optionLabels: [{ en: 'Red' }, { en: 'M' }],
  optionNames: [{ en: 'Colour' }, { en: 'Size' }],
  image: null,
  unitPrice: 50_000,
  compareAtPrice: null,
  quantity: 2,
  total: 100_000,
  maxQuantity: 3,
  problem: null,
};

const cart: Cart = {
  itemCount: 2,
  areaId: null,
  ready: false,
  maxQuantityPerLine: 10,
  lines: [line],
  zone: null,
  deliveryFrom: 6_000,
  totals: {
    subtotal: 100_000,
    discountTotal: 10_000,
    deliveryFee: 0,
    deliveryDiscount: 0,
    vatTotal: 0,
    vatIncluded: true,
    rounding: 0,
    total: 90_000,
  },
  promotions: [{ title: { en: 'Eid 10%' }, amount: 10_000, target: 'order' }],
  code: null,
  freeDelivery: { threshold: 200_000, remaining: 100_000 },
};

describe('cart lines', () => {
  it('names a line with its options and links to its product', () => {
    expect(lineName(f, line)).toBe('Shirt – Red – M');
    expect(lineHref(f, '/en', line)).toBe('/en/products/shirt');
    expect(lineHref(f, '', { ...line, slugs: {} })).toBeNull();
  });

  it('says why a line can’t be ordered', () => {
    expect(lineProblem(f, line)).toBeNull();
    expect(lineProblem(f, { ...line, problem: 'insufficient_stock' })).toBe('Only 3 left');
  });
});

describe('totalRows', () => {
  it('lists subtotal, offers, delivery “from” and total before an area is chosen', () => {
    expect(totalRows(f, cart)).toEqual([
      { kind: 'subtotal', label: 'Subtotal', value: '৳1,000' },
      { kind: 'discount', label: 'Eid 10%', value: '−৳100' },
      { kind: 'delivery', label: 'Delivery', value: 'from ৳60' },
      { kind: 'total', label: 'Total', value: '৳900' },
    ]);
  });

  it('shows free delivery, VAT on top and rounding once a zone is chosen', () => {
    const rows = totalRows(f, {
      ...cart,
      zone: { name: { en: 'Dhaka' }, estimate: {} },
      totals: {
        ...cart.totals,
        deliveryFee: 6_000,
        deliveryDiscount: 6_000,
        vatTotal: 4_500,
        vatIncluded: false,
        rounding: 50,
      },
    });
    expect(rows.map((r) => [r.kind, r.value])).toEqual([
      ['subtotal', '৳1,000'],
      ['discount', '−৳100'],
      ['delivery', 'Free'],
      ['vat', '৳45'],
      ['rounding', '৳0.50'],
      ['total', '৳900'],
    ]);
  });

  it('holds the total back until delivery is known when asked', () => {
    const rows = totalRows(f, cart, { totalOnlyWithZone: true, deliveryHint: 'Pick an area' });
    expect(rows.at(-1)).toEqual({ kind: 'delivery', label: 'Delivery', value: 'Pick an area' });
  });
});

describe('the rest', () => {
  it('describes the promo code', () => {
    expect(codeStatus(f, { code: 'EID', status: 'applied' })).toBe('EID applied');
    expect(codeStatus(f, { code: 'EID', status: 'used_up' })).toBe('Used up');
    expect(codeStatus(f, { code: 'EID', status: 'weird' })).toBe('Not valid');
  });

  it('explains a refused change', () => {
    const e = new ShopError(409, 'insufficient_stock', { lines: [{ available: 2 }] });
    expect(changeError(f, e)).toBe('Only 2 left');
    expect(changeError(f, new Error('x'))).toBe('Error');
  });

  it('measures free delivery’s progress', () => {
    expect(freeDeliveryProgress(f, cart)).toEqual({
      message: '৳1,000 to free delivery',
      done: 0.5,
    });
    expect(freeDeliveryProgress(f, { ...cart, freeDelivery: null })).toBeNull();
  });

  it('writes the WhatsApp order', () => {
    expect(chatOrder(f, '/en', 'https://shop.test', cart)).toBe(
      'Hi, I want to order:\n• Shirt – Red – M: https://shop.test/en/products/shirt?v=v1 × 2\nTotal: ৳900',
    );
    expect(whatsappLink('+880 1712-345678', 'Hi there')).toBe(
      'https://wa.me/8801712345678?text=Hi%20there',
    );
    expect(whatsappLink('+8801712345678')).toBe('https://wa.me/8801712345678');
  });
});
