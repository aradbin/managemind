// Port of Laravel's route() for the storefront's named routes. The static
// site has no locale prefix, so every path is relative to the site root.

const base = import.meta.env.BASE_URL.replace(/\/$/, "");

const routes: Record<string, string> = {
    home: "/",
    "contact.create": "/contact",
    "contact.store": "/contact",
    "brands.index": "/brands",
    "pages.show": "/{slug}",
    "blog.categories.posts.index": "/blog/categories/{category}/posts",
    "blog.tags.posts.index": "/blog/tags/{tag}/posts",
    "privacy_policy": "/privacy-policy",
    login: "/login",
    "login.post": "/login",
    "login.redirect": "/login/{provider}",
    logout: "/logout",
    register: "/register",
    "register.post": "/register",
    reset: "/password/reset",
    "reset.post": "/password/reset",
    // A static site has no page per {email}/{code}: they are query parameters.
    "reset.complete": "/password/reset/complete",
    "reset.complete.post": "/password/reset/complete",
    "account.dashboard.index": "/account",
    "account.orders.index": "/account/orders",
    "account.downloads.index": "/account/downloads",
    "account.reviews.index": "/account/reviews",
    "account.addresses.index": "/account/addresses",
    "account.profile.edit": "/account/profile",
    "account.profile.update": "/account/profile",
    "account.wishlist.index": "/account/wishlist",
    "account.notifications.index": "/account/notifications",
    "account.notifications.read_all": "/account/notifications/read-all",
    "compare.index": "/compare",
    "cart.index": "/cart",
    "checkout.create": "/checkout",
    "checkout.complete.show": "/checkout/complete",
    // A static site has no page per order: the order is a query parameter.
    "account.orders.show": "/account/orders/view",
    "categories.index": "/categories",
    "categories.products.index": "/categories/{category}/products",
    "brands.products.index": "/brands/{brand}/products",
    "tags.products.index": "/tags/{tag}/products",
    "blog.posts.index": "/blog/posts",
    "blog.posts.show": "/blog/posts/{post}",
    "products.index": "/products",
    "products.show": "/products/{product}",
    "current_currency.update": "/current-currency",
};

export function route(name: string, params: Record<string, string | number> = {}): string {
    let path = routes[name];

    if (path === undefined) {
        throw new Error(`Route [${name}] not defined.`);
    }

    const query = new URLSearchParams();

    for (const [key, value] of Object.entries(params)) {
        if (path.includes(`{${key}}`)) {
            path = path.replace(`{${key}}`, encodeURIComponent(String(value)));
        } else {
            query.set(key, String(value));
        }
    }

    const search = query.toString();

    return (base + path || "/") + (search ? `?${search}` : "");
}

/** Prefixes a root-relative URL from the dummy data with the site base. */
export function url(path: string | null | undefined): string {
    if (!path) {
        return "#";
    }

    return path.startsWith("/") ? base + path : path;
}

export function isRoute(current: string, ...names: string[]): boolean {
    return names.some((name) => (name.endsWith(".*") ? current.startsWith(name.slice(0, -1)) : current === name));
}

/** An absolute URL for a site path, as Laravel's url() helpers return them. */
export function absoluteUrl(path: string): string {
    return new URL(path, import.meta.env.SITE ?? "http://localhost:4321").href;
}
