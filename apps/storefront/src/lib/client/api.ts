// Calls to the store's /api/* (the Worker forwards them to /v1/store/*) from
// any theme's scripts: JSON in and out, the page's language on every call,
// the session cookie only on the store's own host, and problems as
// ShopError with the API's code and body. No DOM.

export class ShopError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body: Record<string, unknown>,
  ) {
    super(code);
  }
}

export interface CallInit {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export type Api = <T>(route: string, init?: CallInit) => Promise<T>;

/** `api('/cart')` → GET /api/cart?locale=bn; a body makes it a POST unless a method is given. */
export function createApi(locale: string, fetcher: typeof fetch = (...a) => fetch(...a)): Api {
  return async <T>(route: string, init: CallInit = {}): Promise<T> => {
    const sep = route.includes('?') ? '&' : '?';
    const res = await fetcher(`/api${route}${sep}locale=${locale}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: {
        accept: 'application/json',
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...init.headers,
      },
      credentials: 'same-origin',
      ...(init.signal ? { signal: init.signal } : {}),
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new ShopError(res.status, String(body.code ?? `http_${res.status}`), body);
    return body as T;
  };
}

/** The API's field problems (`validation_failed`), as their last path segment. */
export function fieldProblems(err: unknown): { field: string; path: string; code?: string }[] {
  if (!(err instanceof ShopError)) return [];
  const errors = (err.body.errors as { path?: string; code?: string }[] | undefined) ?? [];
  return errors.map((e) => ({
    path: e.path ?? '',
    field: (e.path ?? '').split('.').at(-1) ?? '',
    ...(e.code ? { code: e.code } : {}),
  }));
}

/** The smallest image file at least `width` wide, as a /media URL. */
export function imageUrl(
  image: { files: { width: number; file: string }[] } | null | undefined,
  width = 160,
): string | null {
  const file = image?.files.find((f) => f.width >= width) ?? image?.files.at(-1);
  return file ? `/media/${file.file}` : null;
}
