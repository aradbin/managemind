// The shopper's account (theme-replacement-plan D5, templates/Account.astro):
// the template's account pages run by our API. Signed in or not is known only
// in the browser (the pages are cached for everyone), so a signed-out shopper
// is sent to /account/sign-in, which comes back here once signed in.
// - Account: the dashboard, orders (with Order again), one order (the
//   tracking page's component, by the shopper's session), saved addresses
//   (the Area field, edit, default, delete) and the profile.
// - SignIn (bridge/sign-in.ts) is the signed-out screen.
import {
  type Account,
  type AccountOrder,
  type Address,
  type AddressInput,
  accountCalls,
  signedOut,
} from '../../../lib/client/account';
import { geoIndex, loadGeo, type Place } from '../../../lib/client/area';
import { cleanPhone, localPhone, PHONE, toE164 } from '../../../lib/client/checkout';
import { api, config, format } from './index';
import { orderShown } from './order-view';
import { rememberSignIn, signedIn } from './session';
import { track } from './track';
// The template's own wishlist page and the dashboard's wishlist panel.
import '../legacy/js/pages/account/wishlist/main';
import '../legacy/js/pages/account/dashboard/main';

declare const Alpine: {
  data: (name: string, make: (...args: never[]) => unknown) => void;
  store: (name: string) => { fetchingCart?: () => void };
};
declare const notify: (message: string) => void;

const t = format.t;
const account = accountCalls(api);
const shop = config as typeof config & {
  geo: string;
  links: { account: string; cart: string; track: string };
};
const prefix = shop.links.account;

/** The sign-in screen, coming back to this page afterwards. */
export function toSignIn() {
  const next = location.pathname + location.search;
  location.replace(`${prefix}/sign-in?next=${encodeURIComponent(next)}`);
}

/** A phone account's email is a placeholder: show its number instead. */
export function who(profile: Account['profile']) {
  return profile.email.endsWith('@phone.invalid')
    ? format.digits(`0${profile.email.slice(3, 13)}`)
    : profile.email;
}

const date = (iso: string) =>
  new Intl.DateTimeFormat(config.locale === 'bn' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'Asia/Dhaka',
    numberingSystem: config.numerals === 'bengali' ? 'beng' : 'latn',
  }).format(new Date(iso));

const ACTIVE = ['pending', 'confirmed', 'processing'];

