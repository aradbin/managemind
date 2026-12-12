// The template's axios, replaced at build time (theme-replacement-plan D2):
// the build aliases the module name `axios` to this file, so the template's
// `window.axios = axios` gets an object with the same face, and every
// request goes to the bridge's route handler instead of the network. Only
// what the template uses is here: get, post, put, delete, `params`,
// `signal`, `defaults.baseURL`, `defaults.headers.common`, `isAxiosError`,
// `isCancel`, a response's `data` and `status`, and an error's `response`.
// Anything else is missing on purpose, so a new use fails loudly in a test.

import { shown } from '../../../lib/client/consent';

export interface RequestConfig {
  params?: Record<string, unknown>;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface Request {
  method: 'get' | 'post' | 'put' | 'delete';
  /** The path, without the origin and base URL: "/cart/items/12". */
  url: string;
  /** Query parameters, with null and undefined left out, as axios does. */
  params: Record<string, unknown>;
  data: unknown;
  signal: AbortSignal | undefined;
}

export interface AxiosResponse<T = unknown> {
  data: T;
  status: number;
  headers: Record<string, string>;
  config: RequestConfig & { url: string; method: Request['method'] };
}

/** What a route answers: a status and a body, as the template's server would. */
export type Handler = (req: Request) => Promise<{ status: number; data: unknown }>;

export class AxiosError<T = unknown> extends Error {
  readonly isAxiosError = true;
  constructor(
    message: string,
    readonly code: string,
    readonly response?: AxiosResponse<T>,
  ) {
    super(message);
    this.name = 'AxiosError';
  }
}

export class CanceledError extends AxiosError {
  readonly __CANCEL__ = true;
  constructor() {
    super('canceled', 'ERR_CANCELED');
    this.name = 'CanceledError';
  }
}

let handler: Handler = async () => ({ status: 404, data: { message: 'Not found' } });

/** The bridge sets the handler once, before the template's scripts run. */
export function setHandler(next: Handler): void {
  handler = next;
}

const defaults = {
  baseURL: '',
  headers: { common: {} as Record<string, string> },
};

/** "https://shop.test/en/cart/items?x=1" or "/en/cart/items" → "/cart/items", params merged. */
function split(url: string, params: Record<string, unknown> | undefined) {
  const base = defaults.baseURL.replace(/\/+$/, '');
  let path = url;
  if (/^https?:\/\//.test(path)) {
    const u = new URL(path);
    path = u.pathname + u.search;
  }
  const basePath = /^https?:\/\//.test(base) ? new URL(base).pathname.replace(/\/+$/, '') : base;
  if (basePath && (path === basePath || path.startsWith(`${basePath}/`)))
    path = path.slice(basePath.length) || '/';
  const [pathname = '/', query = ''] = path.split('?');
  const merged: Record<string, unknown> = {};
  for (const [k, v] of new URLSearchParams(query)) merged[k] = v;
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== null && v !== undefined) merged[k] = v;
  }
  return { url: pathname.startsWith('/') ? pathname : `/${pathname}`, params: merged };
}

async function request<T>(
  method: Request['method'],
  url: string,
  data: unknown,
  config: RequestConfig = {},
): Promise<AxiosResponse<T>> {
  const { signal } = config;
  // A prerendered page asks nothing (cart, wishlist, the shopper) until it is shown.
  await shown();
  if (signal?.aborted) throw new CanceledError();
  const target = split(url, config.params);
  const settle = handler({ method, url: target.url, params: target.params, data, signal });
  const aborted = new Promise<never>((_, reject) => {
    signal?.addEventListener('abort', () => reject(new CanceledError()), { once: true });
  });
  let answer: { status: number; data: unknown };
  try {
    answer = await (signal ? Promise.race([settle, aborted]) : settle);
  } catch (e) {
    if (e instanceof AxiosError) throw e;
    if (e instanceof DOMException && e.name === 'AbortError') throw new CanceledError();
    throw new AxiosError(e instanceof Error ? e.message : 'Network Error', 'ERR_NETWORK');
  }
  const response: AxiosResponse<T> = {
    data: answer.data as T,
    status: answer.status,
    headers: {},
    config: { ...config, url, method },
  };
  if (answer.status >= 200 && answer.status < 300) return response;
  throw new AxiosError(
    `Request failed with status code ${answer.status}`,
    answer.status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST',
    response,
  );
}

const axios = {
  defaults,
  get: <T = unknown>(url: string, config?: RequestConfig) =>
    request<T>('get', url, undefined, config),
  delete: <T = unknown>(url: string, config?: RequestConfig) =>
    request<T>('delete', url, undefined, config),
  post: <T = unknown>(url: string, data?: unknown, config?: RequestConfig) =>
    request<T>('post', url, data, config),
  put: <T = unknown>(url: string, data?: unknown, config?: RequestConfig) =>
    request<T>('put', url, data, config),
  isAxiosError: (e: unknown): e is AxiosError =>
    typeof e === 'object' && e !== null && (e as { isAxiosError?: unknown }).isAxiosError === true,
  isCancel: (e: unknown): e is CanceledError =>
    typeof e === 'object' && e !== null && (e as { __CANCEL__?: unknown }).__CANCEL__ === true,
  AxiosError,
  CanceledError,
};

export type Axios = typeof axios;
export default axios;
