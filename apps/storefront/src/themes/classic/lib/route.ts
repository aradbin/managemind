// Laravel's route() for the template's named routes, as our store's URLs in
// the page's language (theme-replacement-plan §2.1). Routes of pages we don't
// have (blog, notifications, password reset) lead home.
import { storePath, type StoreRoute } from "@managemind/shared/storefront/urls";
import { pageCtx } from "../../../lib/request-scope";

type Params = Record<string, string | number>;

/** Each named route as our route, or a path for the pages of D5. */
const routes: Record<string, (p: Params) => StoreRoute | string> = {
    home: () => ({ kind: "home" }),
    "contact.create": () => "/contact",
    "contact.store": () => "/contact",
    "brands.index": () => "/brands",
    "pages.show": (p) => ({ kind: "page", slug: String(p.slug) }),
    login: () => ({ kind: "account" }),
    "login.post": () => ({ kind: "account" }),
    logout: () => ({ kind: "account" }),
    register: () => ({ kind: "account" }),
    "account.dashboard.index": () => ({ kind: "account" }),
    "account.orders.index": () => "/account/orders",
    "account.orders.show": (p) => `/account/orders/${encodeURIComponent(String(p.id ?? p.order ?? ""))}`,
    "account.addresses.index": () => "/account/addresses",
    "account.profile.edit": () => "/account/profile",
    "account.profile.update": () => "/account/profile",
    "account.wishlist.index": () => "/account/wishlist",
    "compare.index": () => "/compare",
    "cart.index": () => ({ kind: "cart" }),
    "checkout.create": () => ({ kind: "checkout" }),
    "checkout.complete.show": () => ({ kind: "thanks" }),
    "categories.index": () => "/categories",
    "categories.products.index": (p) => ({ kind: "category", slug: String(p.category) }),
    "brands.products.index": (p) => `/brands/${encodeURIComponent(String(p.brand))}`,
    "tags.products.index": () => ({ kind: "search" }),
    "products.index": () => ({ kind: "search" }),
    "products.show": (p) => ({ kind: "product", slug: String(p.product) }),
};

/** Route parameters that are part of the path, not the query. */
const PATH_PARAMS = new Set(["slug", "category", "brand", "product", "id", "order"]);

/** FleetCart's query parameter names, as ours. */
const QUERY_NAMES: Record<string, string> = { query: "q", tag: "q" };

export function route(name: string, params: Params = {}): string {
    const ctx = pageCtx();
    const make = routes[name];
    const target = make ? make(params) : ({ kind: "home" } as StoreRoute);
    let path: string;
    if (typeof target === "string") {
        path = ctx.locale === ctx.defaultLocale ? target : `/${ctx.locale}${target}`;
    } else {
        path = storePath(target, ctx.locale, ctx.defaultLocale);
    }

    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (!PATH_PARAMS.has(key)) query.set(QUERY_NAMES[key] ?? key, String(value));
    }
    const search = query.toString();
    return path + (search ? `?${search}` : "");
}

/** URLs in the data are complete already; empty ones lead nowhere. */
export function url(path: string | null | undefined): string {
    return path || "#";
}

export function isRoute(current: string, ...names: string[]): boolean {
    return names.some((name) => (name.endsWith(".*") ? current.startsWith(name.slice(0, -1)) : current === name));
}

/** An absolute URL for a store path, on the store's canonical origin. */
export function absoluteUrl(path: string): string {
    return new URL(path, pageCtx().link.origin).href;
}
