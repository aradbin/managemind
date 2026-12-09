// The storefront's JSON endpoints, answered from the dummy data.

import homeProducts from "../data/home-products.json";
import shippingMethods from "../data/shipping-methods.json";
import coupons from "../data/coupons.json";
import crossSells from "../data/cross-sells.json";
import compareJson from "../data/compare.json";
import site from "../data/site.json";
import { allProducts, flattenCategories, indexEntry, listing, product, products } from "./catalog";
import md5 from "blueimp-md5";
import purchaseData from "../data/product-options.json";
import { money } from "./money";
import { flag, load, save } from "./store";
import { trans } from "../lib/trans";

export class HttpError extends Error {
    constructor(public status: number, public data: Record<string, unknown>) {
        super(String(data.message ?? status));
    }
}

type Params = Record<string, any>;
type Body = Record<string, any>;
type Handler = (match: string[], params: Params, body: Body) => unknown;

const routes: [string, RegExp, Handler][] = [];

export function on(method: string, pattern: string, handler: Handler) {
    routes.push([method, new RegExp(`^${pattern.replace(/\{\w+\}/g, "([^/]+)")}$`), handler]);
}

export function dispatch(method: string, path: string, params: Params, body: Body): unknown {
    for (const [routeMethod, regex, handler] of routes) {
        const match = routeMethod === method ? path.match(regex) : null;

        if (match) {
            return handler(match.slice(1), params, body);
        }
    }

    throw new HttpError(404, { message: `No mock for ${method} /${path}` });
}

/* ----------------------------------------------------------------------------
 | Home page sections
 * ------------------------------------------------------------------------- */

on("GET", "storefront/featured-categories/{n}/products", ([n]) => products(homeProducts.featuredCategories[Number(n) - 1] ?? []));

on("GET", "storefront/tab-products/sections/{s}/tabs/{t}", ([s, t]) => {
    const tabs = homeProducts.tabProducts[s as "1" | "2"] ?? [];

    // "Recently Viewed" is per visitor: the products this browser has opened.
    if (s === "2" && t === "2") {
        return products(load<number[]>("recently_viewed", []));
    }

    return products(tabs[Number(t) - 1] ?? []);
});

on("GET", "storefront/product-grid/tabs/{t}", ([t]) => products(homeProducts.productGrid[Number(t) - 1] ?? []));

on("GET", "storefront/vertical-products/{c}", ([c]) => products(homeProducts.verticalProducts[Number(c) - 1] ?? []));

on("GET", "storefront/flash-sale-products", () => {
    // The demo campaign ended long ago; keep it running a few days ahead so the countdown ticks.
    const day = 86_400_000;
    const today = Math.floor(Date.now() / day) * day;

    return homeProducts.flashSale.map(({ id, pivot }, index) => ({
        ...product(id),
        pivot: { ...pivot, end_date: new Date(today + (3 + index) * day - 1000).toISOString() },
    }));
});

on("DELETE", "storefront/cookie-bar", () => {
    flag("hide_cookie_bar");

    return {};
});

on("DELETE", "storefront/newsletter-popup", () => {
    flag("hide_newsletter_popup");

    return {};
});

on("POST", "subscribers", (_, __, { email }) => {
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
        const message = email ? "The email field must be a valid email address." : "The email field is required.";

        throw new HttpError(422, { message, errors: { email: [message] } });
    }

    const subscribers = load<string[]>("subscribers", []);

    if (subscribers.includes(email)) {
        throw new HttpError(422, { message: "You are already subscribed.", errors: { email: ["You are already subscribed."] } });
    }

    save("subscribers", [...subscribers, email]);

    return { message: "You have subscribed to our newsletter." };
});

/* ----------------------------------------------------------------------------
 | Header search suggestions
 * ------------------------------------------------------------------------- */

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Port of MySqlSearchEngine, which runs MATCH (name) AGAINST ('+<query>*' IN BOOLEAN MODE)
 * on InnoDB: the first word is required, the last one matches as a prefix, words
 * shorter than 3 characters and stopwords are not indexed, and rows come back by
 * relevance (term frequency x IDF squared), as MySQL does when no order is given.
 */
const STOPWORDS = new Set("a about an are as at be by com de en for from how i in is it la of on or that the this to was what when where who will with und www".split(" "));

const tokenize = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}_']+/u).filter((token) => token.length >= 3 && !STOPWORDS.has(token));

