import { format } from "../../bridge";

export function trans(langKey: string, replace: Record<string, string | number> = {}) {
    let line = window.FleetCart.langs[langKey];

    for (const key in replace) {
        const value = replace[key];
        line = line.replace(`:${key}`, typeof value === "number" ? digits(value) : String(value));
    }

    return line;
}

export function localizedUrl(path: string) {
    return `${FleetCart.baseUrl.replace(/\/$/, "")}/${ourPath(path).replace(/^\//, "")}`;
}

/** FleetCart's paths the template's scripts build, as our store's. */
function ourPath(path: string) {
    const [pathname, search = ""] = path.split("?");
    const query = new URLSearchParams(search);
    if (pathname === "/products" || pathname === "products") {
        const q = query.get("query");
        query.delete("query");
        if (q !== null) query.set("q", q);
        return `/search${query.size ? `?${query}` : ""}`;
    }
    // A category's products ("/categories/x/products"); with a query, a search in that category.
    const category = /^\/?categories\/([^/]+)\/products$/.exec(pathname);
    if (category) {
        const q = query.get("query");
        if (q === null) return `/categories/${category[1]}`;
        return `/search?${new URLSearchParams({ q, category: decodeURIComponent(category[1] ?? "") })}`;
    }
    const mapped = { "/login": "/account", "/checkout/complete": "/orders/thanks" }[pathname];
    return mapped ? mapped + (search ? `?${search}` : "") : path;
}

/** A number (or numeric text) in the store's digits. */
export function digits(value: number | string) {
    return format.digits(String(value));
}

/** Taka in the store's digits ("৳1,499" or "১,৪৯৯৳"): amounts are taka, as FleetCart's. */
export function formatCurrency(amount: number) {
    return format.money(Math.round(amount * 100));
}

export function compose(...parts: object[]) {
    return parts.reduce<object>(
        (target, part) => Object.defineProperties(target, Object.getOwnPropertyDescriptors(part)),
        {}
    );
}

export function setTabReminder() {
    const originalTitle = document.title;
    let timeoutId: ReturnType<typeof setTimeout>;

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
            timeoutId = setTimeout(() => {
                document.title = trans("storefront::checkout.remember_about_your_order");
            }, 1000);
        } else {
            clearTimeout(timeoutId);
            document.title = originalTitle;
        }
    });
}

export function generateUid() {
    const timestamp = Math.floor(Math.random() * Date.now()).toString(36);
    const randomPart = Math.random().toString(36).substring(2, 8);

    return (timestamp + randomPart).substring(0, 12);
}
