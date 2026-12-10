// The contact page's form (theme-replacement-plan D4, T11): the template's
// Contact component (legacy/js/pages/contact) with the same state, sending to
// our /api/contact with a Turnstile token where the store has the widget.
// Fields are checked here first, then by the API (422 with each field).
import type { ShopError } from '../../../lib/client/api';
import { EMAIL } from '../../../lib/client/checkout';
import { type Check, mountTurnstile } from '../../../lib/client/turnstile';
import Errors from '../legacy/js/components/Errors';
import { trans } from '../legacy/js/functions';
import { api, config, format } from './index';

declare const Alpine: { data: (name: string, make: () => unknown) => void };
declare const notify: (message: string) => void;

const t = format.t;
const FIELDS = ['email', 'subject', 'message'] as const;

const contact = () => {
  let check: Check | undefined;

  return {
    sendingMessage: false,
    open: true,
    form: {} as Record<string, string>,
    errors: new Errors(),

    async init(this: { $refs: Record<string, HTMLElement>; open: boolean }) {
      try {
        const options = await api<{ open: boolean; turnstileSiteKey: string | null }>('/contact');
        this.open = options.open;
        if (options.turnstileSiteKey && this.$refs.turnstile)
          check = mountTurnstile(this.$refs.turnstile, options.turnstileSiteKey, config.locale);
      } catch {
        // The form still tries; the API answers for itself.
      }
    },

    async sendMessage(
      this: {
        sendingMessage: boolean;
        form: Record<string, string>;
        errors: Errors;
      },
      el: HTMLFormElement,
    ) {
      const data = Object.fromEntries(new FormData(el)) as Record<string, string>;
      const body = {
        email: (this.form.email ?? '').trim(),
        subject: (this.form.subject ?? '').trim(),
        message: (this.form.message ?? '').trim(),
        ...(data.my_name ? { my_name: data.my_name } : {}),
      };
      const problems: Record<string, string[]> = {};
      for (const field of FIELDS) if (!body[field]) problems[field] = [t('checkout.required')];
      if (body.email && !EMAIL.test(body.email)) problems.email = [t('checkout.badEmail')];
      if (Object.keys(problems).length) {
        this.errors.record(problems);
        return;
      }
      this.sendingMessage = true;
      try {
        const turnstileToken = await check?.token();
        await api('/contact', { body: { ...body, ...(turnstileToken ? { turnstileToken } : {}) } });
        this.form = {};
        this.errors.reset();
        notify(trans('contact::messages.your_message_has_been_sent'));
      } catch (err) {
        const e = err as ShopError;
        if (e.status === 422 && Array.isArray(e.body?.errors)) {
          const fields: Record<string, string[]> = {};
          for (const f of e.body.errors as { path?: string; code?: string }[]) {
            const name = f.path?.split('.')[0] ?? '';
            if ((FIELDS as readonly string[]).includes(name))
              fields[name] = [t(name === 'email' ? 'checkout.badEmail' : 'checkout.required')];
          }
          if (Object.keys(fields).length) {
            this.errors.record(fields);
            return;
          }
        }
        notify(t(e.status === 429 ? 'contact.tooMany' : 'cart.error'));
      } finally {
        this.sendingMessage = false;
        check?.reset();
      }
    },
  };
};

document.addEventListener('alpine:init', () => Alpine.data('Contact', contact));
