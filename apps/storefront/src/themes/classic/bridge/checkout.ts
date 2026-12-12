// Checkout (theme-replacement-plan §2.2, §5): our rules in the template's
// Checkout component, loaded before its checkout/create script so it can wrap
// it. The template's markup stays; its fields carry ours:
// - Contact: the mobile number first, then the email as the store asks;
// - Delivery: name, a saved address, the Area field over the geography file
//   (lib/client/area) and the address line; each area sets the cart's area, so
//   the delivery zone becomes the template's one shipping method;
// - Payment: cash on delivery, the delivery charge online, or online;
// - Place order: checked as the server will (lib/client/checkout), under an
//   idempotency key, with Turnstile, the phone code and our refusals.
// The cart and checkout state come from /api/checkout (lib/client).

import { geoIndex, loadGeo, type Place } from '../../../lib/client/area';
import { attributionForCheckout } from '../../../lib/client/attribution';
import { type Cart, cartCalls, lineName } from '../../../lib/client/cart';
import {
  afterPlaced,
  type CheckoutState,
  type CheckoutValues,
  changedPrices,
  checkDetails,
  codeDigits,
  codeRefusal,
  draftSaver,
  localPhone,
  orderBody,
  orderProblem,
  type PaymentMethod,
  phoneCode,
  placeOrder,
  RESEND_AFTER,
  type SavedAddress,
} from '../../../lib/client/checkout';
import { type Check, mountTurnstile } from '../../../lib/client/turnstile';
import { fleetCart } from './fleet';
import { api, config, format } from './index';
import { rememberCartCount } from './session';
import { tracker } from './tracking';

// The template's globals (legacy/js/app.ts).
declare const Alpine: { data: (name: string, make: (props: never) => unknown) => void };

interface Links {
  cart: string;
  thanks: string;
  terms: string | null;
}
type Shop = typeof config & {
  links: Links;
  geo: string;
  whatsapp: string | null;
  phone: string | null;
  tel: string | null;
};

const shop = config as Shop;
const t = format.t;
const carts = cartCalls(api);
const code = phoneCode(api);

/** Our payment methods by the template's gateway names (its logos are by name). */
const METHODS: Record<string, PaymentMethod> = {
  cod: 'cod',
  cod_with_advance: 'cod_with_advance',
  sslcommerz: 'online',
};

type Notice = { text: string; kind: 'error' | 'info'; contact: boolean };
type Blocked = { kind: 'paused' | 'nopay' | 'error'; message: string };

/** The fields the template's error keys stand for. */
const ERROR_KEYS: Record<string, string> = {
  name: 'name',
  phone: 'customer_phone',
  email: 'customer_email',
  areaId: 'area_id',
  divisionId: 'area_id',
  districtId: 'area_id',
  line: 'line',
  acceptTerms: 'accept_terms',
};

