// Checkout without its markup (phase-4-plan §3.5, phase-5a-plan §3.3–§3.4,
// §3.14, phase-6-plan §3.2): the state /api/checkout answers, the shopper's
// details checked the way the server will, the saved-as-typed draft, the
// phone code, and "Place order" under an idempotency key kept in
// sessionStorage, so a double tap, a lost response or a reload sends the
// same key and never makes two orders. A theme binds these to its own form.
import type { Api } from './api';
import { ShopError } from './api';
import type { Cart } from './cart';
import { latin } from './format';

export interface SavedAddress {
  id: string;
  name: string;
  phone: string;
  divisionId: number;
  districtId: number;
  areaId: number;
  line: string;
  label: string | null;
  isDefault: boolean;
}

export interface CheckoutState {
  cart: Cart;
  cod: { enabled: boolean; maxOrderValue: number | null };
  online: { enabled: boolean; advance: 'never' | 'always' | 'flagged' };
  holiday: { active: boolean; message: { bn?: string; en?: string } };
  email: 'optional' | 'required' | 'hidden';
  termsCheckbox: boolean;
  accounts: boolean;
  /** The signed-in shopper's details and saved addresses (§3.11). */
  account: {
    name: string;
    email: string;
    phone: string | null;
    addresses: SavedAddress[];
  } | null;
  turnstileSiteKey: string | null;
  recovery: { save: boolean };
}

export interface Placed {
  id: string;
  displayNumber: string;
  total: number;
  viewToken: string;
  payUrl: string | null;
}

export type PaymentMethod = 'cod' | 'cod_with_advance' | 'online';

/** A Bangladeshi mobile number in any of its usual forms. */
export const PHONE = /^(?:\+?88)?0?1[3-9]\d{8}$/;

/** The phone as typed, without spaces and dashes, in Latin digits. */
export const cleanPhone = (s: string) => latin(s.trim()).replace(/[\s\-.()]/g, '');

/** 01XXXXXXXXX in any of its usual forms, as +8801XXXXXXXXX. */
export const toE164 = (s: string) => `+880${cleanPhone(s).replace(/^(?:\+?88)?0?/, '')}`;

