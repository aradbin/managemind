// Data that belongs to one page request, readable anywhere while it renders
// (theme-replacement-plan §5): the template's components import their data
// from modules (`import { site } from "../lib/data"`), so those modules read
// it from here instead of from files. The middleware opens the scope around
// each request; pages/[...path].astro fills it once the API has answered.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { PageContext } from './page';

export interface RequestScope {
  /** Set by pages/[...path].astro for store pages. */
  ctx?: PageContext;
  /** The page's data from the API (HomeData, ProductPageData, ...), when it has some. */
  page?: unknown;
  /** Values a theme derives from the above, computed once per request. */
  memo: Map<string, unknown>;
}

const storage = new AsyncLocalStorage<RequestScope>();

/** Runs `fn` (the rest of the request) with a fresh scope. */
export const withRequestScope = <T>(fn: () => T): T => storage.run({ memo: new Map() }, fn);

/** The current request's scope; throws outside a request, where there is no store to show. */
export function requestScope(): RequestScope {
  const scope = storage.getStore();
  if (!scope) throw new Error('No request scope: render store pages inside the middleware.');
  return scope;
}

/** A value derived from the scope, computed on first use in each request. */
export function memo<T>(key: string, make: (scope: RequestScope) => T): T {
  const scope = requestScope();
  if (!scope.memo.has(key)) scope.memo.set(key, make(scope));
  return scope.memo.get(key) as T;
}

/** The page context; throws on pages without one (store messages render without the theme). */
export function pageCtx(): PageContext {
  const { ctx } = requestScope();
  if (!ctx) throw new Error('No page context: the theme renders only store pages.');
  return ctx;
}

/**
 * An object whose properties are read from a per-request value, so a module
 * can export it as if it were a constant: `export const site = scoped(...)`.
 */
export function scoped<T extends object>(get: () => T): T {
  return new Proxy({} as T, {
    get: (_, key) => Reflect.get(get(), key),
    has: (_, key) => Reflect.has(get(), key),
    ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_, key) => {
      const d = Reflect.getOwnPropertyDescriptor(get(), key);
      return d ? { ...d, configurable: true } : undefined;
    },
  });
}
