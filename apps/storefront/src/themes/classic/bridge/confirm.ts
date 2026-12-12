// The SMS link to confirm or cancel a cash on delivery order (phase-6-plan
// §3.7, templates/Confirm.astro): the order's number, items, total, the amount
// to pay on delivery and the area (never the street), then Confirm or Cancel.
// The code is the URL's fragment; it leaves the address bar at once, so a
// copied link doesn't share it. A wrong, used or expired code: one message.
import { confirmCalls, confirmProblem, type LinkOrder } from '../../../lib/client/order';
import { api, format } from './index';

declare const Alpine: { data: (name: string, make: () => unknown) => void };

const t = format.t;
const calls = confirmCalls(api);

function shown(o: LinkOrder) {
  return {
    number: o.displayNumber,
    title: t('confirm.order', { number: o.displayNumber }),
    items: o.items.map((i, key) => ({
      key,
      name: format.pick(i.title),
      options: i.optionLabels
        .map((x) => format.pick(x))
        .filter(Boolean)
        .join(' · '),
      quantity: format.digits(String(i.quantity)),
    })),
    rows: [
      { label: t('confirm.total'), value: format.money(o.total) },
      { label: t('confirm.cod'), value: format.money(o.codDue) },
      ...(o.area ? [{ label: t('confirm.area'), value: format.pick(o.area) }] : []),
    ],
  };
}

const confirmPage = () => {
  const code = location.hash.slice(1);
  if (code) history.replaceState(null, '', location.pathname + location.search);
  const problem = (e: unknown) => {
    const p = confirmProblem(e);
    return p === 'locked'
      ? t('confirm.locked')
      : p === 'gone'
        ? t('confirm.gone')
        : t('cart.error');
  };

  return {
    loading: true,
    order: null as ReturnType<typeof shown> | null,
    notice: '',
    done: '',
    answering: '' as '' | 'confirm' | 'cancel',

    async init() {
      if (!code) {
        this.notice = t('confirm.gone');
        this.loading = false;
        return;
      }
      try {
        this.order = shown(await calls.view(code));
      } catch (e) {
        this.notice = problem(e);
      }
      this.loading = false;
    },

    async answer(action: 'confirm' | 'cancel') {
      if (!this.order || this.answering) return;
      if (action === 'cancel' && !window.confirm(t('confirm.noConfirm'))) return;
      this.answering = action;
      this.notice = '';
      try {
        const { result } = await calls.answer(code, action);
        this.done = t(`confirm.${result}`, { number: this.order.number });
      } catch (e) {
        this.notice = problem(e);
      }
      this.answering = '';
    },
  };
};

Alpine.data('ConfirmOrder', confirmPage);