/** +8801712345678 as 01712-345678, as numbers are written on the forms. */
export function localPhone(e164: string): string {
  const local = e164.replace(/^\+?88/, '');
  return /^01\d{9}$/.test(local) ? `${local.slice(0, 5)}-${local.slice(5)}` : local;
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CheckoutValues {
  name: string;
  phone: string;
  email: string;
  divisionId: number;
  districtId: number;
  areaId: number;
  line: string;
  note: string;
  paymentMethod: PaymentMethod;
  acceptTerms: boolean;
  saveDetails: boolean;
}

export type CheckoutField = 'name' | 'phone' | 'email' | 'areaId' | 'line' | 'acceptTerms';
export type FieldProblem = 'required' | 'badPhone' | 'badEmail' | 'areaPick' | 'noDelivery';

/**
 * The obvious problems, in the form's order, before the server checks it
 * all again. `email` and `terms` say what the store asks for; `served` is
 * false once the chosen area turned out to have no delivery.
 */
export function checkDetails(
  v: CheckoutValues,
  rules: { email: 'optional' | 'required' | 'hidden'; terms: boolean; served: boolean },
): Partial<Record<CheckoutField, FieldProblem>> {
  const out: Partial<Record<CheckoutField, FieldProblem>> = {};
  if (!v.name.trim()) out.name = 'required';
  const phone = cleanPhone(v.phone);
  if (!phone) out.phone = 'required';
  else if (!PHONE.test(phone)) out.phone = 'badPhone';
  if (rules.email !== 'hidden') {
    const email = v.email.trim();
    if (!email && rules.email === 'required') out.email = 'required';
    else if (email && !EMAIL.test(email)) out.email = 'badEmail';
  }
  if (!v.areaId) out.areaId = 'areaPick';
  else if (!rules.served) out.areaId = 'noDelivery';
  if (!v.line.trim()) out.line = 'required';
  if (rules.terms && !v.acceptTerms) out.acceptTerms = 'required';
  return out;
}

/** The order's body, from details that passed checkDetails. */
export function orderBody(
  v: CheckoutValues,
  expectedTotal: number,
  attribution?: Record<string, unknown>,
): Record<string, unknown> {
  const email = v.email.trim();
  const note = v.note.trim();
  return {
    contact: { name: v.name.trim(), phone: cleanPhone(v.phone), ...(email ? { email } : {}) },
    address: {
      divisionId: v.divisionId,
      districtId: v.districtId,
      areaId: v.areaId,
      line: v.line.trim(),
    },
    ...(note ? { note } : {}),
    paymentMethod: v.paymentMethod,
    expectedTotal,
    ...(v.acceptTerms ? { acceptTerms: true } : {}),
    ...(v.saveDetails ? { saveDetails: true } : {}),
    // Only with the shopper's consent to cookies (phase-9-plan §3.1.6).
    ...(attribution && Object.keys(attribution).length ? { attribution } : {}),
  };
}

/**
 * The draft saved as it is typed (phase-6-plan §3.2), once the phone is a
 * valid mobile number; null before that.
 */
export function draftBody(v: Partial<CheckoutValues>): Record<string, unknown> | null {
  const phone = cleanPhone(v.phone ?? '');
  if (!PHONE.test(phone)) return null;
  const id = (k: 'divisionId' | 'districtId' | 'areaId') =>
    Number(v[k]) > 0 ? { [k]: Number(v[k]) } : {};
  const name = v.name?.trim();
  const email = v.email?.trim();
  const line = v.line?.trim();
  return {
    phone,
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
    address: {
      ...id('divisionId'),
      ...id('districtId'),
      ...id('areaId'),
      ...(line ? { line } : {}),
    },
  };
}

/**
 * Saves the draft 2 seconds after the last change, only when it changed;
 * a refusal (409, 429) or "Don't save" stops it for the page.
 */
export function draftSaver(api: Api, delay = 2000) {
  let stopped = false;
  let last = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = async (body: Record<string, unknown> | null) => {
    if (stopped || !body) return;
    const json = JSON.stringify(body);
    if (json === last) return;
    last = json;
    try {
      await api('/checkout/draft', { method: 'PUT', body });
    } catch (e) {
      // Saving never gets in the shopper's way; a refusal just stops it.
      if (e instanceof ShopError && (e.status === 409 || e.status === 429)) stopped = true;
    }
  };
  return {
    /** Call on every change with the form's current values. */
    changed(values: Partial<CheckoutValues>) {
      clearTimeout(timer);
      timer = setTimeout(() => void save(draftBody(values)), delay);
    },
    /** "Don't save": stops and deletes what was saved. */
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await api('/checkout/draft', { method: 'DELETE' }).catch(() => {});
    },
  };
}

const KEY = 'mm_checkout_key';

/** One key per attempt: kept until the order is placed, so retries reuse it. */
export function attemptKey(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = session(),
): string {
  let key: string | null = null;
  try {
    key = storage?.getItem(KEY) ?? null;
    if (!key) {
      key = crypto.randomUUID();
      storage?.setItem(KEY, key);
    }
  } catch {
    key = key ?? crypto.randomUUID();
  }
  return key;
}

/** The order is placed (or the cart changed): the next attempt gets a new key. */
export function newAttempt(storage: Pick<Storage, 'removeItem'> | null = session()): void {
  try {
    storage?.removeItem(KEY);
  } catch {}
}

