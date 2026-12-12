// Tracking (theme-replacement-plan §2.2, templates/Track.astro): the order
// number and the mobile number, then the order (components/mm/OrderView) with
// Cancel while the store hasn't confirmed, Pay now for an online payment due,
// and "Request a return" while the store's window is open. A payment link from
// the store opens the order by the token in its fragment: it pays, and can't
// cancel or return.
import { type OrderView, orderCalls, trackProblem } from '../../../lib/client/order';
import {
  MAX_PHOTOS,
  type ReturnOptions,
  returnableLines,
  returnCalls,
  returnProblem,
  shrink,
  upload,
} from '../../../lib/client/returns';
import { type Check, mountTurnstile } from '../../../lib/client/turnstile';
import { api, config, format } from './index';
import { type OrderShown, orderShown } from './order-view';

declare const Alpine: { data: (name: string, make: () => unknown) => void };

const t = format.t;
const orders = orderCalls(api);
const returns = returnCalls(api);
const shop = config as typeof config & { whatsapp: string | null };

interface ReturnForm {
  options: ReturnOptions;
  lines: { id: string; name: string; max: number; quantity: number }[];
  /** Lines the store doesn't take back. */
  excluded: string;
  until: string;
  reason: string;
  note: string;
  photos: File[];
  error: string;
  sending: boolean;
  sent: string;
}

/** What openReturn uses of the component, with Alpine's magics. */
interface Opening {
  returnOffer: ReturnOptions | null;
  returnForm: ReturnForm | null;
}

export const track = () => {
  let check: Check | undefined;

  return {
    number: '',
    phone: '',
    errors: { number: '', phone: '' },
    notice: '',
    searching: false,
    order: null as OrderShown | null,
    /** The token that pays (and, from the form, cancels and returns). */
    token: '',
    canCancel: false,
    canPay: false,
    paying: false,
    cancelling: false,
    returnOffer: null as ReturnOptions | null,
    returnForm: null as ReturnForm | null,

    async init() {
      const link = location.hash.slice(1);
      if (!link) return;
      try {
        this.show(await orders.view(link), link, false);
        this.canPay = true;
      } catch {
        this.notice = t('track.linkExpired');
      }
    },

    show(o: OrderView, token: string, fromForm: boolean) {
      this.order = orderShown(o);
      this.token = token;
      this.canCancel = fromForm;
      this.canPay = true;
    },

    async find() {
      this.errors.number = this.number.trim() ? '' : t('checkout.required');
      this.errors.phone = this.phone.trim() ? '' : t('checkout.required');
      if (this.errors.number || this.errors.phone) return;
      this.notice = '';
      this.searching = true;
      try {
        const found = await orders.track(this.number.trim(), this.phone.trim());
        this.show(found.order, found.token, true);
        history.replaceState(null, '', location.pathname + location.search);
        void this.offerReturn();
      } catch (err) {
        const problem = trackProblem(err);
        this.notice =
          problem === 'locked'
            ? t('track.locked')
            : problem === 'badPhone'
              ? t('checkout.badPhone')
              : problem === 'notFound'
                ? t('track.notFound')
                : t('cart.error');
      }
      this.searching = false;
    },

    another() {
      this.order = null;
      this.returnOffer = null;
      this.returnForm = null;
      this.token = '';
      history.replaceState(null, '', location.pathname + location.search);
    },

    whatsappHref() {
      if (!shop.whatsapp || !this.order) return null;
      return `https://wa.me/${shop.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(this.order.title)}`;
    },

    async pay() {
      this.paying = true;
      try {
        location.assign((await orders.pay(this.token)).url);
      } catch {
        this.paying = false;
        this.notice = t('cart.error');
      }
    },

    async cancel() {
      if (!confirm(t('track.cancelConfirm'))) return;
      this.cancelling = true;
      try {
        this.order = orderShown(await orders.cancel(this.token));
        this.returnOffer = null;
      } catch {
        this.notice = t('cart.error');
      }
      this.cancelling = false;
    },

    /** "Request a return" while the store's window is open. */
    async offerReturn() {
      try {
        const options = await returns.options(this.token);
        if (options.open && returnableLines(options).length) this.returnOffer = options;
      } catch {
        // No returns: nothing to offer.
      }
    },

    openReturn(this: Opening) {
      const options = this.returnOffer;
      if (!options) return;
      const name = (l: ReturnOptions['lines'][number]) =>
        [format.pick(l.title), ...l.optionLabels.map((x) => format.pick(x))]
          .filter(Boolean)
          .join(' · ');
      const excluded = options.lines.filter((l) => l.excluded).map(name);
      const returnable = returnableLines(options);
      this.returnForm = {
        options,
        lines: returnable.map((l) => ({
          id: l.orderLineId,
          name: name(l),
          max: l.returnable,
          // One item, one unit: already chosen.
          quantity: returnable.length === 1 && l.returnable === 1 ? 1 : 0,
        })),
        excluded: excluded.length ? t('return.notReturnable', { items: excluded.join(', ') }) : '',
        until: options.until
          ? t('return.until', {
              date: format.digits(
                new Date(options.until).toLocaleDateString(
                  config.locale === 'bn' ? 'bn-BD' : 'en-GB',
                ),
              ),
            })
          : '',
        reason: '',
        note: '',
        photos: [],
        error: '',
        sending: false,
        sent: '',
      };
    },

    /**
     * The form's Turnstile box starts its own check as it appears (x-init): the
     * form is drawn after openReturn's next tick, so a ref read there found nothing.
     */
    mountReturnCheck(this: Opening, box: HTMLElement) {
      const key = this.returnForm?.options.turnstileSiteKey;
      if (key) check = mountTurnstile(box, key, config.locale);
    },

    choosePhotos(event: Event) {
      const form = this.returnForm;
      if (!form) return;
      form.photos = [...((event.target as HTMLInputElement).files ?? [])];
      form.error = form.photos.length > MAX_PHOTOS ? t('return.tooManyPhotos') : '';
    },

    async sendReturn() {
      const form = this.returnForm;
      if (!form || form.sending) return;
      const chosen = form.lines.filter((l) => l.quantity > 0);
      if (!chosen.length) {
        form.error = t('return.pickItems');
        return;
      }
      if (!form.reason) {
        form.error = t('return.pickReason');
        return;
      }
      if (form.photos.length > MAX_PHOTOS) {
        form.error = t('return.tooManyPhotos');
        return;
      }
      form.error = '';
      form.sending = true;
      try {
        const photos: string[] = [];
        for (const file of form.photos) photos.push(await upload(await shrink(file), this.token));
        const { number } = await returns.create({
          token: this.token,
          reason: form.reason,
          lines: chosen.map((l) => ({ orderLineId: l.id, quantity: l.quantity })),
          photos,
          note: form.note.trim() || undefined,
          turnstileToken: check ? await check.token() : undefined,
        });
        form.sent = t('return.sent', { number });
        this.returnOffer = null;
      } catch (err) {
        check?.reset();
        const problem = returnProblem(err);
        form.error =
          problem === 'tooMany'
            ? t('return.tooMany')
            : problem === 'uploadFailed'
              ? t('return.uploadFailed')
              : t('cart.error');
      }
      form.sending = false;
    },
  };
};

Alpine.data('Track', track);
