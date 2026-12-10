// The shopper's account (phase-4-plan §3.11, phase-5a-plan §3.14): sign-in
// by a code to the email or the phone, the profile, the orders placed while
// signed in, reorder and saved addresses. Everything goes through /api on
// the store's own host; the session cookie never leaves /api. No DOM.
import type { Api } from './api';
import { ShopError } from './api';
import type { SavedAddress } from './checkout';
import type { OrderView } from './order';

export type Address = SavedAddress;

export interface Account {
  profile: { id: string; name: string; email: string; phone: string | null };
  addresses: Address[];
}

export interface AccountOrder {
  id: string;
  displayNumber: string;
  status: string;
  total: number;
  itemCount: number;
  placedAt: string;
}

export interface AddressInput {
  name: string;
  phone: string;
  divisionId: number;
  districtId: number;
  areaId: number;
  line: string;
  label?: string | null;
  isDefault?: boolean;
}

const turnstile = (token?: string) => (token ? { headers: { 'x-turnstile-token': token } } : {});

export function accountCalls(api: Api) {
  return {
    sendEmailCode: (email: string, token?: string) =>
      api('/auth/email-otp/send-verification-otp', {
        body: { email, type: 'sign-in' },
        ...turnstile(token),
      }),
    sendPhoneCode: (phoneNumber: string, token?: string) =>
      api('/auth/phone-number/send-otp', { body: { phoneNumber }, ...turnstile(token) }),
    verifyEmail: (email: string, otp: string) =>
      api('/auth/sign-in/email-otp', { body: { email, otp } }),
    verifyPhone: (phoneNumber: string, code: string) =>
      api('/auth/phone-number/verify', { body: { phoneNumber, code } }),
    signOut: () => api('/auth/sign-out', { body: {} }),
    /** The signed-in shopper; 401 when nobody is. */
    get: () => api<Account>('/account'),
    update: (body: { name: string; phone: string | null }) =>
      api('/account', { method: 'PATCH', body }),
    orders: () => api<AccountOrder[]>('/account/orders'),
    /** One of the shopper's orders by number, with the token that cancels, pays and returns. */
    order: (number: string) =>
      api<{ order: OrderView; token: string }>(
        `/account/orders/${encodeURIComponent(number.replace(/\D/g, ''))}`,
      ),
    reorder: (orderId: string) =>
      api<{ cart: { itemCount: number }; added: number; skipped: number }>(
        `/account/orders/${orderId}/reorder`,
        { method: 'POST', body: {} },
      ),
    wishlist: () => api<{ ids: string[] }>('/account/wishlist'),
    wishlistProducts: (page: number) =>
      api<{ items: unknown[]; total: number; page: number; pageCount: number }>(
        `/account/wishlist/products?page=${page}`,
      ),
    save: (productId: string) => api(`/account/wishlist/${productId}`, { method: 'PUT', body: {} }),
    unsave: (productId: string) => api(`/account/wishlist/${productId}`, { method: 'DELETE' }),
    addAddress: (body: AddressInput) => api<Address>('/account/addresses', { body }),
    updateAddress: (id: string, body: AddressInput) =>
      api<Address>(`/account/addresses/${id}`, { method: 'PATCH', body }),
    removeAddress: (id: string) => api(`/account/addresses/${id}`, { method: 'DELETE' }),
    makeDefault: (id: string) =>
      api(`/account/addresses/${id}`, { method: 'PATCH', body: { isDefault: true } }),
  };
}
export type AccountCalls = ReturnType<typeof accountCalls>;

/** Why sign-in was refused: too many tries, the human check, or something else. */
export function signInProblem(e: unknown): 'tooMany' | 'check' | 'error' {
  if (!(e instanceof ShopError)) return 'error';
  if (e.status === 429) return 'tooMany';
  const fields = (e.body.errors ?? []) as { path?: string }[];
  return fields.some((f) => f.path === 'turnstileToken') ? 'check' : 'error';
}

/** Whether a call failed because nobody is signed in. */
export const signedOut = (e: unknown) => e instanceof ShopError && e.status === 401;

/** An address saved as an AddressInput again, for "Undo" after removing it. */
export const addressInput = (a: Address): AddressInput => ({
  name: a.name,
  phone: a.phone,
  divisionId: a.divisionId,
  districtId: a.districtId,
  areaId: a.areaId,
  line: a.line,
  ...(a.label ? { label: a.label } : {}),
  isDefault: a.isDefault,
});
