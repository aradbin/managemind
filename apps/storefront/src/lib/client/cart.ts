// The cart as the API answers it (/api/cart, apps/api/src/store/commerce.ts),
// its calls, and what any theme shows from it: a line's name, its problem,
// the totals' rows, the promo code's status, the error for a refused change
// and the WhatsApp order text. No DOM: a theme draws these its own way.
import type { Api } from './api';
import { ShopError } from './api';
import type { Format, Localized } from './format';

export interface CartLine {
  productId: string;
  variantId: string;
  title: Localized;
  slugs: Localized;
  optionLabels: Localized[];
  /** The options' names, in optionLabels' order. */
  optionNames: Localized[];
  image: { files: { width: number; file: string }[] } | null;
  unitPrice: number;
  compareAtPrice: number | null;
  quantity: number;
  total: number;
  maxQuantity: number | null;
  problem: 'unavailable' | 'insufficient_stock' | 'over_limit' | null;
}

export interface Cart {
  itemCount: number;
  areaId: number | null;
  ready: boolean;
  maxQuantityPerLine: number;
  lines: CartLine[];
  zone: { name: Localized; estimate: Localized } | null;
  deliveryFrom: number | null;
  totals: {
    subtotal: number;
    discountTotal: number;
    deliveryFee: number;
    deliveryDiscount: number;
    vatTotal: number;
    vatIncluded: boolean;
    rounding: number;
    total: number;
  };
  promotions: { title: Localized; amount: number; target: string; code?: string }[];
  code: { code: string; status: string } | null;
  freeDelivery: { threshold: number; remaining: number } | null;
}

/** The cart's calls; each answers the whole cart, to redraw from. */
export function cartCalls(api: Api) {
  return {
    get: () => api<Cart>('/cart'),
    add: (variantId: string, quantity = 1) =>
      api<Cart>('/cart/lines', { method: 'POST', body: { variantId, quantity } }),
    setQuantity: (variantId: string, quantity: number) =>
      api<Cart>(`/cart/lines/${variantId}`, { method: 'PATCH', body: { quantity } }),
    remove: (variantId: string) => api<Cart>(`/cart/lines/${variantId}`, { method: 'DELETE' }),
    applyCode: (code: string) => api<Cart>('/cart/code', { method: 'PUT', body: { code } }),
    removeCode: () => api<Cart>('/cart/code', { method: 'DELETE' }),
    setArea: (areaId: number) => api<Cart>('/cart/area', { method: 'PUT', body: { areaId } }),
  };
}
export type CartCalls = ReturnType<typeof cartCalls>;

/** "Shirt – Red – M". */
export const lineName = (f: Format, l: CartLine) =>
  [f.pick(l.title), ...l.optionLabels.map(f.pick).filter(Boolean)].join(' – ');

/** The product page of a line, or null when it has no slug in either language. */
export function lineHref(f: Format, prefix: string, l: CartLine): string | null {
  const slug = f.pick(l.slugs);
  return slug ? `${prefix}/products/${encodeURIComponent(slug)}` : null;
}

/** Why a line can't be ordered as it is, or null. */
export function lineProblem(f: Format, l: CartLine): string | null {
  if (l.problem === 'unavailable') return f.t('cart.unavailable');
  if (l.problem === 'insufficient_stock')
    return f.t('cart.insufficient', { count: l.maxQuantity ?? 0 });
  if (l.problem === 'over_limit') return f.t('cart.overLimit', { count: l.maxQuantity ?? 0 });
  return null;
}

const CODE_STATUSES = ['not_found', 'inactive', 'used_up', 'min_subtotal', 'better_offer'];

/** The applied promo code's line: "SAVE10 applied", or why it doesn't apply. */
export function codeStatus(f: Format, code: NonNullable<Cart['code']>): string {
  return code.status === 'applied'
    ? f.t('cart.codeApplied', { code: code.code })
    : f.t(`cart.code.${CODE_STATUSES.includes(code.status) ? code.status : 'other'}`);
}

/** The message for a refused cart change. */
export function changeError(f: Format, e: unknown): string {
  const code = e instanceof ShopError ? e.code : '';
  if (code === 'insufficient_stock') {
    const lines = (e as ShopError).body.lines as { available: number }[] | undefined;
    return f.t('cart.insufficient', { count: Number(lines?.[0]?.available) || 0 });
  }
  if (code === 'limit_exceeded')
    return f.t('cart.overLimit', { count: Number((e as ShopError).body.maxQuantity) || 0 });
  if (code === 'promotion_unavailable') return f.t('cart.code.not_found');
  return f.t('cart.error');
}

