import { afterEach, describe, expect, it, vi } from 'vitest';
import axios, { type Handler, type Request, setHandler } from './axios';

function answering(status: number, data: unknown = {}) {
  const seen: Request[] = [];
  const handler: Handler = async (req) => {
    seen.push(req);
    return { status, data };
  };
  setHandler(handler);
  return seen;
}

afterEach(() => {
  axios.defaults.baseURL = '';
});

describe('the axios wrapper', () => {
  it('sends each method with its body and answers data and status', async () => {
    const seen = answering(200, { ok: true });
    const r = await axios.get('/cart');
    expect(r.data).toEqual({ ok: true });
    expect(r.status).toBe(200);
    await axios.post('/cart/items', { qty: 1 });
    await axios.put('/cart/items/3', { qty: 2 });
    await axios.delete('/cart/items/3');
    expect(seen.map((s) => [s.method, s.url, s.data])).toEqual([
      ['get', '/cart', undefined],
      ['post', '/cart/items', { qty: 1 }],
      ['put', '/cart/items/3', { qty: 2 }],
      ['delete', '/cart/items/3', undefined],
    ]);
  });

  it('passes params, leaving out null and undefined, and merges a query string', async () => {
    const seen = answering(200);
    await axios.get('/products?sort=latest', {
      params: {
        query: 'tea',
        category: null,
        brand: undefined,
        page: 2,
        attribute: { size: ['m'] },
      },
    });
    expect(seen[0]?.url).toBe('/products');
    expect(seen[0]?.params).toEqual({
      sort: 'latest',
      query: 'tea',
      page: 2,
      attribute: { size: ['m'] },
    });
  });

  it('strips the origin and the base URL', async () => {
    const seen = answering(200);
    axios.defaults.baseURL = 'https://shop.test/en';
    await axios.get('https://shop.test/en/cart/items');
    await axios.get('/en/compare');
    await axios.get('/wishlist');
    expect(seen.map((s) => s.url)).toEqual(['/cart/items', '/compare', '/wishlist']);
  });

  it('rejects outside 2xx with the response, as axios does', async () => {
    answering(422, { message: 'The given data was invalid.', errors: { email: ['Required'] } });
    const err = await axios.post('/checkout', {}).catch((e: unknown) => e);
    expect(axios.isAxiosError(err)).toBe(true);
    expect(axios.isCancel(err)).toBe(false);
    const { response, code } = err as {
      response: { status: number; data: { message: string } };
      code: string;
    };
    expect(response.status).toBe(422);
    expect(response.data.message).toBe('The given data was invalid.');
    expect(code).toBe('ERR_BAD_REQUEST');
  });

  it('turns a handler failure into a network error with no response', async () => {
    setHandler(async () => {
      throw new TypeError('Failed to fetch');
    });
    const err = await axios.get('/cart').catch((e: unknown) => e);
    expect(axios.isAxiosError(err)).toBe(true);
    if (axios.isAxiosError(err)) {
      expect(err.response).toBeUndefined();
      expect(err.code).toBe('ERR_NETWORK');
    }
  });

  it('cancels with an AbortSignal, before or during the request', async () => {
    const before = new AbortController();
    before.abort();
    const handler = vi.fn<Handler>(async () => ({ status: 200, data: {} }));
    setHandler(handler);
    const early = await axios
      .put('/cart/items/1', {}, { signal: before.signal })
      .catch((e: unknown) => e);
    expect(axios.isCancel(early)).toBe(true);
    expect(axios.isAxiosError(early)).toBe(true);
    expect(handler).not.toHaveBeenCalled();

    setHandler(() => new Promise(() => {}));
    const during = new AbortController();
    const pending = axios.get('/cart', { signal: during.signal }).catch((e: unknown) => e);
    during.abort();
    expect(axios.isCancel(await pending)).toBe(true);
  });

  it('keeps the defaults the template sets', () => {
    axios.defaults.headers.common['X-Requested-With'] = 'XMLHttpRequest';
    expect(axios.defaults.headers.common['X-Requested-With']).toBe('XMLHttpRequest');
    expect(axios.isAxiosError(new Error('x'))).toBe(false);
    expect(axios.isCancel(null)).toBe(false);
  });
});