function fullTextSearch<T extends { name: string }>(items: T[], query: string): T[] {
    const terms = query
        .replace(/[-+~*()><@"]/g, " ")
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .map((word, index, all) => ({ word, required: index === 0, prefix: index === all.length - 1 }));

    const docs = items.map((item) => ({ item, tokens: tokenize(item.name) }));
    // A prefix term ranks by its most frequent expansion: "headphone" and
    // "headphones" in one name count once, like InnoDB does.
    const frequency = (tokens: string[], term: (typeof terms)[number]) => {
        const counts = new Map<string, number>();

        tokens.filter((token) => (term.prefix ? token.startsWith(term.word) : token === term.word)).forEach((token) => counts.set(token, (counts.get(token) ?? 0) + 1));

        return Math.max(0, ...counts.values());
    };
    const idf = terms.map((term) => {
        const matching = docs.filter((doc) => frequency(doc.tokens, term) > 0).length;

        return matching ? Math.log10(docs.length / matching) : 0;
    });

    return docs
        .map((doc) => ({ doc, counts: terms.map((term) => frequency(doc.tokens, term)) }))
        .filter(({ counts }) => terms.length > 0 && terms.every((term, index) => !term.required || counts[index] > 0))
        .map(({ doc, counts }) => ({ item: doc.item, rank: counts.reduce((sum, count, index) => sum + count * idf[index] ** 2, 0) }))
        .sort((a, b) => b.rank - a.rank)
        .map(({ item }) => item);
}

on("GET", "suggestions", (_, { query = "", category = "" }) => {
    // Port of SuggestionController + SuggestionsResponse: up to 10 products,
    // the categories of those products, and how many more results there are.
    const term = query.trim();

    if (term === "") {
        return { categories: [], products: [], remaining: 0 };
    }

    const words = term.split(/\s+/).map(escapeRegExp);
    const highlight = new RegExp(`(${words.join("|")})`, "gi");
    const matches = fullTextSearch(allProducts(), term).filter((item) => !category || indexEntry(item.id).categories.includes(category));
    const shown = matches.slice(0, 10);
    // Each product's first five categories, as SuggestionController eager-loads them.
    const categories = shown.flatMap((item) => indexEntry(item.id).categories.slice(0, 5)).map((slug) => ({ slug, name: categoryName(slug) }));

    return {
        categories: [...new Map(categories.map((entry) => [entry.slug, { slug: entry.slug, name: entry.name, url: `/categories/${entry.slug}/products` }])).values()],
        products: shown.map((item) => {
            const variant = item.variant;

            return {
                slug: item.slug,
                name: item.name.replace(highlight, "<em>$1</em>"),
                formatted_price: variant?.formatted_price ?? item.formatted_price,
                base_image: (variant?.base_image as { path?: string } | undefined)?.path ? variant!.base_image : item.base_image,
                is_out_of_stock: variant?.is_out_of_stock ?? item.is_out_of_stock,
                url: `/products/${item.slug}${variant ? `?variant=${variant.uid}` : ""}`,
            };
        }),
        remaining: matches.length - shown.length,
    };
});

/* ----------------------------------------------------------------------------
 | Product listing (ProductSearch::searchProducts)
 * ------------------------------------------------------------------------- */

const categoryNames = new Map(flattenCategories().map((node) => [node.slug, node.name]));
const rootCategories = new Set(listing.tree.map((node) => node.slug));

function categoryName(slug: string): string {
    return categoryNames.get(slug) ?? slug;
}

const filled = (value: unknown) => value !== undefined && value !== null && String(value).trim() !== "";

/** Port of QueryStringFilter's brand, category, tag and attribute filters. */
function matchesFilters(id: number, params: Params): boolean {
    const entry = indexEntry(id);

    if (filled(params.brand) && entry.brand !== params.brand) return false;
    if (filled(params.category) && !entry.categories.includes(params.category)) return false;
    if (filled(params.tag) && !entry.tags.includes(params.tag)) return false;

    // Every filtered attribute must have one of the chosen values.
    const attributes: Record<string, string[] | string> = typeof params.attribute === "object" && params.attribute ? params.attribute : {};

    for (const [slug, values] of Object.entries(attributes)) {
        const wanted = ([] as string[]).concat(values);

        if (!(entry.attributes[slug] ?? []).some((value) => wanted.includes(value))) return false;
    }

    return true;
}

/** fromPrice / toPrice match the product's selling price or any of its variants'. */
function matchesPrice(id: number, params: Params): boolean {
    const prices = indexEntry(id).prices;

    if (filled(params.fromPrice) && !prices.some((price) => price >= Number(params.fromPrice))) return false;
    if (filled(params.toPrice) && !prices.some((price) => price <= Number(params.toPrice))) return false;

    return true;
}

const SORTS = ["relevance", "alphabetic", "toprated", "latest", "pricelowtohigh", "pricehightolow"];

function sortProducts(items: ReturnType<typeof allProducts>, sort: unknown) {
    const type = String(sort ?? "").toLowerCase();

    if (!SORTS.includes(type) || !(type in listing.sorts)) {
        // relevance keeps the search order; toprated has no reviews to rank by.
        return items;
    }

    const rank = new Map(listing.sorts[type as keyof typeof listing.sorts].map((id, index) => [id, index]));

    return [...items].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
}

/** Laravel's LengthAwarePaginator as JSON, links included (UrlWindow with 3 pages on each side). */
export function paginate<T>(items: T[], perPage: number, page: number, endpoint = "/products") {
    const path = `${window.location.origin}${endpoint}`;
    const pageUrl = (number: number) => `${path}?page=${number}`;
    const lastPage = Math.max(Math.ceil(items.length / perPage), 1);
    const data = items.slice((page - 1) * perPage, page * perPage);
    const from = data.length ? (page - 1) * perPage + 1 : null;
    const range = (start: number, end: number) => Array.from({ length: Math.max(end - start + 1, 0) }, (_, index) => start + index);

    let windows: (number | "...")[];

    if (lastPage < 20) {
        windows = range(1, lastPage);
    } else if (page <= 7) {
        windows = [...range(1, 10), "...", lastPage - 1, lastPage];
    } else if (page > lastPage - 7) {
        windows = [1, 2, "...", ...range(lastPage - 9, lastPage)];
    } else {
        windows = [1, 2, "...", ...range(page - 3, page + 3), "...", lastPage - 1, lastPage];
    }

    return {
        current_page: page,
        data,
        first_page_url: pageUrl(1),
        from,
        last_page: lastPage,
        last_page_url: pageUrl(lastPage),
        links: [
            { url: page > 1 ? pageUrl(page - 1) : null, label: "pagination.previous", page: page > 1 ? page - 1 : null, active: false },
            ...windows.map((number) => (number === "..." ? { url: null, label: "...", page: null, active: false } : { url: pageUrl(number), label: String(number), page: number, active: number === page })),
            { url: page < lastPage ? pageUrl(page + 1) : null, label: "pagination.next", page: page < lastPage ? page + 1 : null, active: false },
        ],
        next_page_url: page < lastPage ? pageUrl(page + 1) : null,
        path,
        per_page: perPage,
        prev_page_url: page > 1 ? pageUrl(page - 1) : null,
        to: from === null ? null : from + data.length - 1,
        total: items.length,
    };
}

/** Port of ProductPriceRangeQuery: the price slider's bounds, ignoring the price filter itself. */
function priceRange(ids: number[]) {
    const prices = ids.flatMap((id) => indexEntry(id).prices);

    if (prices.length === 0) {
        return { min: 0, max: 0 };
    }

    return { min: Math.floor(Math.min(...prices)), max: Math.ceil(Math.max(...prices)) };
}

on("GET", "products", (_, params) => {
    const searched = filled(params.query) ? fullTextSearch(allProducts(), String(params.query)) : null;
    const base = (searched ?? allProducts()).filter((item) => matchesFilters(item.id, params));
    const matches = sortProducts(base.filter((item) => matchesPrice(item.id, params)), params.sort);
    const perPage = Math.max(parseInt(params.perPage, 10) || 30, 1);
    const page = Math.max(parseInt(params.page, 10) || 1, 1);

    // Filterable attributes are only offered inside a sub-category.
    const attributes = filled(params.category) && !rootCategories.has(params.category) ? (listing.categoryAttributes[params.category] ?? []) : [];

    return {
        products: paginate(matches, perPage, page),
        attributes,
        price_range: priceRange(base.map((item) => item.id)),
    };
});

// Product reviews: src/mock/account.ts.

/* ----------------------------------------------------------------------------
 | Cart
 * ------------------------------------------------------------------------- */

type CartLine = { id: string; productId: number; variantId: number | null; qty: number; options?: Record<string, unknown>; createdAt?: number };

const cartLines = () => load<CartLine[]>("cart", []);

/** Cart::items(): newest first by the second the line was (re-)added; ties keep their order. */
const sortedCartLines = () => cartLines().sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

const purchase = purchaseData as unknown as Record<string, { variants: any[]; variations: any[]; options: any[] }>;
const purchaseOf = (productId: number) => purchase[String(productId)] ?? { variants: [], variations: [], options: [] };

function findVariant(productId: number, variantId: number | null) {
    return variantId ? purchaseOf(productId).variants.find((variant) => variant.id === variantId) ?? null : null;
}

/** array_filter(): drops empty values ("", null, [], 0). */
function filledOptions(options: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(options).filter(([, value]) => (Array.isArray(value) ? value.length > 0 : Boolean(value))));
}

/** Cart::chosenVariations(): each variation of the variant, with only its chosen value. */
function chosenVariations(productId: number, variant: any) {
    if (!variant) return {};

    const uids = String(variant.uids).split(".");
    const variations = purchaseOf(productId)
        .variations.map((variation) => ({ ...variation, values: variation.values.filter((value: any) => uids.includes(value.uid)) }))
        .filter((variation) => variation.values.length > 0);

    return Object.fromEntries(variations.map((variation) => [variation.position, variation]));
}

/** ChosenProductOptionsQuery: the chosen values of each option; typed-in text becomes the label. */
function chosenOptions(productId: number, options: Record<string, unknown>) {
    const chosen = purchaseOf(productId)
        .options.filter((option) => String(option.id) in options)
        .sort((a, b) => a.position - b.position)
        .map((option) => {
            const value = options[option.id];

            if (["field", "textarea", "date", "date_time", "time"].includes(option.type)) {
                return { ...option, values: option.values.slice(0, 1).map((first: any) => ({ ...first, label: value })) };
            }

            const ids = ([] as unknown[]).concat(value).map(Number);

            return { ...option, values: option.values.filter((entry: any) => ids.includes(entry.id)) };
        })
        .filter((option) => option.values.length > 0);

    return Object.fromEntries(chosen.map((option) => [option.position, option]));
}

/** OptionValuePriceCalculator: a fixed price, or a percentage of the item's price. */
function optionsPrice(options: Record<string, any>, item: any) {
    const basePrice = Number(item.selling_price?.amount ?? 0);

    return Object.values(options).reduce(
        (sum, option) => sum + option.values.reduce((total: number, value: any) => total + (value.price_type === "percent" ? (Number(value.price?.amount ?? 0) / 100) * basePrice : Number(value.price?.amount ?? 0)), 0),
        0,
    );
}

function cartItem(line: CartLine) {
    const base = product(line.productId);
    const variant = findVariant(line.productId, line.variantId);
    const item = variant ?? base;
    const options = chosenOptions(line.productId, line.options ?? {});
    const unitPrice = Number(item.selling_price?.inCurrentCurrency?.amount ?? item.selling_price?.amount ?? 0) + optionsPrice(options, item);

    return {
        id: line.id,
        qty: line.qty,
        product: base,
        variant,
        item,
        variations: chosenVariations(line.productId, variant),
        options,
        unitPrice: money(unitPrice),
        total: money(unitPrice * line.qty),
    };
}

/* The cart's conditions: its shipping method and coupon. Like the real cart,
 | they are cleared whenever an item is added, changed or removed. Taxes are
 | conditions too, but the demo store has no tax rates, so there are none. */

type CartConditions = {
    /** The shipping method and the cost it was added with (0 under a free shipping coupon). */
    shipping?: { name: string; cost: number } | null;
    coupon?: string | null;
};

const cartConditions = () => load<CartConditions>("cart_conditions", {});
const saveCartConditions = (conditions: CartConditions) => save("cart_conditions", conditions);
export const clearCartConditions = () => saveCartConditions({});

/** A row of src/data/coupons.json: the coupon's settings, categories by slug. */
type Coupon = {
    id: number;
    code: string;
    value: number;
    is_percent: boolean;
    free_shipping: boolean;
    minimum_spend: number | null;
    maximum_spend: number | null;
    start_date: string | null;
    end_date: string | null;
    usage_limit_per_coupon: number | null;
    products: number[];
    excluded_products: number[];
    categories: string[];
    excluded_categories: string[];
};

/** Coupon codes are matched case-sensitively (BINARY `code`). */
const findCoupon = (code: unknown) => (coupons as Coupon[]).find((coupon) => coupon.code === code) ?? null;

const couponUsage = () => load<Record<string, number>>("coupon_usage", {});

export function markCouponUsed(coupon: Coupon) {
    save("coupon_usage", { ...couponUsage(), [coupon.code]: (couponUsage()[coupon.code] ?? 0) + 1 });
}

type CartItemData = ReturnType<typeof cartItem>;

const itemCategories = (item: CartItemData) => indexEntry(item.product.id)?.categories ?? [];

/** CartCoupon::couponApplicableProducts(). */
function couponApplicableItems(coupon: Coupon, items: CartItemData[]) {
    return items
        .filter((item) => coupon.products.length === 0 || coupon.products.includes(item.product.id))
        .filter((item) => !coupon.excluded_products.includes(item.product.id))
        .filter((item) => coupon.categories.length === 0 || itemCategories(item).some((slug) => coupon.categories.includes(slug)))
        .filter((item) => !itemCategories(item).some((slug) => coupon.excluded_categories.includes(slug)));
}

/** The coupon's cart condition: a percentage of, or a fixed amount off, the applicable items. */
function couponDiscount(coupon: Coupon, items: CartItemData[]) {
    const total = couponApplicableItems(coupon, items).reduce((sum, item) => sum + item.total.amount, 0);

    return coupon.is_percent ? total * (coupon.value / 100) : coupon.value;
}

const cartItems = () => sortedCartLines().map(cartItem);

const cartSubTotal = (items: CartItemData[]) => items.reduce((sum, item) => sum + item.unitPrice.amount * item.qty, 0);

/** Cart::availableShippingMethods(): none for an empty cart; free shipping above its minimum. */
function availableShippingMethods(items: CartItemData[]): Record<string, any> {
    if (items.length === 0) return {};

    const methods = shippingMethods as Record<string, any>;

    return Object.fromEntries(
        Object.entries(methods).filter(([name]) => name !== "free_shipping" || cartSubTotal(items) >= Number(site.freeShippingMinAmount ?? 0)),
    );
}

export function cartResponse() {
    const list = cartItems();
    const conditions = cartConditions();
    const coupon = conditions.coupon ? findCoupon(conditions.coupon) : null;
    const discount = coupon ? couponDiscount(coupon, list) : 0;
    const shippingCost = conditions.shipping?.cost ?? 0;
    const subTotal = cartSubTotal(list);
    const shipping = availableShippingMethods(list);

    return {
        // An empty PHP collection is a JSON array.
        items: list.length ? Object.fromEntries(list.map((item) => [item.id, item])) : [],
        quantity: list.reduce((sum, item) => sum + item.qty, 0),
        availableShippingMethods: Object.keys(shipping).length ? shipping : [],
        subTotal: money(subTotal),
        shippingMethodName: conditions.shipping?.name ?? null,
        shippingCost: money(shippingCost),
        coupon: coupon ? { code: coupon.code, value: money(discount), free_shipping: coupon.free_shipping } : {},
        taxes: [],
        total: money(subTotal + shippingCost - discount),
    };
}

/** Cart::addShippingMethod(). */
function addShippingMethod(name: string) {
    const conditions = cartConditions();
    const method = (shippingMethods as Record<string, any>)[name];
    const freeShipping = conditions.coupon ? Boolean(findCoupon(conditions.coupon)?.free_shipping) : false;

    saveCartConditions({ ...conditions, shipping: { name, cost: freeShipping ? 0 : Number(method.cost.amount) } });
}

export const cartIsEmpty = () => cartLines().length === 0;

export const cartCount = () => cartLines().length;

/** Cart::crossSellProducts(): each item's cross-sell products, newest item first. */
export function crossSellProducts() {
    return products(cartItems().flatMap((item) => (crossSells as Record<string, number[]>)[item.product.id] ?? []));
}

/** ChecksItemStock: rejected with a 400 and the cart, like the real endpoint. */
function assertStock(item: any, qty: number) {
    if (item.is_out_of_stock) {
        throw new HttpError(400, { message: "Sorry, the product is out of stock", cart: cartResponse() });
    }

    if (item.does_manage_stock && Number(item.qty) < qty) {
        throw new HttpError(400, { message: `Sorry, we only have ${item.qty} in stock`, cart: cartResponse() });
    }
}

/** StoreCartItemRequest's option rules (only checked when any option was sent). */
function validateOptions(productId: number, options: Record<string, unknown>) {
    if (Object.keys(options).length === 0) return;

    const errors: Record<string, string[]> = {};

    for (const option of purchaseOf(productId).options) {
        const value = options[option.id];

        if (option.is_required && (value === undefined || value === "" || (Array.isArray(value) && value.length === 0))) {
            errors[`options.${option.id}`] = ["This field is required"];
        } else if (value !== undefined && ["dropdown", "radio"].includes(option.type) && !option.values.some((entry: any) => String(entry.id) === String(value))) {
            errors[`options.${option.id}`] = ["The selected option is invalid"];
        }
    }

    const messages = Object.values(errors).flat();

    if (messages.length > 0) {
        const more = messages.length - 1;

        throw new HttpError(422, { message: more ? `${messages[0]} (and ${more} more error${more > 1 ? "s" : ""})` : messages[0], errors });
    }
}

on("GET", "cart/items", () => cartResponse());

on("POST", "cart/items", (_, params, body) => {
    const input = { ...params, ...body };
    const productId = Number(input.product_id);
    const variantId = input.variant_id ? Number(input.variant_id) : null;

    if (input.quantity === undefined || input.quantity === null || input.quantity === "") {
        throw new HttpError(422, { message: "The given data was invalid", errors: { quantity: ["The quantity field is required"] } });
    }

    const qty = Math.max(Number(input.quantity), 1);
    const options = filledOptions(input.options && typeof input.options === "object" ? input.options : {});

    validateOptions(productId, options);

    const id = md5(`product_id.${productId}.variant_id.${variantId ?? ""}:options.${JSON.stringify(options)}`);
    const item = findVariant(productId, variantId) ?? product(productId);
    const lines = cartLines();
    const existing = lines.find((line) => line.id === id);

    assertStock(item, (existing?.qty ?? 0) + qty);

    // Re-adding a line replaces its attributes, created_at included.
    const createdAt = Math.floor(Date.now() / 1000);

    if (existing) {
        existing.qty += qty;
        existing.createdAt = createdAt;
    } else {
        lines.push({ id, productId, variantId, qty, options, createdAt });
    }

    save("cart", lines);
    clearCartConditions();

    return cartResponse();
});

on("PUT", "cart/items/{id}", ([id], _, { quantity }) => {
    const lines = cartLines();
    const line = lines.find((entry) => entry.id === decodeURIComponent(id));

    if (!line) {
        throw new HttpError(404, { message: "Cart item not found." });
    }

    const item = cartItem(line).item;

    assertStock(item, Number(quantity));

    line.qty = Math.max(Number(quantity) || 1, 1);
    save("cart", lines);
    clearCartConditions();

    return cartResponse();
});

on("DELETE", "cart/items/{id}", ([id]) => {
    save("cart", cartLines().filter((line) => line.id !== decodeURIComponent(id)));
    clearCartConditions();

    return cartResponse();
});

on("DELETE", "cart/clear", () => {
    save("cart", []);
    clearCartConditions();

    return cartResponse();
});

on("GET", "cart/cross-sell-products", () => crossSellProducts());

const invalid = (errors: Record<string, string[]>) => new HttpError(422, { message: "The given data was invalid", errors });

on("POST", "cart/shipping-method", (_, params, body) => {
    const name = { ...params, ...body }.shipping_method;

    if (name === undefined || name === null || name === "") {
        throw invalid({ shipping_method: ["The shipping method field is required"] });
    }

    if (typeof name !== "string") {
        throw invalid({ shipping_method: ["The shipping method must be a string", "The selected shipping method is invalid"] });
    }

    if (!(name in availableShippingMethods(cartItems()))) {
        throw invalid({ shipping_method: ["The selected shipping method is invalid"] });
    }

    addShippingMethod(name);

    return cartResponse();
});

/** The store has no tax rates, so adding taxes only clears them. */
on("POST", "cart/taxes", () => cartResponse());

/** CartCouponController: the coupon checkers, in order. */
on("POST", "cart/coupon", (_, params, body) => {
    const coupon = findCoupon({ ...params, ...body }.coupon);
    const forbidden = (message: string) => new HttpError(403, { message });

    if (!coupon) {
        throw new HttpError(404, { message: trans("coupon::messages.not_exists") });
    }

    const conditions = cartConditions();

    if (conditions.coupon === coupon.code) {
        throw forbidden(trans("coupon::messages.already_applied"));
    }

    const today = new Date().toISOString().slice(0, 10);

    if ((coupon.start_date && today < coupon.start_date) || (coupon.end_date && today > coupon.end_date)) {
        throw forbidden(trans("coupon::messages.invalid_coupon"));
    }

    const items = cartItems();
    const subTotal = cartSubTotal(items);

    if (coupon.minimum_spend !== null && subTotal < coupon.minimum_spend) {
        throw forbidden(trans("coupon::messages.minimum_spend", { amount: money(coupon.minimum_spend).formatted }));
    }

    if (coupon.maximum_spend !== null && subTotal > coupon.maximum_spend) {
        throw forbidden(trans("coupon::messages.maximum_spend", { amount: money(coupon.maximum_spend).formatted }));
    }

    const inapplicable = () => forbidden(trans("coupon::messages.inapplicable"));

    if (coupon.products.length && !items.some((item) => coupon.products.includes(item.product.id))) throw inapplicable();
    if (items.some((item) => coupon.excluded_products.includes(item.product.id))) throw inapplicable();
    if (coupon.categories.length && !items.some((item) => itemCategories(item).some((slug) => coupon.categories.includes(slug)))) throw inapplicable();
    if (items.some((item) => itemCategories(item).some((slug) => coupon.excluded_categories.includes(slug)))) throw inapplicable();

    if (coupon.usage_limit_per_coupon !== null && (couponUsage()[coupon.code] ?? 0) >= coupon.usage_limit_per_coupon) {
        throw forbidden(trans("coupon::messages.usage_limit_reached"));
    }

    saveCartConditions({ ...conditions, coupon: coupon.code });

    // A free shipping coupon re-adds the shipping method, now at no cost.
    if (coupon.free_shipping && conditions.shipping) {
        addShippingMethod(conditions.shipping.name);
    }

    return cartResponse();
});

on("DELETE", "cart/coupon", () => {
    saveCartConditions({ ...cartConditions(), coupon: null });

    return cartResponse();
});

/* ----------------------------------------------------------------------------
 | Compare list
 * ------------------------------------------------------------------------- */

export const compareIds = () => load<number[]>("compare", []);

const compareData = compareJson as unknown as {
    attributes: Record<string, { id: number; name: string; values: { value: string }[] }[]>;
    related: Record<string, number[]>;
    short_descriptions: Record<string, string>;
};

on("GET", "compare/products", (_, { as }) => {
    if (as === "ids") {
        return compareIds();
    }

    // The cards' data leave out short_description; the compare table shows it.
    const list = compareIds().map((id) => ({
        ...product(id),
        short_description: compareData.short_descriptions[id] ?? null,
        attributes: compareData.attributes[id] ?? [],
    }));

    // Compare::attributes(): every product's attributes, unique by name. The
    // collection keeps its keys, so gaps make it a JSON object.
    const seen = new Set<string>();
    const unique: [number, unknown][] = [];

    list.flatMap((entry) => entry.attributes).forEach((attribute, index) => {
        if (!seen.has(attribute.name)) {
            seen.add(attribute.name);
            unique.push([index, attribute]);
        }
    });

    return {
        products: Object.fromEntries(list.map((entry) => [entry.id, entry])),
        attributes: unique.every(([key], index) => key === index) ? unique.map(([, attribute]) => attribute) : Object.fromEntries(unique),
    };
});

/** Compare::relatedProducts(): each product's related products, flattened (repeats included). */
export const compareRelatedProducts = () => compareIds().flatMap((id) => products(compareData.related[id] ?? []));

on("GET", "compare/related-products", () => compareRelatedProducts());

on("POST", "compare/products", (_, __, { productId }) => {
    const ids = compareIds();

    if (!ids.includes(Number(productId))) {
        save("compare", [...ids, Number(productId)]);
    }

    return {};
});

on("DELETE", "compare/products/{id}", ([id]) => {
    save("compare", compareIds().filter((entry) => entry !== Number(id)));

    return {};
});

// Wishlist: src/mock/account.ts.
