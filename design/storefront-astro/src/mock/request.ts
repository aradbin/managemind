// The parts of a page that Laravel renders from the request's query string.
// A static page is the same for every URL, so they are applied here, in the
// browser, before Alpine starts: this file plays the server's role for them.

import { load, save } from "./store";
import { cartCount, cartIsEmpty, compareIds, compareRelatedProducts, crossSellProducts } from "./api";
import { takeCompletedOrder } from "./checkout";
import { renderOrderComplete } from "./order-complete";
import { addressView } from "./account";
import { renderDashboard, renderNotifications, renderOrderView, renderProfile } from "./account-pages";
import { applyOldInput, renderFieldErrors, renderFlashToast } from "./flash";
import { currentUser, defaultAddressId, fullName, setIntendedUrl, userAddresses, userWishlist } from "./session";
import { renderBlogIndex, fillBlogSearch } from "./blog";
import { route } from "../lib/route";

const params = new URLSearchParams(window.location.search);

/** LayoutComposer / ProductIndexPageComposer's param(): a trimmed scalar, or "". */
export function param(key: string): string {
    return (params.get(key) ?? "").trim();
}

/** Laravel's request('attribute', []): attribute[slug][]=value pairs. */
function attributeParams(): Record<string, string[]> {
    const attributes: Record<string, string[]> = {};

    for (const [key, value] of params) {
        const match = key.match(/^attribute\[([^\]]+)\](?:\[\d*\])?$/);

        if (match) {
            (attributes[match[1]] ??= []).push(value);
        }
    }

    return attributes;
}

const register = Alpine.data.bind(Alpine);
const overrides = new Map<string, { props?: (props: any) => any; component?: (component: any, props: any) => any }>();

// Lets this file change the props an Alpine component is created with (as the
// server would have rendered them), or the component itself, before the
// storefront's scripts register it.
Alpine.data = ((name: string, callback: (...args: any[]) => any) => {
    const override = overrides.get(name);

    if (!override) {
        return register(name, callback);
    }

    return register(name, (props: any, ...rest: any[]) => {
        const changedProps = override.props ? override.props(props) : props;
        const component = callback(changedProps, ...rest);

        return override.component ? override.component(component, changedProps) : component;
    });
}) as typeof Alpine.data;

// Header search: the query and category of the current URL (LayoutComposer).
overrides.set("HeaderSearch", {
    props: (props) => ({
        ...props,
        initialQuery: param("query"),
        initialCategory: props.initialCategory || param("category"),
    }),
});

// Product page (ProductController::show): ?variant= picks the variant, inactive
// ones included, and the product joins this visitor's recently viewed list.
overrides.set("ProductShow", {
    props: (props) => {
        const uid = param("variant");
        const variant = uid && uid !== props.variant?.uid ? props.product.variants.find((entry: any) => entry.uid === uid) : null;

        save("recently_viewed", [props.product.id, ...load<number[]>("recently_viewed", []).filter((id) => id !== props.product.id)]);

        return variant ? { ...props, variant, variantFromUrl: true } : props;
    },
    component: (component, props) => {
        if (!props.variantFromUrl) {
            return component;
        }

        // The page was built with the default variant's gallery: show this one's.
        const init = component.init;

        component.init = function (this: any) {
            init.call(this);
            this.updateGallerySlider();
        };

        return component;
    },
});

// Product listing (ProductIndexPageComposer::searchParams). Category, brand and
// tag pages fix their own slug at build time; the rest comes from the URL.
const listing = document.querySelector('[x-data="ProductIndex"]');

