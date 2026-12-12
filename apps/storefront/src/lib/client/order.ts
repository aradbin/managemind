// An order as the shopper sees it (phase-4-plan §3.16, phase-5a-plan §3.3,
// phase-7-plan §3.10): the thanks page, tracking and the account's orders.
// The calls, where the order is as five steps, its headline, when it should
// arrive and the courier's updates. No DOM.
import type { Api } from './api';
import { ShopError } from './api';
import type { Format, Localized } from './format';

export interface OrderView {
  displayNumber: string;
  status: string;
  deliveryStatus: string;
  contact: { name: string; phone: string };
  address: {
    line: string;
    names: { division: Localized; district: Localized; area: Localized };
  } | null;
  lines: {
    title: Localized;
    optionLabels: Localized[];
    image: { files: { width: number; file: string }[] } | null;
    unitPrice: number;
    quantity: number;
    total: number;
  }[];
  adjustments: { title: Localized; amount: number; target: string }[];
  totals: {
    subtotal: number;
    discountTotal: number;
    deliveryFee: number;
    deliveryDiscount: number;
    vatTotal: number;
    vatIncluded: boolean;
    total: number;
    codDue: number;
  };
  shipments: {
    status: string;
    carrier: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
    /** The courier's updates, oldest first. */
    events?: { update: string; message: Localized; at: string }[];
  }[];
  cancellable: boolean;
  /** Bangladesh dates (YYYY-MM-DD), once the store has confirmed. */
  expectedDelivery?: { from: string; to: string } | null;
  deliveredAt?: string | null;
  onlineDue: number;
}

export function orderCalls(api: Api) {
  return {
    /** The thanks page's order, by the view token in its URL's fragment. */
    view: (token: string) => api<OrderView>('/orders/view', { body: { token } }),
    /** Tracking: the number and the phone; the answer's token cancels, pays and returns. */
    track: (number: string, phone: string) =>
      api<{ order: OrderView; token: string }>('/orders/track', { body: { number, phone } }),
    cancel: (token: string) => api<OrderView>('/orders/cancel', { body: { token } }),
    /** A new payment page for an online payment still due. */
    pay: (token: string) => api<{ url: string }>('/payments/retry', { body: { token } }),
  };
}

/** Why tracking found nothing. */
export function trackProblem(err: unknown): 'locked' | 'badPhone' | 'notFound' | 'error' {
  const code = err instanceof ShopError ? err.code : '';
  return code === 'rate_limited'
    ? 'locked'
    : code === 'validation_failed'
      ? 'badPhone'
      : code === 'not_found'
        ? 'notFound'
        : 'error';
}

/**
 * Where the order is, as five steps: placed, confirmed, prepared, on the
 * way, delivered. 0-based index of the current step; 5 when delivered, -1
 * when cancelled.
 */
export function stage(o: Pick<OrderView, 'status' | 'deliveryStatus'>): number {
  if (o.status === 'cancelled') return -1;
  if (o.deliveryStatus === 'delivered') return 5;
  if (o.deliveryStatus === 'shipped' || o.deliveryStatus === 'partially_shipped') return 3;
  if (o.status === 'confirmed' || o.status === 'processing' || o.status === 'completed') return 2;
  return 1;
}

/** One headline: the order's status until it leaves, then the parcel's. */
export function headline(f: Format, o: Pick<OrderView, 'deliveryStatus'>, at: number): string {
  if (at < 0) return f.t('status.cancelled');
  if (o.deliveryStatus === 'failed') return f.t('delivery.failed');
  return (
    [
      f.t('step.placed'),
      f.t('track.waiting'),
      f.t('step.prepared'),
      f.t('step.onTheWay'),
      '',
      f.t('step.delivered'),
    ][at] ?? ''
  );
}

/** The five steps, each done, now or to do, with its note. */
export function steps(f: Format, at: number) {
  const list: [string, string][] = [
    [f.t('step.placed'), ''],
    [f.t('step.confirmed'), at <= 1 ? f.t('step.waitingNote') : f.t('step.confirmedNote')],
    [f.t('step.prepared'), f.t('step.preparedNote')],
    [f.t('step.onTheWay'), f.t('step.onTheWayNote')],
    [f.t('step.delivered'), at === 5 ? '' : f.t('step.deliveredNote')],
  ];
  return list.map(([label, note], i) => ({
    label,
    note,
    state: (i < at || at === 5 ? 'done' : i === at ? 'now' : 'todo') as 'done' | 'now' | 'todo',
  }));
}

/**
 * When it should arrive: a word on when the date comes while the store
 * hasn't confirmed, the expected dates after, and the day it was delivered.
 */
export function expectation(f: Format, o: OrderView, at: number): string {
  const day = new Intl.DateTimeFormat(f.locale === 'bn' ? 'bn-BD' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Dhaka',
  });
  // Calendar dates: noon UTC is the same day in Dhaka.
  const date = (ymd: string) => new Date(`${ymd}T12:00:00Z`);
  if (at === 1) return f.t('track.expectLater');
  if ((at === 2 || at === 3) && o.expectedDelivery) {
    const { from, to } = o.expectedDelivery;
    const range = from === to ? day.format(date(from)) : day.formatRange(date(from), date(to));
    return f.t('track.expected', { date: range });
  }
  if (at === 5 && o.deliveredAt)
    return f.t('track.deliveredOn', { date: day.format(new Date(o.deliveredAt)) });
  return '';
}

/** The courier's updates, newest first, one line each. */
export function courierUpdates(
  f: Format,
  events: NonNullable<OrderView['shipments'][number]['events']>,
): string[] {
  const when = new Intl.DateTimeFormat(f.locale === 'bn' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dhaka',
  });
  return [...events]
    .reverse()
    .map((e) =>
      [f.t(`courier.${e.update}`), f.digits(when.format(new Date(e.at))), f.pick(e.message)]
        .filter(Boolean)
        .join(' · '),
    );
}

/** The SMS confirmation link's order (phase-6-plan §3.7): never the street. */
export interface LinkOrder {
  displayNumber: string;
  items: { title: Localized; optionLabels: Localized[]; quantity: number }[];
  total: number;
  codDue: number;
  area: Localized | null;
}

export function confirmCalls(api: Api) {
  return {
    view: (code: string) => api<LinkOrder>('/confirm/view', { body: { code } }),
    answer: (code: string, action: 'confirm' | 'cancel') =>
      api<{ result: 'confirmed' | 'noted' | 'cancelled' }>('/confirm', { body: { code, action } }),
  };
}

/** A wrong, used or expired link gets the same message. */
export const confirmProblem = (e: unknown): 'locked' | 'gone' | 'error' =>
  e instanceof ShopError && e.status === 429
    ? 'locked'
    : e instanceof ShopError && e.status === 404
      ? 'gone'
      : 'error';
