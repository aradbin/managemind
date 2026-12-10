// An order as components/mm/OrderView.astro shows it (theme-replacement-plan
// §2.2): tracking and the account's orders. The words and amounts are made
// here, from lib/client/order, so the markup only places them.
import {
  courierUpdates,
  expectation,
  headline,
  type OrderView,
  stage,
  steps,
} from '../../../lib/client/order';
import { fleetFile } from './fleet';
import { format } from './index';

const t = format.t;

export function orderShown(o: OrderView) {
  const at = stage(o);
  const fee = o.totals.deliveryFee - o.totals.deliveryDiscount;
  const n = o.address?.names;
  return {
    number: o.displayNumber,
    title: t('track.orderNumber', { number: o.displayNumber }),
    headline: headline(format, o, at),
    expected: expectation(format, o, at),
    cancelled: at < 0,
    steps:
      at < 0 ? [] : steps(format, at).map((s, i) => ({ ...s, n: format.digits(String(i + 1)) })),
    status: t(`status.${o.status}`),
    /** The badge's colour, as the template's account badges. */
    badge:
      o.status === 'cancelled'
        ? 'danger'
        : o.deliveryStatus === 'delivered' || o.status === 'completed'
          ? 'success'
          : o.status === 'pending'
            ? 'warning'
            : 'info',
    delivery: t(`delivery.${o.deliveryStatus}`),
    shipments: o.shipments.map((s, i) => ({
      key: i,
      status: t(`shipment.${s.status}`),
      detail: [s.carrier, s.trackingNumber].filter(Boolean).join(' · '),
      url: s.trackingUrl,
      updates: s.events?.length ? courierUpdates(format, s.events) : [],
    })),
    lines: o.lines.map((l, i) => ({
      key: i,
      name: format.pick(l.title),
      options: l.optionLabels.map((x) => format.pick(x)).filter(Boolean),
      image: fleetFile(l.image, 160),
      unit: format.money(l.unitPrice),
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
    name: o.contact.name,
    phone: format.digits(o.contact.phone.replace(/^\+88/, '')),
    address: o.address
      ? [
          o.address.line,
          n ? [format.pick(n.area), format.pick(n.district)].filter(Boolean).join(', ') : '',
        ].filter(Boolean)
      : [],
    payment:
      o.totals.codDue > 0
        ? t('track.payCod', { amount: format.money(o.totals.codDue) })
        : o.onlineDue > 0
          ? t('pay.due', { amount: format.money(o.onlineDue) })
          : t('track.paid', { amount: format.money(o.totals.total) }),
    payNow: o.onlineDue > 0 ? t('pay.now', { amount: format.money(o.onlineDue) }) : '',
    cancellable: o.cancellable,
  };
}

export type OrderShown = ReturnType<typeof orderShown>;
