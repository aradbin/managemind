import { describe, expect, it } from 'vitest';
import { ShopError } from '../../../lib/client/api';
import { createRouter, fleetError, reply, setErrorMessages } from './router';

const req = (method: 'get' | 'post' | 'put' | 'delete', url: string, data?: unknown) => ({
  method,
  url,
  params: { page: 2 },
  data,
  signal: undefined,
});

describe('the bridge router', () => {
  it('matches method and path, with named parts', async () => {
    const r = createRouter();
    r.put('/cart/items/:id', ({ params, data, query }) => ({ id: params.id, data, query }));
    r.get('/cart', () => ({ items: [] }));
    expect(await r.handle(req('put', '/cart/items/a%20b', { qty: 2 }))).toEqual({
      status: 200,
      data: { id: 'a b', data: { qty: 2 }, query: { page: 2 } },
    });
    expect(await r.handle(req('get', '/cart/'))).toEqual({ status: 200, data: { items: [] } });
    expect((await r.handle(req('post', '/cart'))).status).toBe(404);
  });

  it('answers a status of its own', async () => {
    const r = createRouter();
    r.post('/contact', () => reply(422, { message: 'Bad' }));
    expect(await r.handle(req('post', '/contact'))).toEqual({
      status: 422,
      data: { message: 'Bad' },
    });
  });

  it('turns our API’s problems into FleetCart’s error body', async () => {
    setErrorMessages({ error: 'Something went wrong', notFound: 'Not found' });
    const r = createRouter();
    r.post('/checkout', () => {
      throw new ShopError(400, 'validation_failed', {
        errors: [{ path: 'contact.email', message: 'Invalid email' }],
      });
    });
    expect(await r.handle(req('post', '/checkout'))).toEqual({
      status: 400,
      data: { message: 'Something went wrong', errors: { email: ['Invalid email'] } },
    });
  });

  it('lets other failures through, for the wrapper to call them network errors', async () => {
    const r = createRouter();
    r.get('/x', () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(r.handle(req('get', '/x'))).rejects.toThrow('Failed to fetch');
  });

  it('keeps the API’s own message', () => {
    expect(fleetError(new ShopError(409, 'x', { message: 'Sold out' }))).toEqual({
      message: 'Sold out',
    });
  });
});