if (listing) {
    const data = FleetCart.data as Record<string, any>;
    const sort = param("sort") || "latest";
    const perPage = parseInt(param("perPage"), 10) || 20;
    const viewMode = param("viewMode") || "grid";
    const category = data.initialCategorySlug || param("category");

    Object.assign(data, {
        initialQuery: param("query"),
        initialBrandSlug: data.initialBrandSlug || param("brand"),
        initialCategorySlug: category,
        initialTagSlug: data.initialTagSlug || param("tag"),
        initialAttribute: attributeParams(),
        initialSort: sort,
        initialPage: Math.max(1, parseInt(param("page"), 10) || 0),
        initialPerPage: perPage,
        initialViewMode: viewMode,
    });

    if (param("query")) {
        document.title = `${trans("storefront::products.search_results_for")}: "${param("query")}" - ${FleetCart.storeName}`;
    }

    // The sort and per-page dropdowns (Alpine sets their labels from `selected`),
    // and the view-mode buttons.
    const [sortSelect, perPageSelect] = listing.querySelectorAll<HTMLElement>(".z-1.min-w-0[x-data]");

    for (const [element, value] of [[sortSelect, sort], [perPageSelect, String(perPage)]] as const) {
        element.setAttribute("x-data", element.getAttribute("x-data")!.replace(/selected: '[^']*'/, `selected: '${value.replaceAll("'", "&#039;")}'`));
    }

    listing.querySelectorAll('button[aria-pressed]').forEach((button, index) => {
        button.setAttribute("aria-pressed", String(viewMode === (index === 0 ? "grid" : "list")));
    });

    // Open the category tree down to the current category.
    const current = category && listing.querySelector(`a[href="/categories/${CSS.escape(category)}/products"]`);

    if (current) {
        current.setAttribute("aria-current", "page");

        for (let item = current.closest("li")?.parentElement?.closest("li"); item; item = item.parentElement?.closest("li")) {
            item.setAttribute("x-data", "{ open: true }");
            item.querySelector(":scope > div button")?.setAttribute("aria-expanded", "true");
            item.querySelector(":scope > ul")?.removeAttribute("x-cloak");
        }
    }
}

/* ----------------------------------------------------------------------------
 | The signed-in customer (src/mock/session.ts)
 * ------------------------------------------------------------------------- */

const user = currentUser();
const path = window.location.pathname.slice(import.meta.env.BASE_URL.replace(/\/$/, "").length) || "/";

// The auth middleware of the account pages: a guest signs in first, then
// comes back here (redirect()->guest()).
if (!user && /^\/account(\/|$)/.test(path)) {
    setIntendedUrl(window.location.href);
    document.documentElement.style.display = "none";
    Alpine.start = () => {};
    window.location.replace(route("login"));
}

// LayoutComposer: the layout's FleetCart globals and its @auth / @guest parts.
FleetCart.loggedIn = Boolean(user);
FleetCart.userId = user?.id ?? null;
FleetCart.wishlistCount = user ? userWishlist(user.id).length : 0;

document.querySelectorAll<HTMLElement>("[data-auth]").forEach((element) => {
    if (element.dataset.auth === (user ? "user" : "guest")) {
        element.removeAttribute("data-auth");
    } else {
        element.remove();
    }
});

document.querySelectorAll<HTMLElement>('[x-text="$store.wishlist.count"][x-show]').forEach((badge) => {
    badge.textContent = String(FleetCart.wishlistCount);

    if (FleetCart.wishlistCount) {
        badge.removeAttribute("style");
    } else {
        badge.setAttribute("style", "display: none");
    }
});

// The flashed success or error message (the storefront layout's toast).
renderFlashToast();

if (user) {
    // checkout/create.blade.php: the customer's contact details and address book.
    overrides.set("Checkout", {
        props: (props) => {
            const addresses = Object.fromEntries(userAddresses(user.id).map((address) => [address.id, { ...address, ...addressView(address) }]));
            const defaultId = defaultAddressId(user.id);

            return {
                ...props,
                customerEmail: user.email,
                customerPhone: user.phone ?? "",
                addresses: Object.keys(addresses).length ? addresses : [],
                defaultAddress: defaultId ? { customer_id: user.id, address_id: defaultId } : [],
            };
        },
    });

    document.querySelectorAll("[data-user-initial]").forEach((element) => (element.textContent = Array.from(user.first_name)[0] ?? ""));
    document.querySelectorAll("[data-user-name]").forEach((element) => (element.textContent = fullName(user)));
    document.querySelectorAll("[data-user-email]").forEach((element) => (element.textContent = user.email));

    // account/addresses/index.blade.php
    overrides.set("Addresses", {
        props: (props) => ({
            ...props,
            initialAddresses: Object.fromEntries(userAddresses(user.id).map((address) => [address.id, addressView(address)])),
            initialDefaultAddress: { address_id: defaultAddressId(user.id) },
        }),
    });

    const dashboard = document.querySelector<HTMLElement>("[data-dashboard]");

    if (dashboard) {
        renderDashboard(dashboard, user);
    }

    const orderView = document.querySelector<HTMLElement>("[data-order-view]");

    // AccountOrderController::show(): another customer's order is a 404.
    if (orderView && !renderOrderView(orderView, user, parseInt(param("id"), 10))) {
        window.location.replace(route("account.orders.index"));
    }

    const notifications = document.querySelector<HTMLElement>("[data-notifications]");

    if (notifications) {
        renderNotifications(notifications, user, parseInt(param("page"), 10) || 1);
    }

    const profile = document.querySelector<HTMLElement>("form[data-profile]");

    if (profile) {
        renderProfile(profile, user);
        applyOldInput();
        renderFieldErrors();
    }
}

// Blog listings and the blog sidebar's search box.
const blogIndex = document.querySelector<HTMLElement>("[data-blog-index]");

if (blogIndex) {
    renderBlogIndex(blogIndex, params);
}

fillBlogSearch(params);

// The cart count in the header, the bottom navigation and the product page's
// action bar (LayoutComposer's $cartQuantity: the number of cart lines).
const cartQuantity = cartCount();

FleetCart.cartQuantity = cartQuantity;

document.querySelectorAll<HTMLElement>('[x-text="$store.cart.quantity"][x-show]').forEach((badge) => {
    badge.textContent = String(cartQuantity);

    if (cartQuantity) {
        badge.removeAttribute("style");
    } else {
        badge.setAttribute("style", "display: none");
    }
});

// The compare count in the header (LayoutComposer's $compareCount).
FleetCart.compareCount = compareIds().length;

document.querySelectorAll<HTMLElement>('[x-text="$store.compare.count"][x-show]').forEach((badge) => {
    badge.textContent = String(FleetCart.compareCount);

    if (FleetCart.compareCount) {
        badge.removeAttribute("style");
    } else {
        badge.setAttribute("style", "display: none");
    }
});

// Compare page (CompareController::index): the table (with its skeleton) or
// the empty message, and the related products only when there are some.
const comparePage = document.querySelector<HTMLElement>("[data-compare]");

if (comparePage) {
    const variant = comparePage.querySelector<HTMLTemplateElement>(compareIds().length ? "template[data-compare-filled]" : "template[data-compare-empty]")!;

    comparePage.replaceChildren(variant.content.cloneNode(true));

    if (compareRelatedProducts().length === 0) {
        document.querySelector("[data-compare-related]")?.remove();
    }
}

// Cart page (CartController::index): an empty cart is rendered without the
// skeleton, and the cross-sell section only when there are cross-sell products.
const cartPage = document.querySelector('[x-data="Cart"]');

if (cartPage) {
    const container = cartPage.querySelector(":scope > section > .container")!;
    const emptyCart = container.querySelector<HTMLTemplateElement>("template[data-empty-cart]")!;

    if (cartIsEmpty()) {
        container.replaceChildren(emptyCart.content.cloneNode(true));
    } else {
        emptyCart.remove();
    }

    if (cartIsEmpty() || crossSellProducts().length === 0) {
        cartPage.querySelector(':scope > section[x-ref="landscapeProductsWrap"]')?.remove();
    }
}

// Checkout page (RedirectIfCartIsEmpty): an empty cart goes to the cart page.
if (document.querySelector('[x-data*="Checkout("]') && cartIsEmpty()) {
    window.location.replace(route("cart.index"));
}

// Order complete page (CheckoutCompleteController::show): the order placed
// last, shown once; without one, the visitor goes to the home page.
const orderComplete = document.querySelector<HTMLElement>("main[data-order-complete]");

if (orderComplete) {
    const order = takeCompletedOrder();

    if (order) {
        renderOrderComplete(orderComplete, order, orderComplete.querySelector<HTMLTemplateElement>("template[data-image-icon]")!.innerHTML.trim(), Boolean(user));
    } else {
        window.location.replace(route("home"));
    }
}