function session(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Places the order under the attempt's key. When the cart changed since the
 * last try under that key, starts a new attempt once (`fresh` gets a new
 * Turnstile token for it, as the first try spent its own).
 */
export async function placeOrder(
  api: Api,
  body: Record<string, unknown>,
  tokens: { turnstile?: () => Promise<string | undefined>; fresh?: () => void; otp?: string },
  storage?: Storage | null,
): Promise<Placed> {
  const send = async (key: string) => {
    const turnstileToken = await tokens.turnstile?.();
    return api<Placed>('/checkout/orders', {
      body: {
        ...body,
        ...(turnstileToken ? { turnstileToken } : {}),
        ...(tokens.otp ? { otpToken: tokens.otp } : {}),
      },
      headers: { 'idempotency-key': key },
    });
  };
  const store = storage === undefined ? session() : storage;
  let placed: Placed;
  try {
    placed = await send(attemptKey(store));
  } catch (err) {
    if (!(err instanceof ShopError && err.code === 'idempotency_key_reused')) throw err;
    tokens.fresh?.();
    newAttempt(store);
    placed = await send(attemptKey(store));
  }
  newAttempt(store);
  return placed;
}

/** Where a placed order goes next: the payment page, or the thanks page with its token. */
export function afterPlaced(placed: Placed, thanks: string, method: PaymentMethod): string {
  if (placed.payUrl) return placed.payUrl;
  // Online, but the payment page didn't open: the order page offers "pay now".
  const pending = method !== 'cod' ? '?payment=pending' : '';
  return `${thanks}${pending}#${placed.viewToken}`;
}

/** What a refused order means for the page. */
export type OrderProblem =
  | { kind: 'price_changed' }
  | { kind: 'stock' }
  | { kind: 'paused' }
  | { kind: 'otp'; phone: string }
  | { kind: 'advance_required' }
  | { kind: 'cod_unavailable' }
  | { kind: 'rate_limited' }
  | { kind: 'turnstile' }
  | { kind: 'invalid'; fields: { field: string; noDelivery: boolean }[] }
  | { kind: 'empty' }
  | { kind: 'error' };

export function orderProblem(err: unknown, body: Record<string, unknown>): OrderProblem {
  if (!(err instanceof ShopError)) return { kind: 'error' };
  const b = err.body;
  switch (err.code) {
    case 'price_changed':
      return { kind: 'price_changed' };
    case 'insufficient_stock':
    case 'cart_invalid':
      return { kind: 'stock' };
    case 'checkout_paused':
      return { kind: 'paused' };
    case 'otp_required':
      return { kind: 'otp', phone: (body.contact as { phone: string }).phone };
    case 'cod_unavailable':
      return b.reason === 'advance_required'
        ? { kind: 'advance_required' }
        : { kind: 'cod_unavailable' };
    case 'rate_limited':
      return { kind: 'rate_limited' };
    case 'validation_failed': {
      const paths = ((b.errors as { path: string }[] | undefined) ?? []).map((e) => e.path);
      if (paths.some((p) => p.split('.').at(-1) === 'turnstileToken')) return { kind: 'turnstile' };
      return {
        kind: 'invalid',
        fields: paths
          .map((p) => {
            const field = p.split('.').at(-1) ?? '';
            return { field, noDelivery: field === 'areaId' && p.startsWith('address') };
          })
          .filter((f) => f.field),
      };
    }
    case 'not_found':
      return { kind: 'empty' };
    default:
      return { kind: 'error' };
  }
}

/** The lines whose price changed since `before`, with the price seen then. */
export function changedPrices(before: Cart | null, after: Cart): Map<string, number> {
  const seen = new Map((before?.lines ?? []).map((l) => [l.variantId, l.unitPrice]));
  const out = new Map<string, number>();
  for (const l of after.lines) {
    const was = seen.get(l.variantId);
    if (was !== undefined && was !== l.unitPrice) out.set(l.variantId, was);
  }
  return out;
}

/** The phone code (phase-5a-plan §3.14): texted to the order's phone, then checked. */
export function phoneCode(api: Api) {
  return {
    send: (phone: string, turnstileToken?: string) =>
      api('/checkout/otp', { body: { phone, ...(turnstileToken ? { turnstileToken } : {}) } }),
    verify: (phone: string, code: string) =>
      api<{ otpToken: string }>('/checkout/otp/verify', { body: { phone, code } }),
  };
}

/** Six digits from what was typed, in any numerals; null when it isn't six. */
export function codeDigits(typed: string): string | null {
  const code = latin(typed).replace(/\D/g, '');
  return code.length === 6 ? code : null;
}

/** Why a code was refused: expired (ask for a new one) or wrong. */
export function codeRefusal(err: unknown): 'expired' | 'wrong' | 'rate_limited' {
  if (!(err instanceof ShopError)) return 'wrong';
  if (err.code === 'rate_limited') return 'rate_limited';
  const reason = (err.body.errors as { code: string }[] | undefined)?.[0]?.code;
  return reason === 'locked' || reason === 'expired' ? 'expired' : 'wrong';
}

/** Seconds before another code may be asked for. */
export const RESEND_AFTER = 45;