/** What the checkout script adds to the template's component. */
interface Ours {
  ready: boolean;
  blocked: Blocked | null;
  notice: Notice | null;
  emailMode: CheckoutState['email'];
  termsCheckbox: boolean;
  account: CheckoutState['account'];
  savedAddressId: string;
  recovery: boolean;
  recoveryStopped: boolean;
  unserved: boolean;
  priceWas: Record<string, string>;
  area: { query: string; open: boolean; results: Place[]; active: number; empty: boolean };
  otp: {
    open: boolean;
    phone: string;
    code: string;
    status: string;
    ok: boolean;
    wait: number;
    checking: boolean;
  };
  readonly values: CheckoutValues;
  readonly ourCart: Cart | null;
  readonly dueLabel: string;
  readonly dueAmount: number;
  readonly hasZone: boolean;
  showNotice(this: Self, text: string, kind?: Notice['kind'], contact?: boolean): void;
  whatsappHref(): string | null;
  callHref(): string | null;
  callLabel(): string;
  useCart(this: Self, cart: Cart): void;
  recordError(this: Self, key: string, message: string): void;
  start(this: Self): Promise<void>;
  useAccount(this: Self, account: NonNullable<CheckoutState['account']>): void;
  savedAddressLabel(address: SavedAddress): string;
  chooseSavedAddress(this: Self, id: string): Promise<void>;
  useAddress(this: Self, address: SavedAddress): Promise<void>;
  setupArea(this: Self, areaId: number | null): Promise<void>;
  showArea(this: Self, place: Place): void;
  searchArea(this: Self): Promise<void>;
  moveArea(this: Self, step: number): void;
  pickActiveArea(this: Self): void;
  chooseArea(this: Self, place: Place): Promise<void>;
  stopSaving(this: Self): Promise<void>;
  placeOrder(this: Self): Promise<void>;
  refused(this: Self, problem: ReturnType<typeof orderProblem>): Promise<void>;
  openOtp(this: Self, phone: string): void;
  closeOtp(this: Self): void;
  changeNumber(this: Self): void;
  waitToResend(this: Self, seconds: number): void;
  resendLabel(this: Self): string;
  sendCode(this: Self): Promise<void>;
  typedCode(this: Self): void;
  verifyCode(this: Self): Promise<void>;
}

