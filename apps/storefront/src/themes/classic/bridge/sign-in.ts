// The sign-in screen (theme-replacement-plan D5, /account/sign-in): the
// template's login page running our sign-in by a code, to the email or, where
// the store sends SMS, to the mobile number. No password and no separate
// register: the first sign-in makes the account. Back to ?next= afterwards
// (a path on this store), else the account.
import { accountCalls, signedOut, signInProblem } from '../../../lib/client/account';
import type { ShopError } from '../../../lib/client/api';
import { cleanPhone, EMAIL, PHONE, toE164 } from '../../../lib/client/checkout';
import { latin } from '../../../lib/client/format';
import { type Check, mountTurnstile } from '../../../lib/client/turnstile';
import { api, config, format } from './index';
import { rememberSignIn } from './session';

declare const Alpine: { data: (name: string, make: () => unknown) => void };

const t = format.t;
const account = accountCalls(api);
const links = (config as typeof config & { links: { account: string } }).links;

/** Where to go once signed in: a path on this store, else the account. */
function next() {
  const to = new URLSearchParams(location.search).get('next') ?? '';
  return to.startsWith('/') && !to.startsWith('//') && !to.includes('/account/sign-in')
    ? to
    : links.account;
}

const signIn = () => {
  let check: Check | undefined;

  return {
    mode: 'email' as 'email' | 'phone',
    step: 'ask' as 'ask' | 'code',
    phoneSignIn: false,
    email: '',
    phone: '',
    code: '',
    sentTo: '',
    errors: { email: '', phone: '', code: '' },
    notice: '',
    sending: false,

    async init(this: { $refs: Record<string, HTMLElement>; phoneSignIn: boolean; notice: string }) {
      try {
        await account.get();
        rememberSignIn(true);
        location.replace(next());
      } catch (err) {
        if (!signedOut(err)) {
          this.notice = t('cart.error');
          return;
        }
        rememberSignIn(false);
        const body = (err as ShopError).body;
        this.phoneSignIn = body.phoneSignIn === true;
        const key = body.turnstileSiteKey;
        if (typeof key === 'string' && this.$refs.turnstile)
          check = mountTurnstile(this.$refs.turnstile, key, config.locale);
      }
    },

    switchMode() {
      this.mode = this.mode === 'email' ? 'phone' : 'email';
      this.step = 'ask';
      this.notice = '';
      this.errors = { email: '', phone: '', code: '' };
    },

    again() {
      this.step = 'ask';
      this.code = '';
      this.notice = '';
      this.errors.code = '';
    },

    async send() {
      this.notice = '';
      this.errors = { email: '', phone: '', code: '' };
      const email = this.email.trim().toLowerCase();
      if (this.mode === 'email' && !EMAIL.test(email)) {
        this.errors.email = t('checkout.badEmail');
        return;
      }
      if (this.mode === 'phone' && !PHONE.test(cleanPhone(this.phone))) {
        this.errors.phone = t('checkout.badPhone');
        return;
      }
      this.sending = true;
      try {
        const token = await check?.token();
        if (this.mode === 'email') {
          await account.sendEmailCode(email, token);
          this.sentTo = t('account.codeSent', { email });
        } else {
          const phone = toE164(this.phone);
          await account.sendPhoneCode(phone, token);
          this.sentTo = t('account.codeSentPhone', {
            phone: format.digits(`0${phone.slice(4)}`),
          });
        }
        this.step = 'code';
      } catch (err) {
        check?.reset();
        const problem = signInProblem(err);
        this.notice =
          problem === 'tooMany'
            ? t('account.tooMany')
            : problem === 'check'
              ? t('checkout.check')
              : t('cart.error');
      }
      this.sending = false;
    },

    async verify() {
      this.notice = '';
      const otp = latin(this.code).trim();
      if (!/^\d{6}$/.test(otp)) {
        this.errors.code = t('account.badCode');
        return;
      }
      this.sending = true;
      try {
        if (this.mode === 'phone') await account.verifyPhone(toE164(this.phone), otp);
        else await account.verifyEmail(this.email.trim().toLowerCase(), otp);
        rememberSignIn(true);
        location.replace(next());
        return;
      } catch (err) {
        if (signInProblem(err) === 'tooMany') this.notice = t('account.tooMany');
        else this.errors.code = t('account.badCode');
      }
      this.sending = false;
    },
  };
};

// The auth page's script starts Alpine after this one runs.
document.addEventListener('alpine:init', () => Alpine.data('SignIn', signIn));
