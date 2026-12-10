// The cart's lines and totals as DOM (phase-4-plan §3.16), shared by the
// cart page and checkout's summary. Text only, never HTML.
import {
  type Cart,
  type CartLine,
  codeStatus,
  lineProblem,
  lineName as name,
  type TotalsOptions,
  totalRows,
} from '../../../lib/client/cart';
import { add, api, el, format, imageUrl, money, t } from './shop';

export type { Cart, CartLine };

export const lineName = (l: CartLine) => name(format, l);

export const problemText = (l: CartLine): string | null => lineProblem(format, l);

export function lineImage(l: CartLine): HTMLElement {
  const src = imageUrl(l.image, 160);
  return src
    ? el('img', { src, alt: '', width: '72', height: '72', loading: 'lazy', class: 'line-image' })
    : el('span', { class: 'line-image' });
}

const row = (label: string, value: string, cls?: string) =>
  el(
    'div',
    { class: cls ? `row ${cls}` : 'row' },
    el('dt', { text: label }),
    el('dd', { text: value }),
  );

/** The totals: subtotal, each offer, delivery, VAT and the total. */
export function totals(cart: Cart, options: TotalsOptions = {}): HTMLElement {
  const tt = cart.totals;
  const list = el(
    'dl',
    { class: 'totals' },
    ...totalRows(format, cart, options).map((r) =>
      row(r.label, r.value, r.kind === 'discount' || r.kind === 'total' ? r.kind : undefined),
    ),
  );
  const box = el('div', {}, list);
  if (tt.vatTotal > 0 && tt.vatIncluded) {
    add(
      box,
      el('p', {
        class: 'muted small',
        text: t('cart.vatIncluded', { amount: money(tt.vatTotal) }),
      }),
    );
  }
  if (cart.freeDelivery) {
    const done = Math.max(0, cart.freeDelivery.threshold - cart.freeDelivery.remaining);
    const meter = el('meter', {
      min: '0',
      max: String(cart.freeDelivery.threshold),
      value: String(done),
      'aria-hidden': 'true',
    });
    box.insertBefore(
      el(
        'div',
        { class: 'free-delivery' },
        el('p', { text: t('cart.freeDelivery', { amount: money(cart.freeDelivery.remaining) }) }),
        meter,
      ),
      box.firstChild,
    );
  }
  return box;
}

/**
 * The promo code: a field and Apply, or the applied code with Remove. The
 * cart page's is its own form; checkout's sits inside the checkout form, so
 * there it is a group that applies on Enter.
 */
export function codeForm(
  cart: Cart,
  change: (run: () => Promise<Cart>, status: HTMLElement) => void,
  options: { nested?: boolean } = {},
): HTMLElement {
  const status = el('p', { class: 'small', role: 'status' });
  if (cart.code) {
    status.textContent = codeStatus(format, cart.code);
    const remove = el('button', { type: 'button', class: 'link', text: t('cart.removeCode') });
    remove.addEventListener('click', () =>
      change(() => api<Cart>('/cart/code', { method: 'DELETE' }), status),
    );
    return el(
      'div',
      { class: 'coupon' },
      el('p', { class: 'code-chip', text: cart.code.code }),
      remove,
      status,
    );
  }
  const input = el('input', {
    id: 'coupon',
    name: options.nested ? undefined : 'code',
    maxlength: '32',
    autocomplete: 'off',
    autocapitalize: 'characters',
  });
  const apply = () => {
    const code = input.value.trim();
    if (code) change(() => api<Cart>('/cart/code', { method: 'PUT', body: { code } }), status);
  };
  const button = el('button', {
    type: options.nested ? 'button' : 'submit',
    class: 'button secondary',
    text: t('cart.apply'),
  });
  const box = el(
    options.nested ? 'div' : 'form',
    { class: 'coupon' },
    el('label', { for: 'coupon', text: t('cart.code') }),
    el('div', { class: 'inline' }, input, button),
    status,
  );
  if (options.nested) {
    button.addEventListener('click', apply);
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      apply();
    });
  } else {
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      apply();
    });
  }
  return box;
}