function ours(): Ours {
  let check: Check | undefined;
  let otpToken: string | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let index: ReturnType<typeof geoIndex> | null = null;
  let drafts: ReturnType<typeof draftSaver> | null = null;
  /** The number the code goes to: the one the order was refused for. */
  let otpPhone = '';

  return {
    ready: false,
    blocked: null as Blocked | null,
    notice: null as Notice | null,
    emailMode: 'optional' as CheckoutState['email'],
    termsCheckbox: false,
    account: null as CheckoutState['account'],
    savedAddressId: '',
    recovery: false,
    recoveryStopped: false,
    unserved: false,
    priceWas: {} as Record<string, string>,
    area: { query: '', open: false, results: [] as Place[], active: -1, empty: false },
    otp: {
      open: false,
      phone: '',
      code: '',
      status: '',
      ok: false,
      wait: 0,
      checking: false,
    },

    /** The values as lib/client/checkout reads them. */
    get values(): CheckoutValues {
      const f = (this as unknown as Self).form;
      return {
        name: f.name ?? '',
        phone: f.customer_phone ?? '',
        email: this.emailMode === 'hidden' ? '' : (f.customer_email ?? ''),
        divisionId: Number(f.division_id) || 0,
        districtId: Number(f.district_id) || 0,
        areaId: Number(f.area_id) || 0,
        line: f.line ?? '',
        note: f.order_note ?? '',
        paymentMethod: METHODS[f.payment_method] ?? 'cod',
        acceptTerms: Boolean(f.accept_terms),
        saveDetails: Boolean(this.account && f.save_details),
      };
    },

    /** Our cart, as the bridge last answered it. */
    get ourCart(): Cart | null {
      return ((this as unknown as Self).$store.cart.cart as { mm?: Cart }).mm ?? null;
    },

    /** What is paid when: on delivery, now, or the delivery charge now. */
    get dueLabel() {
      const method = this.values.paymentMethod;
      return method === 'online'
        ? t('checkout.payNow')
        : method === 'cod_with_advance'
          ? t('checkout.payNowFee')
          : t('checkout.payOnDelivery');
    },

    get dueAmount() {
      const c = this.ourCart;
      if (!c) return 0;
      const fee = Math.max(0, c.totals.deliveryFee - c.totals.deliveryDiscount);
      return (this.values.paymentMethod === 'cod_with_advance' ? fee : c.totals.total) / 100;
    },

    get hasZone() {
      return Boolean(this.ourCart?.zone);
    },

    showNotice(this: Self, text: string, kind: Notice['kind'] = 'error', contact = false) {
      this.notice = text ? { text, kind, contact } : null;
      if (text)
        this.$nextTick(() =>
          this.$refs.notice?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
        );
    },

    whatsappHref() {
      return shop.whatsapp ? `https://wa.me/${shop.whatsapp.replace(/\D/g, '')}` : null;
    },

    callHref() {
      return shop.tel ? `tel:${shop.tel}` : null;
    },

    callLabel() {
      return shop.phone ? t('checkout.call', { phone: shop.phone }) : '';
    },

    /** Our cart into the template's cart store. */
    useCart(this: Self, cart: Cart) {
      this.$store.cart.updateCart(fleetCart(format, cart));
      this.$store.cart.fetched = true;
      rememberCartCount(cart.lines.length);
      this.unserved = cart.areaId !== null && !cart.zone && cart.lines.length > 0;
      if (this.unserved) this.recordError('area_id', t('checkout.noDelivery'));
      else if (this.errors.get('area_id') === t('checkout.noDelivery'))
        this.errors.clear('area_id');
      // What "delivery charge online" takes now.
      const advance = this.gateways.cod_with_advance as { description: string } | undefined;
      if (advance) {
        const fee = Math.max(0, cart.totals.deliveryFee - cart.totals.deliveryDiscount);
        advance.description = t('checkout.advanceHint', { amount: format.money(fee) });
      }
    },

    recordError(this: Self, key: string, message: string) {
      this.errors.record({ ...this.errors.errors, [key]: [message] });
    },

    async start(this: Self) {
      let state: CheckoutState;
      try {
        state = await api<CheckoutState>('/checkout');
      } catch {
        this.blocked = { kind: 'error', message: '' };
        return;
      }
      if (!state.cart.lines.length) {
        location.replace(shop.links.cart);
        return;
      }
      if (state.holiday.active) {
        this.blocked = { kind: 'paused', message: format.pick(state.holiday.message) };
        return;
      }
      const online = state.online.enabled;
      if (!state.cod.enabled && !online) {
        this.blocked = { kind: 'nopay', message: '' };
        return;
      }
      // The choices the store offers: COD, the delivery charge online, online.
      const gateways: Record<string, { label: string; description: string }> = {};
      if (state.cod.enabled && !(online && state.online.advance === 'always'))
        gateways.cod = { label: t('checkout.cod'), description: t('checkout.codHint') };
      if (online && state.cod.enabled && state.online.advance !== 'never')
        gateways.cod_with_advance = { label: t('checkout.advance'), description: '' };
      if (online)
        gateways.sslcommerz = {
          label: t('checkout.online'),
          description: t('checkout.onlineHint'),
        };
      this.gateways = gateways;
      this.form.payment_method = Object.keys(gateways)[0];
      this.emailMode = state.email;
      this.termsCheckbox = state.termsCheckbox;
      this.account = state.account;
      this.useCart(state.cart);
      this.ready = true;

      if (state.account) this.useAccount(state.account);
      await this.setupArea(state.cart.areaId);
      if (state.turnstileSiteKey && this.$refs.turnstile)
        check = mountTurnstile(this.$refs.turnstile, state.turnstileSiteKey, config.locale);
      if (state.recovery.save) {
        this.recovery = true;
        drafts = draftSaver(api);
        this.$watch('form', () => drafts?.changed(this.values));
      }
      tracker()?.beginCheckout(
        state.cart.lines.map((l) => ({
          id: l.variantId,
          name: lineName(format, l),
          price: l.unitPrice,
          quantity: l.quantity,
        })),
        state.cart.totals.total,
      );
    },

    /** A signed-in shopper: their details, and their saved addresses offered. */
    useAccount(this: Self, account: NonNullable<CheckoutState['account']>) {
      this.form.name ||= account.name;
      this.form.customer_email ||= account.email;
      if (account.phone && !this.form.customer_phone)
        this.form.customer_phone = localPhone(account.phone);
      this.form.save_details = true;
      const first = account.addresses.find((a) => a.isDefault) ?? account.addresses[0];
      if (first) {
        this.savedAddressId = first.id;
        void this.useAddress(first);
      }
    },

    savedAddressLabel(address: SavedAddress) {
      return [address.label, address.line].filter(Boolean).join(': ');
    },

    async chooseSavedAddress(this: Self, id: string) {
      this.savedAddressId = id;
      const address = this.account?.addresses.find((a) => a.id === id);
      if (address) await this.useAddress(address);
      else this.form.line = '';
    },

    async useAddress(this: Self, address: SavedAddress) {
      this.form.name = address.name;
      this.form.customer_phone = localPhone(address.phone);
      this.form.line = address.line;
      await this.setupArea(null);
      const place = index?.find(address.areaId);
      if (place) await this.chooseArea(place);
    },

    async setupArea(this: Self, areaId: number | null) {
      try {
        index ??= geoIndex(await loadGeo(shop.geo), config.locale);
      } catch {
        this.showNotice(t('cart.error'));
        return;
      }
      // A cart that already has an area (a reload): choose it again.
      const place = areaId ? index.find(areaId) : null;
      if (place) this.showArea(place);
    },

    showArea(this: Self, place: Place) {
      this.form.area_id = place.area[0];
      this.form.district_id = place.districtId;
      this.form.division_id = place.divisionId;
      this.area.query = `${place.name}, ${place.place}`;
      this.area.open = false;
      this.area.results = [];
    },

    async searchArea(this: Self) {
      // Typed before the geography file arrived: search once it has, with what is typed by then.
      if (!index) {
        try {
          index ??= geoIndex(await loadGeo(shop.geo), config.locale);
        } catch {
          this.showNotice(t('cart.error'));
          return;
        }
      }
      const query = this.area.query;
      this.form.area_id = null;
      this.area.results = index?.search(query) ?? [];
      this.area.empty = query.trim().length >= 2 && this.area.results.length === 0;
      this.area.active = this.area.results.length ? 0 : -1;
      this.area.open = query.trim().length >= 2;
    },

    moveArea(this: Self, step: number) {
      const count = this.area.results.length;
      if (!count) return;
      this.area.open = true;
      this.area.active = (this.area.active + step + count) % count;
    },

    pickActiveArea(this: Self) {
      const place = this.area.results[this.area.active];
      if (place) void this.chooseArea(place);
    },

    async chooseArea(this: Self, place: Place) {
      this.showArea(place);
      this.errors.clear('area_id');
      // Until the cart answers for the new area, the old one's "not served" is gone.
      this.unserved = false;
      try {
        this.useCart(await carts.setArea(place.area[0]));
      } catch {
        this.showNotice(t('cart.error'));
      }
    },

    async stopSaving(this: Self) {
      this.recoveryStopped = true;
      await drafts?.stop();
    },

    /** Place order: ours in place of the template's POST /checkout. */
    async placeOrder(this: Self) {
      if (this.placingOrder || !this.ready) return;
      const values = this.values;
      const problems = checkDetails(values, {
        email: this.emailMode,
        terms: this.termsCheckbox,
        served: !this.unserved,
      });
      const messages: Record<string, string> = {
        required: t('checkout.required'),
        badPhone: t('checkout.badPhone'),
        badEmail: t('checkout.badEmail'),
        areaPick: t('checkout.areaPick'),
        noDelivery: t('checkout.noDelivery'),
      };
      const errors = Object.fromEntries(
        Object.entries(problems).map(([field, problem]) => [
          ERROR_KEYS[field] ?? field,
          [messages[problem] ?? t('checkout.required')],
        ]),
      );
      if (Object.keys(errors).length) {
        this.recordErrors(errors);
        return;
      }
      this.errors.reset();
      this.showNotice('');
      const cart = this.ourCart;
      const body = orderBody(values, cart?.totals.total ?? 0, attributionForCheckout());
      this.placingOrder = true;
      try {
        const placed = await placeOrder(api, body, {
          turnstile: check ? () => check?.token() ?? Promise.resolve(undefined) : undefined,
          fresh: () => check?.reset(),
          otp: otpToken,
        });
        rememberCartCount(0);
        tracker()?.purchase(
          placed.id,
          (cart?.lines ?? []).map((l) => ({
            id: l.variantId,
            name: lineName(format, l),
            price: l.unitPrice,
            quantity: l.quantity,
          })),
          placed.total,
        );
        if (placed.payUrl) this.showNotice(t('checkout.redirecting'), 'info');
        location.assign(afterPlaced(placed, shop.links.thanks, values.paymentMethod));
      } catch (err) {
        this.placingOrder = false;
        check?.reset();
        await this.refused(orderProblem(err, body));
      }
    },

    async refused(this: Self, problem: ReturnType<typeof orderProblem>) {
      switch (problem.kind) {
        case 'price_changed': {
          // The new totals, each changed line marked with the price seen before.
          const before = this.ourCart;
          const fresh = await carts.get().catch(() => null);
          if (fresh) {
            for (const [id, was] of changedPrices(before, fresh)) {
              const now = fresh.lines.find((l) => l.variantId === id)?.unitPrice ?? 0;
              this.priceWas[id] ??= t('checkout.wasNow', {
                was: format.money(was),
                now: format.money(now),
              });
            }
            this.useCart(fresh);
          }
          this.summaryOpen = true;
          return this.showNotice(t('checkout.priceChanged'), 'info');
        }
        case 'stock': {
          const fresh = await carts.get().catch(() => null);
          if (fresh) this.useCart(fresh);
          return this.showNotice(t('checkout.stock'));
        }
        case 'paused':
          this.blocked = { kind: 'paused', message: '' };
          return;
        case 'otp':
          return this.openOtp(problem.phone);
        case 'advance_required': {
          // This phone (or every phone) pays the delivery charge first.
          delete this.gateways.cod;
          if (this.gateways.cod_with_advance) this.form.payment_method = 'cod_with_advance';
          else if (this.gateways.sslcommerz) this.form.payment_method = 'sslcommerz';
          return this.showNotice(t('checkout.advanceRequired'), 'info');
        }
        case 'cod_unavailable': {
          // Cash on delivery is out for this order: online, if the store takes it.
          if (this.gateways.sslcommerz) {
            delete this.gateways.cod;
            delete this.gateways.cod_with_advance;
            this.form.payment_method = 'sslcommerz';
            return this.showNotice(t('checkout.codUnavailable'), 'info', true);
          }
          this.blocked = { kind: 'nopay', message: '' };
          return;
        }
        case 'rate_limited':
          return this.showNotice(t('checkout.limited'), 'error', true);
        case 'turnstile':
          return this.showNotice(t('checkout.check'));
        case 'invalid': {
          const errors: Record<string, string[]> = {};
          for (const f of problem.fields) {
            const key = ERROR_KEYS[f.field] ?? f.field;
            errors[key] = [f.noDelivery ? t('checkout.noDelivery') : t('checkout.required')];
          }
          this.recordErrors(errors);
          return this.showNotice(t('checkout.invalid'));
        }
        case 'empty':
          location.replace(shop.links.cart);
          return;
        default:
          return this.showNotice(t('cart.error'));
      }
    },

    // ---- The phone code, once the store asks for it ----

    openOtp(this: Self, phone: string) {
      otpPhone = phone;
      this.otp.open = true;
      this.otp.phone = format.digits(localPhone(phone));
      this.otp.code = '';
      this.otp.status = '';
      this.otp.ok = false;
      this.$nextTick(() => this.$refs.otpInput?.focus());
      void this.sendCode();
    },

    closeOtp(this: Self) {
      this.otp.open = false;
      clearInterval(timer);
    },

    changeNumber(this: Self) {
      this.closeOtp();
      const input = document.getElementById('customer-phone') as HTMLInputElement | null;
      input?.focus();
      input?.select();
    },

    waitToResend(this: Self, seconds: number) {
      clearInterval(timer);
      this.otp.wait = seconds;
      timer = setInterval(() => {
        this.otp.wait = Math.max(0, this.otp.wait - 1);
        if (this.otp.wait === 0) clearInterval(timer);
      }, 1000);
    },

    resendLabel(this: Self) {
      return this.otp.wait > 0
        ? t('checkout.otpWait', {
            time: format.digits(`0:${String(this.otp.wait).padStart(2, '0')}`),
          })
        : t('checkout.otpResend');
    },

    async sendCode(this: Self) {
      this.otp.wait = RESEND_AFTER;
      try {
        check?.reset();
        await code.send(otpPhone, await check?.token());
        this.otp.status = t('checkout.otpSent');
        this.otp.ok = true;
        this.waitToResend(RESEND_AFTER);
      } catch (err) {
        const limited = codeRefusal(err) === 'rate_limited';
        this.otp.status = limited ? t('checkout.otpTooMany') : t('cart.error');
        this.otp.ok = false;
        this.waitToResend(limited ? RESEND_AFTER : 0);
      }
    },

    typedCode(this: Self) {
      this.otp.code = this.otp.code.replace(/[^\d০-৯]/g, '').slice(0, 6);
      if (!this.otp.ok) this.otp.status = '';
      if (codeDigits(this.otp.code)) void this.verifyCode();
    },

    async verifyCode(this: Self) {
      const digits = codeDigits(this.otp.code);
      if (!digits) {
        this.otp.status = t('checkout.otpWrong');
        this.otp.ok = false;
        return;
      }
      if (this.otp.checking) return;
      this.otp.checking = true;
      try {
        otpToken = (await code.verify(otpPhone, digits)).otpToken;
        this.closeOtp();
        await this.placeOrder();
      } catch (err) {
        this.otp.status =
          codeRefusal(err) === 'expired' ? t('checkout.otpExpired') : t('checkout.otpWrong');
        this.otp.ok = false;
        this.$refs.otpInput?.select();
      } finally {
        this.otp.checking = false;
      }
    },
  };
}