export interface TotalRow {
  kind: 'subtotal' | 'discount' | 'delivery' | 'vat' | 'rounding' | 'total';
  label: string;
  value: string;
}

export interface TotalsOptions {
  /** "Subtotal (3 items)" in place of "Subtotal". */
  subtotalLabel?: string;
  /** "Total before delivery" in place of "Total", while the area isn't chosen. */
  totalLabel?: string;
  /** No total while delivery is unknown (the cart before an area is chosen). */
  totalOnlyWithZone?: boolean;
  /** The delivery row with no zone, in place of "from ৳60" (checkout: "Not available"). */
  noZoneDelivery?: string;
  /** The delivery row with no zone and no "from" price. */
  deliveryHint?: string;
}

/** The totals: subtotal, each offer, delivery, VAT, rounding and the total. */
export function totalRows(f: Format, cart: Cart, options: TotalsOptions = {}): TotalRow[] {
  const tt = cart.totals;
  const rows: TotalRow[] = [
    {
      kind: 'subtotal',
      label: options.subtotalLabel ?? f.t('cart.subtotal'),
      value: f.money(tt.subtotal),
    },
  ];
  for (const p of cart.promotions) {
    rows.push({
      kind: 'discount',
      label: f.pick(p.title) || f.t('cart.discount'),
      value: `−${f.money(p.amount)}`,
    });
  }
  const fee = tt.deliveryFee - tt.deliveryDiscount;
  const delivery = cart.zone
    ? fee === 0 && tt.deliveryFee > 0
      ? f.t('cart.free')
      : f.money(fee)
    : options.noZoneDelivery
      ? options.noZoneDelivery
      : cart.deliveryFrom !== null && !options.totalOnlyWithZone
        ? f.t('cart.deliveryFrom', { price: f.money(cart.deliveryFrom) })
        : (options.deliveryHint ?? '');
  rows.push({ kind: 'delivery', label: f.t('cart.delivery'), value: delivery });
  if (tt.vatTotal > 0 && !tt.vatIncluded)
    rows.push({ kind: 'vat', label: f.t('cart.vat'), value: f.money(tt.vatTotal) });
  if (tt.rounding !== 0)
    rows.push({ kind: 'rounding', label: f.t('cart.rounding'), value: f.money(tt.rounding) });
  if (!options.totalOnlyWithZone || cart.zone)
    rows.push({
      kind: 'total',
      label: options.totalLabel ?? f.t('cart.total'),
      value: f.money(tt.total),
    });
  return rows;
}

/** "VAT ৳45 included", when prices include it. */
export const vatIncludedNote = (f: Format, cart: Cart) =>
  cart.totals.vatTotal > 0 && cart.totals.vatIncluded
    ? f.t('cart.vatIncluded', { amount: f.money(cart.totals.vatTotal) })
    : null;

/** Free delivery's progress: the message and how far (0–1), or null. */
export function freeDeliveryProgress(f: Format, cart: Cart) {
  if (!cart.freeDelivery) return null;
  const { threshold, remaining } = cart.freeDelivery;
  return {
    message: f.t('cart.freeDelivery', { amount: f.money(remaining) }),
    done: threshold > 0 ? Math.min(1, Math.max(0, (threshold - remaining) / threshold)) : 1,
  };
}

/**
 * The cart as a WhatsApp message to the store (phase-9-plan §3.1.3): each
 * line's link names its variant and quantity, which the admin's "Paste a
 * chat" reads back into a new order.
 */
export function chatOrder(f: Format, prefix: string, origin: string, cart: Cart): string {
  const lines = cart.lines.map((l) => {
    const path = lineHref(f, prefix, l);
    const link = path ? ` ${origin}${path}?v=${l.variantId}` : '';
    return `• ${lineName(f, l)}:${link} × ${l.quantity}`;
  });
  return [
    f.t('cart.orderWhatsappIntro'),
    ...lines,
    `${f.t('cart.total')}: ${f.money(cart.totals.total)}`,
  ].join('\n');
}

/** A wa.me link to the store, with a message when given. */
export const whatsappLink = (e164: string, text?: string) =>
  `https://wa.me/${e164.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
