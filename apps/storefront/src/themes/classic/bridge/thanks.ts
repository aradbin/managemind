// The order complete page (theme-replacement-plan §2.2, templates/Thanks.astro):
// the template's page, with the order from /api/orders/view by the view token
// in the URL's fragment (it never reaches a server or a log). Ours in it: the
// order number with Copy, what to pay and when (with "Pay now" for an online
// payment still due), the result of a payment just made, and Track your order.
import { type OrderView, orderCalls } from '../../../lib/client/order';
import { fleetFile } from './fleet';
import { api, config, format } from './index';
import { signedIn } from './session';

declare const Alpine: { data: (name: string, make: () => unknown) => void };

const t = format.t;
const orders = orderCalls(api);
type Shop = typeof config & {
  links: { home: string; track: string; account: string };
  whatsapp: string | null;
  shop?: { accounts?: boolean };
};
const shop = config as Shop;

/** The order as the page shows it. */
function shown(o: OrderView) {
  const fee = o.totals.deliveryFee - o.totals.deliveryDiscount;
  const n = o.address?.names;
  const due = o.totals.codDue;
  return {
    number: o.displayNumber,
    name: o.contact.name,
    lines: o.lines.map((l, i) => ({
      key: i,
      name: format.pick(l.title),
      options: l.optionLabels.map((x) => format.pick(x)).filter(Boolean),
      image: fleetFile(l.image, 160),
      quantity: format.digits(String(l.quantity)),
      // Before the order's discounts, so the lines add up to the subtotal row.
      total: format.money(l.unitPrice * l.quantity),
    })),
    rows: [
      { label: t('cart.subtotal'), value: format.money(o.totals.subtotal), discount: false },
      ...o.adjustments
        .filter((a) => a.target !== 'delivery')
        .map((a) => ({
          label: format.pick(a.title) || t('cart.discount'),
          value: `-${format.money(a.amount)}`,
          discount: true,
        })),
      {
        label: t('cart.delivery'),
        value: fee === 0 && o.totals.deliveryFee > 0 ? t('cart.free') : format.money(fee),
        discount: false,
      },
      ...(o.totals.vatTotal > 0 && !o.totals.vatIncluded
        ? [{ label: t('cart.vat'), value: format.money(o.totals.vatTotal), discount: false }]
        : []),
    ],
    total: format.money(o.totals.total),
    address: o.address
      ? [
          `${o.contact.name} · ${format.digits(o.contact.phone.replace(/^\+88/, ''))}`,
          o.address.line,
          n ? [format.pick(n.area), format.pick(n.district)].filter(Boolean).join(', ') : '',
        ].filter(Boolean)
      : [],
    /** What to pay and when. */
    payment:
      o.onlineDue > 0
        ? t('pay.due', { amount: format.money(o.onlineDue) })
        : o.status === 'cancelled'
          ? t('track.cancelled')
          : due === 0
            ? t('pay.paid')
            : due < o.totals.total
              ? t('thanks.advancePaid', { amount: format.money(due) })
              : t('thanks.cod', { amount: format.money(due) }),
    payNow: o.onlineDue > 0 ? t('pay.now', { amount: format.money(o.onlineDue) }) : '',
  };
}

const thanks = () => ({
  loading: true,
  missing: false,
  order: null as ReturnType<typeof shown> | null,
  /** Back from SSLCommerz: a payment that didn't go through. */
  paymentNotice: '',
  copied: false,
  paying: false,
  token: '',
  links: shop.links,
  save: shop.shop?.accounts !== false && !signedIn(),

  async init() {
    this.token = location.hash.slice(1);
    const payment = new URLSearchParams(location.search).get('payment');
    this.paymentNotice =
      payment === 'failed' ? t('pay.failed') : payment === 'cancelled' ? t('pay.cancelled') : '';
    if (!this.token) {
      this.loading = false;
      this.missing = true;
      return;
    }
    try {
      this.order = shown(await orders.view(this.token));
    } catch {
      this.missing = true;
    }
    this.loading = false;
  },

  whatsappHref() {
    if (!shop.whatsapp || !this.order) return null;
    const text = t('track.orderNumber', { number: this.order.number });
    return `https://wa.me/${shop.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
  },

  async copy() {
    if (!this.order) return;
    try {
      await navigator.clipboard.writeText(this.order.number);
      this.copied = true;
      setTimeout(() => {
        this.copied = false;
      }, 2000);
    } catch {
      // No clipboard: the number is on screen.
    }
  },

  async pay() {
    this.paying = true;
    try {
      location.assign((await orders.pay(this.token)).url);
    } catch {
      this.paying = false;
      this.paymentNotice = t('cart.error');
    }
  },
});

Alpine.data('Thanks', thanks);