/** The template's form, with our fields. */
interface Form {
  customer_phone: string;
  customer_email: string;
  order_note?: string;
  payment_method: string;
  name: string;
  line: string;
  area_id: number | null;
  district_id: number | null;
  division_id: number | null;
  accept_terms: boolean;
  save_details: boolean;
}

/** The template's Checkout as our methods use it. */
type Self = Ours & {
  form: Form;
  gateways: Record<string, { label: string; description: string }>;
  errors: {
    errors: Record<string, string[]>;
    record(e: Record<string, string[]>): void;
    get(key: string): string | undefined;
    clear(key: string): void;
    reset(): void;
  };
  placingOrder: boolean;
  summaryOpen: boolean;
  recordErrors(errors: Record<string, string[]>): void;
  $store: { cart: { cart: unknown; fetched: boolean; updateCart(cart: unknown): void } };
  $refs: Record<string, HTMLElement & { select(): void }>;
  $nextTick(fn: () => void): void;
  $watch(expression: string, fn: () => void): void;
};

const define = Alpine.data.bind(Alpine);

Alpine.data = (name: string, make: (props: never) => unknown) => {
  if (name !== 'Checkout') return define(name, make);
  return define(name, ((props: never) => {
    const component = make(props) as Record<string, unknown> & { init?: () => void };
    const init = component.init;
    const added = ours();
    // Getters are copied as getters, not as their values.
    Object.defineProperties(component, Object.getOwnPropertyDescriptors(added));
    Object.assign(component.form as object, {
      name: '',
      line: '',
      area_id: null,
      district_id: null,
      division_id: null,
      accept_terms: false,
      save_details: false,
    });
    component.init = function (this: Self) {
      init?.call(this);
      void this.start();
    };
    return component;
  }) as never);
};
