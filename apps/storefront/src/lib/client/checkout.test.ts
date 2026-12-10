import { describe, expect, it, vi } from 'vitest';
import { ShopError } from './api';
import {
  afterPlaced,
  attemptKey,
  type CheckoutValues,
  changedPrices,
  checkDetails,
  codeDigits,
  codeRefusal,
  draftBody,
  localPhone,
  newAttempt,
  orderBody,
  orderProblem,
  placeOrder,
  toE164,
} from './checkout';

const values: CheckoutValues = {
  name: ' Rima ',
  phone: '০১৭১২-৩৪৫৬৭৮',
  email: '',
  divisionId: 3,
  districtId: 47,
  areaId: 512,
  line: ' House 4, Road 2 ',
  note: '',
  paymentMethod: 'cod',
  acceptTerms: false,
  saveDetails: false,
};
const rules = { email: 'optional', terms: false, served: true } as const;

function memory() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  } as unknown as Storage;
}

describe('phones', () => {
  it('reads a phone in any usual form', () => {
    expect(toE164('01712 345678')).toBe('+8801712345678');
    expect(toE164('+880 1712-345678')).toBe('+8801712345678');
    expect(toE164('৮৮০১৭১২৩৪৫৬৭৮')).toBe('+8801712345678');
    expect(localPhone('+8801712345678')).toBe('01712-345678');
  });
});

describe('checkDetails', () => {
  it('passes good details', () => {
    expect(checkDetails(values, rules)).toEqual({});
  });

  it('names each problem in the form’s order', () => {
    const bad = { ...values, name: ' ', phone: '12345', email: 'x@', areaId: 0, line: '' };
    expect(checkDetails(bad, { email: 'optional', terms: true, served: true })).toEqual({
      name: 'required',
      phone: 'badPhone',
      email: 'badEmail',
      areaId: 'areaPick',
      line: 'required',
      acceptTerms: 'required',
    });
  });

  it('asks for email only when the store does, and flags an unserved area', () => {
    expect(checkDetails(values, { ...rules, email: 'required' })).toEqual({ email: 'required' });
    expect(checkDetails({ ...values, email: 'x@' }, { ...rules, email: 'hidden' })).toEqual({});
    expect(checkDetails(values, { ...rules, served: false })).toEqual({ areaId: 'noDelivery' });
  });
});

describe('orderBody and draftBody', () => {
  it('trims and leaves out what is empty', () => {
    expect(orderBody(values, 90_000, {})).toEqual({
      contact: { name: 'Rima', phone: '01712345678' },
      address: { divisionId: 3, districtId: 47, areaId: 512, line: 'House 4, Road 2' },
      paymentMethod: 'cod',
      expectedTotal: 90_000,
    });
    const full = orderBody(
      { ...values, email: 'r@x.bd', note: 'Call first', acceptTerms: true, saveDetails: true },
      1,
      { fbp: 'fb.1.1700000000000.1' },
    );
    expect(full).toMatchObject({
      contact: { email: 'r@x.bd' },
      note: 'Call first',
      acceptTerms: true,
      saveDetails: true,
      attribution: { fbp: 'fb.1.1700000000000.1' },
    });
  });

  it('saves a draft only once the phone is a mobile number', () => {
    expect(draftBody({ phone: '0171' })).toBeNull();
    expect(draftBody({ phone: '01712345678', name: 'Rima', areaId: 0, line: 'x' })).toEqual({
      phone: '01712345678',
      name: 'Rima',
      address: { line: 'x' },
    });
  });
});

describe('placing an order', () => {
  it('keeps one key per attempt until the order is placed', () => {
    const s = memory();
    const key = attemptKey(s);
    expect(attemptKey(s)).toBe(key);
    newAttempt(s);
    expect(attemptKey(s)).not.toBe(key);
  });

  it('retries once under a new key when the cart changed, with a fresh check', async () => {
    const s = memory();
    const keys: string[] = [];
    const api = vi.fn(
      async (_route: string, init?: { headers?: Record<string, string>; body?: unknown }) => {
        keys.push(init?.headers?.['idempotency-key'] ?? '');
        if (keys.length === 1) throw new ShopError(409, 'idempotency_key_reused', {});
        return { id: 'o1', displayNumber: '1001', total: 1, viewToken: 't', payUrl: null };
      },
    );
    const fresh = vi.fn();
    const placed = await placeOrder(
      api as never,
      { a: 1 },
      { turnstile: async () => 'tok', fresh, otp: 'otp1' },
      s,
    );
    expect(placed.id).toBe('o1');
    expect(fresh).toHaveBeenCalledOnce();
    expect(keys[0]).not.toBe(keys[1]);
    expect(api.mock.calls[1]?.[1]?.body).toEqual({ a: 1, turnstileToken: 'tok', otpToken: 'otp1' });
    // Placed: the next order gets a new key.
    expect(attemptKey(s)).not.toBe(keys[1]);
  });

  it('goes to the payment page, or the thanks page with its token', () => {
    const placed = { id: 'o', displayNumber: '1', total: 1, viewToken: 'vt', payUrl: null };
    expect(afterPlaced(placed, '/orders/thanks', 'cod')).toBe('/orders/thanks#vt');
    expect(afterPlaced(placed, '/orders/thanks', 'online')).toBe(
      '/orders/thanks?payment=pending#vt',
    );
    expect(afterPlaced({ ...placed, payUrl: 'https://pay' }, '/x', 'online')).toBe('https://pay');
  });

  it('reads a refusal', () => {
    const body = { contact: { phone: '01712345678' } };
    const e = (code: string, b: Record<string, unknown> = {}) => new ShopError(400, code, b);
    expect(orderProblem(e('otp_required'), body)).toEqual({ kind: 'otp', phone: '01712345678' });
    expect(orderProblem(e('cod_unavailable', { reason: 'advance_required' }), body).kind).toBe(
      'advance_required',
    );
    expect(orderProblem(e('cart_invalid'), body).kind).toBe('stock');
    expect(
      orderProblem(e('validation_failed', { errors: [{ path: 'turnstileToken' }] }), body).kind,
    ).toBe('turnstile');
    expect(
      orderProblem(e('validation_failed', { errors: [{ path: 'address.areaId' }] }), body),
    ).toEqual({ kind: 'invalid', fields: [{ field: 'areaId', noDelivery: true }] });
    expect(orderProblem(new Error('x'), body).kind).toBe('error');
  });

  it('finds the lines whose price changed', () => {
    const l = { variantId: 'a', unitPrice: 100 };
    const before = { lines: [l, { variantId: 'b', unitPrice: 5 }] };
    const after = {
      lines: [
        { ...l, unitPrice: 120 },
        { variantId: 'b', unitPrice: 5 },
      ],
    };
    expect([...changedPrices(before as never, after as never)]).toEqual([['a', 100]]);
  });
});

describe('the phone code', () => {
  it('takes six digits in any numerals', () => {
    expect(codeDigits('১২৩ ৪৫৬')).toBe('123456');
    expect(codeDigits('12345')).toBeNull();
  });

  it('tells an expired code from a wrong one', () => {
    const e = (code: string) => new ShopError(400, 'validation_failed', { errors: [{ code }] });
    expect(codeRefusal(e('expired'))).toBe('expired');
    expect(codeRefusal(e('locked'))).toBe('expired');
    expect(codeRefusal(e('mismatch'))).toBe('wrong');
    expect(codeRefusal(new ShopError(429, 'rate_limited', {}))).toBe('rate_limited');
  });
});
