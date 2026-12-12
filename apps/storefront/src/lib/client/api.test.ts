import { describe, expect, it, vi } from 'vitest';
import { createApi, fieldProblems, imageUrl, ShopError } from './api';

const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('createApi', () => {
  it('GETs with the locale and no body', async () => {
    const fetcher = answer(200, { ok: 1 });
    const api = createApi('bn', fetcher as unknown as typeof fetch);
    expect(await api('/cart')).toEqual({ ok: 1 });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/cart?locale=bn');
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(init.credentials).toBe('same-origin');
  });

  it('POSTs a body as JSON unless a method is given, and keeps a query', async () => {
    const fetcher = answer(200, {});
    const api = createApi('en', fetcher as unknown as typeof fetch);
    await api('/products?q=tea', { body: { a: 1 }, headers: { 'idempotency-key': 'k' } });
    await api('/cart/code', { method: 'PUT', body: { code: 'X' } });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/products?q=tea&locale=en');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/json');
    expect((init.headers as Record<string, string>)['idempotency-key']).toBe('k');
    expect((fetcher.mock.calls[1] as unknown as [string, RequestInit])[1].method).toBe('PUT');
  });

  it('throws ShopError with the API’s code, or http_<status>', async () => {
    const api = createApi(
      'en',
      answer(409, { code: 'price_changed', x: 1 }) as unknown as typeof fetch,
    );
    const err = (await api('/checkout/orders', { body: {} }).catch((e) => e)) as ShopError;
    expect(err).toBeInstanceOf(ShopError);
    expect(err.status).toBe(409);
    expect(err.code).toBe('price_changed');
    expect(err.body.x).toBe(1);
    const bare = createApi(
      'en',
      vi.fn(async () => new Response('oops', { status: 502 })) as unknown as typeof fetch,
    );
    expect(((await bare('/cart').catch((e) => e)) as ShopError).code).toBe('http_502');
  });
});

describe('fieldProblems', () => {
  it('names each field by its last path segment', () => {
    const err = new ShopError(400, 'validation_failed', {
      errors: [{ path: 'address.areaId', code: 'invalid' }, { path: 'turnstileToken' }],
    });
    expect(fieldProblems(err)).toEqual([
      { path: 'address.areaId', field: 'areaId', code: 'invalid' },
      { path: 'turnstileToken', field: 'turnstileToken' },
    ]);
    expect(fieldProblems(new Error('x'))).toEqual([]);
  });
});

describe('imageUrl', () => {
  const image = {
    files: [
      { width: 120, file: 'a-120.webp' },
      { width: 320, file: 'a-320.webp' },
    ],
  };
  it('takes the smallest file wide enough, else the largest', () => {
    expect(imageUrl(image, 160)).toBe('/media/a-320.webp');
    expect(imageUrl(image, 100)).toBe('/media/a-120.webp');
    expect(imageUrl(image, 800)).toBe('/media/a-320.webp');
    expect(imageUrl(null)).toBeNull();
  });
});