/** An order as the template's orders table shows it. */
function orderRow(o: AccountOrder) {
  return {
    id: o.id,
    number: format.digits(o.displayNumber.replace(/^#/, '')),
    date: date(o.placedAt),
    status: o.status,
    status_label: t(`status.${o.status}`),
    total: format.money(o.total),
    items: t('account.items', { count: o.itemCount }),
    url: `${prefix}/orders/${encodeURIComponent(o.displayNumber.replace(/\D/g, ''))}`,
    /** The dashboard's three steps: placed, processing, completed. */
    step: o.status === 'pending' ? 1 : 2,
    active: ACTIVE.includes(o.status),
    reordering: false,
  };
}
type OrderRow = ReturnType<typeof orderRow>;

/** The template's badge colours (bridge/order-view.ts). */
const badgeClass = (status: string) =>
  status === 'cancelled'
    ? 'bg-red-50 text-red-500'
    : status === 'completed'
      ? 'bg-green-50 text-green-500'
      : status === 'pending'
        ? 'bg-amber-50 text-amber-500'
        : 'bg-blue-50 text-blue-600';

interface AddressForm {
  label: string;
  name: string;
  phone: string;
  area_id: number | null;
  district_id: number | null;
  division_id: number | null;
  line: string;
  is_default: boolean;
}

const emptyForm = (): AddressForm => ({
  label: '',
  name: '',
  phone: '',
  area_id: null,
  district_id: null,
  division_id: null,
  line: '',
  is_default: false,
});

/** The template's form errors object (errors.has / get / clear). */
function fieldErrors() {
  return {
    list: {} as Record<string, string>,
    has(field: string) {
      return Boolean(this.list[field]);
    },
    get(field: string) {
      return this.list[field] ?? '';
    },
    set(field: string, message: string) {
      this.list = { ...this.list, [field]: message };
    },
    clear(field?: string) {
      if (!field) this.list = {};
      else if (this.list[field]) {
        const { [field]: _gone, ...rest } = this.list;
        this.list = rest;
      }
    },
    any() {
      return Object.keys(this.list).length > 0;
    },
  };
}

type Tab = 'dashboard' | 'orders' | 'order' | 'addresses' | 'profile' | 'wishlist';

const accountPage = (tab: Tab) => {
  let index: ReturnType<typeof geoIndex> | null = null;

  return {
    tab,
    ready: false,
    notice: '',
    profile: null as Account['profile'] | null,
    addresses: [] as Address[],
    orders: [] as OrderRow[],
    fetchingOrders: tab === 'orders' || tab === 'dashboard',
    // Addresses: the form and the delete dialog.
    formOpen: false,
    editing: null as Address | null,
    form: emptyForm(),
    errors: fieldErrors(),
    loading: false,
    deleting: null as Address | null,
    deleteLoading: false,
    area: { query: '', open: false, results: [] as Place[], active: -1, empty: false },
    // Profile.
    profileForm: { name: '', phone: '' },
    saving: false,

    async init() {
      if (!signedIn()) return toSignIn();
      try {
        const me = await account.get();
        this.profile = me.profile;
        this.addresses = me.addresses;
        this.profileForm = {
          name: me.profile.name,
          phone: me.profile.phone ? format.digits(localPhone(me.profile.phone)) : '',
        };
      } catch (err) {
        if (signedOut(err)) {
          rememberSignIn(false);
          return toSignIn();
        }
        this.notice = t('cart.error');
        return;
      }
      this.ready = true;
      if (tab === 'dashboard' || tab === 'addresses') void this.loadGeo();
      if (tab === 'dashboard' || tab === 'orders') {
        this.orders = (await account.orders().catch(() => [])).map(orderRow);
        this.fetchingOrders = false;
      }
    },

    async loadGeo() {
      index ??= geoIndex(await loadGeo(shop.geo), config.locale);
      // Redraw the addresses with their place names.
      this.addresses = [...this.addresses];
    },

    // ---- The dashboard and orders -------------------------------------------------------

    get initial() {
      return Array.from(this.profile?.name || this.who)[0] ?? '';
    },
    get welcome() {
      const name = this.profile?.name.trim().split(' ')[0];
      return name ? t('account.welcome', { name }) : t('account.welcomeBack');
    },
    get who() {
      return this.profile ? who(this.profile) : '';
    },
    get activeOrders() {
      return this.orders.filter((o) => o.active);
    },
    get activeOrder() {
      return this.activeOrders[0] ?? null;
    },
    get recentOrders() {
      return this.orders.slice(0, 5);
    },
    get defaultAddress() {
      return this.addresses.find((a) => a.isDefault) ?? null;
    },
    get inProgress() {
      return this.activeOrders.length
        ? t('account.inProgress', { count: this.activeOrders.length })
        : '';
    },
    count(n: number) {
      return format.digits(String(n));
    },
    statusClass: badgeClass,

    async reorder(order: OrderRow) {
      order.reordering = true;
      try {
        const r = await account.reorder(order.id);
        const said = [
          r.added ? t('account.reordered', { count: r.added }) : '',
          r.skipped ? t('account.reorderSkipped', { count: r.skipped }) : '',
        ]
          .filter(Boolean)
          .join(' ');
        notify(said);
        if (r.added) Alpine.store('cart').fetchingCart?.();
      } catch {
        notify(t('cart.error'));
      }
      order.reordering = false;
    },

    // ---- Addresses ----------------------------------------------------------------------

    place(a: Address) {
      const p = index?.find(a.areaId);
      return p ? `${p.name}, ${p.place}` : '';
    },
    phoneText(a: Address) {
      return format.digits(localPhone(a.phone));
    },

    openNew() {
      this.editing = null;
      this.form = { ...emptyForm(), is_default: this.addresses.length === 0 };
      this.area.query = '';
      this.errors.clear();
      this.formOpen = true;
    },

    edit(a: Address) {
      this.editing = a;
      this.form = {
        label: a.label ?? '',
        name: a.name,
        phone: format.digits(localPhone(a.phone)),
        area_id: a.areaId,
        district_id: a.districtId,
        division_id: a.divisionId,
        line: a.line,
        is_default: a.isDefault,
      };
      this.area.query = this.place(a);
      this.errors.clear();
      this.formOpen = true;
    },

    cancel() {
      this.formOpen = false;
      this.area.open = false;
    },

    async searchArea() {
      // Typed before the geography file arrived: search once it has, with what is typed by then.
      if (!index) {
        try {
          index ??= geoIndex(await loadGeo(shop.geo), config.locale);
        } catch {
          this.notice = t('cart.error');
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
    moveArea(step: number) {
      const count = this.area.results.length;
      if (!count) return;
      this.area.open = true;
      this.area.active = (this.area.active + step + count) % count;
    },
    pickActiveArea() {
      const place = this.area.results[this.area.active];
      if (place) this.chooseArea(place);
    },
    chooseArea(place: Place) {
      this.form.area_id = place.area[0];
      this.form.district_id = place.districtId;
      this.form.division_id = place.divisionId;
      this.area.query = `${place.name}, ${place.place}`;
      this.area.open = false;
      this.area.results = [];
      this.errors.clear('area_id');
    },

    async save() {
      const f = this.form;
      this.errors.clear();
      if (!f.name.trim()) this.errors.set('name', t('checkout.required'));
      if (!PHONE.test(cleanPhone(f.phone))) this.errors.set('phone', t('checkout.badPhone'));
      if (!f.area_id) this.errors.set('area_id', t('checkout.areaPick'));
      if (!f.line.trim()) this.errors.set('line', t('checkout.required'));
      if (this.errors.any()) return;
      const body: AddressInput = {
        name: f.name.trim(),
        phone: toE164(f.phone),
        divisionId: f.division_id ?? 0,
        districtId: f.district_id ?? 0,
        areaId: f.area_id ?? 0,
        line: f.line.trim(),
        label: f.label.trim() || null,
        isDefault: f.is_default,
      };
      this.loading = true;
      try {
        if (this.editing) await account.updateAddress(this.editing.id, body);
        else await account.addAddress(body);
        this.addresses = (await account.get()).addresses;
        this.formOpen = false;
      } catch {
        notify(t('cart.error'));
      }
      this.loading = false;
    },

    async changeDefaultAddress(a: Address) {
      if (a.isDefault) return;
      this.addresses = this.addresses.map((x) => ({ ...x, isDefault: x.id === a.id }));
      try {
        await account.makeDefault(a.id);
      } catch {
        notify(t('cart.error'));
        this.addresses = (await account.get().catch(() => null))?.addresses ?? this.addresses;
      }
    },

    askDelete(a: Address) {
      this.deleting = a;
    },
    closeDelete() {
      if (!this.deleteLoading) this.deleting = null;
    },
    async confirmDelete() {
      const a = this.deleting;
      if (!a) return;
      this.deleteLoading = true;
      try {
        await account.removeAddress(a.id);
        this.addresses = (await account.get()).addresses;
      } catch {
        notify(t('cart.error'));
      }
      this.deleteLoading = false;
      this.deleting = null;
    },

    // ---- Profile ------------------------------------------------------------------------

    async saveProfile() {
      const name = this.profileForm.name.trim();
      const phone = cleanPhone(this.profileForm.phone);
      this.errors.clear();
      if (!name) this.errors.set('name', t('checkout.required'));
      if (phone && !PHONE.test(phone)) this.errors.set('phone', t('checkout.badPhone'));
      if (this.errors.any()) return;
      this.saving = true;
      try {
        await account.update({ name, phone: phone ? toE164(phone) : null });
        if (this.profile) this.profile = { ...this.profile, name };
        notify(t('account.saved'));
      } catch {
        notify(t('cart.error'));
      }
      this.saving = false;
    },

    async signOut() {
      try {
        await account.signOut();
      } finally {
        rememberSignIn(false);
        location.assign(`${prefix}/sign-in`);
      }
    },
  };
};

/** One of the shopper's orders: the tracking page's component, opened by the session. */
const accountOrder = (number: string) => ({
  ...track(),
  async init(this: ReturnType<typeof track> & { notice: string }) {
    if (!signedIn()) return toSignIn();
    try {
      const found = await account.order(number);
      this.order = orderShown(found.order);
      this.token = found.token;
      this.canCancel = true;
      this.canPay = true;
      void this.offerReturn();
    } catch (err) {
      if (signedOut(err)) {
        rememberSignIn(false);
        return toSignIn();
      }
      this.notice = t('track.notFound');
    }
  },
});

Alpine.data('Account', accountPage);
Alpine.data('AccountOrder', accountOrder);
