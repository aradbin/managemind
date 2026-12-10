// The bridge's routes (theme-replacement-plan §5): each request the
// template's scripts make to a FleetCart route ("/cart/items/12") is
// answered here from our /api, in the shape FleetCart's server would give,
// so the template's code runs unchanged. A route nobody answers is a 404,
// as on FleetCart, and shows in the console while developing.
import { ShopError } from '../../../lib/client/api';
import type { Handler, Request } from './axios';

export interface Matched {
  /** The route's `:names`, decoded. */
  params: Record<string, string>;
  query: Record<string, unknown>;
  data: unknown;
  signal: AbortSignal | undefined;
}

/** An answer: a body (status 200), or an explicit status and body. */
export type Answer = unknown | { status: number; data: unknown };
type RouteHandler = (req: Matched) => Promise<Answer> | Answer;

const STATUS = Symbol('status');
/** A body with a status other than 200. */
export const reply = (status: number, data: unknown) => ({ [STATUS]: true, status, data });

interface Route {
  method: Request['method'];
  pattern: RegExp;
  names: string[];
  run: RouteHandler;
}

export function createRouter() {
  const routes: Route[] = [];
  const add = (method: Request['method']) => (path: string, run: RouteHandler) => {
    const names: string[] = [];
    const source = path
      .split('/')
      .map((part) => {
        if (!part.startsWith(':')) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        names.push(part.slice(1));
        return '([^/]+)';
      })
      .join('/');
    routes.push({ method, pattern: new RegExp(`^${source}/?$`), names, run });
  };

  const handle: Handler = async (req) => {
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.pattern.exec(req.url);
      if (!m) continue;
      const params = Object.fromEntries(
        r.names.map((n, i) => [n, decodeURIComponent(m[i + 1] ?? '')]),
      );
      try {
        const out = await r.run({ params, query: req.params, data: req.data, signal: req.signal });
        if (out && typeof out === 'object' && STATUS in out) {
          const { status, data } = out as unknown as { status: number; data: unknown };
          return { status, data };
        }
        return { status: 200, data: out };
      } catch (e) {
        if (e instanceof ShopError) return { status: e.status, data: fleetError(e) };
        throw e;
      }
    }
    if (import.meta.env?.DEV) console.warn(`[bridge] no route for ${req.method} ${req.url}`);
    return { status: 404, data: { message: notFoundMessage() } };
  };

  return { get: add('get'), post: add('post'), put: add('put'), delete: add('delete'), handle };
}

export type Router = ReturnType<typeof createRouter>;

let messages: { error: string; notFound: string } = {
  error: 'Something went wrong',
  notFound: 'Not found',
};
/** The page's own words for a failure the template shows as a toast. */
export function setErrorMessages(next: { error: string; notFound: string }): void {
  messages = next;
}
const notFoundMessage = () => messages.notFound;

/**
 * Our API's problem as FleetCart's error body: `{ message, errors }`, with
 * field errors as `{ field: [message] }` (Laravel's validation shape).
 */
export function fleetError(e: ShopError): { message: string; errors?: Record<string, string[]> } {
  const message = typeof e.body.message === 'string' ? e.body.message : messages.error;
  const list = (e.body.errors as { path?: string; message?: string }[] | undefined) ?? [];
  if (!list.length) return { message };
  const errors: Record<string, string[]> = {};
  for (const item of list) {
    const field = (item.path ?? '').split('.').at(-1) || 'message';
    const messages = errors[field] ?? [];
    messages.push(item.message ?? message);
    errors[field] = messages;
  }
  return { message, errors };
}
