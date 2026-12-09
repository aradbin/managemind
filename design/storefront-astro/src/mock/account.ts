// The Account module's JSON endpoints (orders, wishlist, reviews, downloads,
// notifications, addresses) and product reviews, for the signed-in customer
// of src/mock/session.ts.

import { HttpError, on, paginate } from "./api";
import { product, products } from "./catalog";
import { type Order, countries, states } from "./checkout";
import {
    type Address,
    type Notification,
    type User,
    createAddress,
    currentUser,
    defaultAddressId,
    fullName,
    saveUserAddresses,
    saveUserNotifications,
    saveUserWishlist,
    setDefaultAddressId,
    userAddresses,
    userNotifications,
    userWishlist,
} from "./session";
import { ValidationError, validate } from "./validation";
import { load, save } from "./store";
import { formatMoney } from "../lib/money";
import { route } from "../lib/route";
import { trans } from "../lib/trans";

/** The auth middleware, for JSON requests. */
function user(): User {
    const current = currentUser();

    if (!current) {
        throw new HttpError(401, { message: "Unauthenticated." });
    }

    return current;
}

/** A FormRequest's failed validation, as JSON. */
function validateJson(...args: Parameters<typeof validate>): void {
    try {
        validate(...args);
    } catch (error) {
        if (error instanceof ValidationError) {
            throw new HttpError(422, { message: "The given data was invalid", errors: error.errors });
        }

        throw error;
    }
}

const pageOf = (page: unknown) => Math.max(parseInt(String(page), 10) || 1, 1);

/* ----------------------------------------------------------------------------
 | Dates (Carbon)
 * ------------------------------------------------------------------------- */

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Carbon::toFormattedDateString(): "Dec 6, 2026". */
export const formattedDate = (iso: string) => dateFormatter.format(new Date(iso));

/** Carbon::diffForHumans(), with one part: "1 day ago", "3 weeks ago". */
export function diffForHumans(iso: string, now = new Date()): string {
    const then = new Date(iso);
    const seconds = Math.max(Math.floor((now.getTime() - then.getTime()) / 1000), 0);
    const months = (now.getUTCFullYear() - then.getUTCFullYear()) * 12 + now.getUTCMonth() - then.getUTCMonth() - (now.getUTCDate() < then.getUTCDate() ? 1 : 0);
    const days = Math.floor(seconds / 86400);

    const [count, unit] =
        months >= 12 ? [Math.floor(months / 12), "year"]
        : months >= 1 ? [months, "month"]
        : days >= 7 ? [Math.floor(days / 7), "week"]
        : days >= 1 ? [days, "day"]
        : seconds >= 3600 ? [Math.floor(seconds / 3600), "hour"]
        : seconds >= 60 ? [Math.floor(seconds / 60), "minute"]
        : [Math.max(seconds, 1), "second"];

    return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
}

/* ----------------------------------------------------------------------------
 | Orders
 * ------------------------------------------------------------------------- */

export type CustomerOrder = Order & { customer_id?: number | null; tracking_reference?: string | null };

/** The customer's orders, newest first (->latest()). */
export const customerOrders = (userId: number) =>
    load<CustomerOrder[]>("orders", [])
        .filter((order) => order.customer_id === userId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);

export const isUrl = (value: string | null | undefined) => {
    try {
        return Boolean(value) && Boolean(new URL(value!).protocol.match(/^https?:$/));
    } catch {
        return false;
    }
};

export const statusLabel = (status: string) => trans(`order::statuses.${status}`);

/** OrderSummaryResource. */
export const orderSummary = (order: CustomerOrder) => ({
    id: order.id,
    date: formattedDate(order.created_at),
    status: order.status,
    status_label: statusLabel(order.status),
    total: formatMoney(order.total),
    tracking_reference: order.tracking_reference ?? null,
    tracking_is_url: isUrl(order.tracking_reference),
    url: new URL(route("account.orders.show", { id: order.id }), window.location.origin).href,
});

on("GET", "account/orders/summaries", (_, { page }) => {
    const orders = customerOrders(user().id).map(orderSummary);

    return paginate(orders, 20, pageOf(page), "/account/orders/summaries");
});

/* ----------------------------------------------------------------------------
 | Wishlist
 * ------------------------------------------------------------------------- */

on("GET", "account/wishlist/products", (_, { as, page }) => {
    const ids = userWishlist(user().id);

    if (as === "ids") {
        return ids;
    }

    // The wishlist relation's products come without their reviews: no review
    // count, and a null rating_percent (the cards' stars then show full).
    const list = products(ids).map(({ reviews: _reviews, ...entry }: any) => ({ ...entry, rating_percent: null }));

    return paginate(list, 10, pageOf(page), "/account/wishlist/products");
});

on("POST", "account/wishlist/products", (_, __, { productId }) => {
    const { id } = user();
    const ids = userWishlist(id).filter((entry) => entry !== Number(productId));

    saveUserWishlist(id, [Number(productId), ...ids]);

    return "";
});

on("DELETE", "account/wishlist/products/{id}", ([productId]) => {
    const { id } = user();

    saveUserWishlist(id, userWishlist(id).filter((entry) => entry !== Number(productId)));

    return "";
});

/* ----------------------------------------------------------------------------
 | Reviews (new reviews wait for approval, as auto_approve_reviews is off)
 * ------------------------------------------------------------------------- */

type Review = {
    id: number;
    reviewer_id: number | null;
    product_id: number;
    reviewer_name: string;
    rating: number;
    comment: string;
    is_approved: boolean;
    created_at: string;
    updated_at: string;
};

const reviews = () => load<Review[]>("reviews", []);

/** ReviewResource. */
const reviewResource = (review: Review, withProduct = false) => ({
    ...review,
    rating_percent: (review.rating / 5) * 100,
    ...(withProduct ? { product: products([review.product_id])[0] } : {}),
    status: trans(`review::statuses.${review.is_approved ? "approved" : "unapproved"}`),
    created_at_formatted: formattedDate(review.created_at),
});

const newestFirst = (a: Review, b: Review) => b.created_at.localeCompare(a.created_at) || b.id - a.id;

on("GET", "products/{id}/reviews", ([id], { page }) => {
    const list = reviews()
        .filter((review) => review.product_id === Number(id) && review.is_approved)
        .sort(newestFirst)
        .map((review) => reviewResource(review));

    return { ...paginate(list, 5, pageOf(page), `/products/${id}/reviews`) };
});

on("POST", "products/{id}/reviews", ([id], params, body) => {
    const input = { ...params, ...body };

    product(id);

    validateJson(
        input,
        { rating: ["required", "integer", "between:1,5"], reviewer_name: ["required", "max:191"], comment: ["required", "max:65535"] },
        "review::attributes",
    );

    const now = new Date().toISOString();
    const list = reviews();
    const review: Review = {
        id: Math.max(0, ...list.map((entry) => entry.id)) + 1,
        reviewer_id: currentUser()?.id ?? null,
        product_id: Number(id),
        reviewer_name: String(input.reviewer_name),
        rating: Number(input.rating),
        comment: String(input.comment),
        is_approved: false,
        created_at: now,
        updated_at: now,
    };

    save("reviews", [...list, review]);

    return reviewResource(review);
});

on("GET", "account/reviews/products", (_, { page }) => {
    const { id } = user();
    const list = reviews()
        .filter((review) => review.reviewer_id === id)
        .sort(newestFirst)
        .map((review) => reviewResource(review, true));

    return paginate(list, 10, pageOf(page), "/account/reviews/products");
});

export const reviewsCount = (userId: number) => reviews().filter((review) => review.reviewer_id === userId).length;

/* ----------------------------------------------------------------------------
 | Downloads (no product of the demo has downloadable files)
 * ------------------------------------------------------------------------- */

on("GET", "account/downloads/files", (_, { page }) => {
    user();

    return paginate([], 10, pageOf(page), "/account/downloads/files");
});

/* ----------------------------------------------------------------------------
 | Notifications (AccountNotificationController)
 * ------------------------------------------------------------------------- */

/** AccountNotificationController::present(). */
export function presentNotification(notification: Notification, userId: number) {
    const available = customerOrders(userId).some((order) => order.id === notification.order_id);
    const message =
        notification.type === "placed"
            ? trans("account::notifications.order_placed", { id: notification.order_id })
            : trans("account::notifications.order_status_changed", { id: notification.order_id, status: statusLabel(notification.status ?? "") });

    return {
        id: notification.id,
        message,
        order_id: notification.order_id,
        available,
        unavailable_message: available ? null : trans("account::notifications.order_deleted", { id: notification.order_id }),
        url: available ? new URL(route("account.orders.show", { id: notification.order_id }), window.location.origin).href : null,
        read: notification.read,
        created_at: notification.created_at.replace(/\.\d+Z$/, "+00:00").replace(/Z$/, "+00:00"),
        time: diffForHumans(notification.created_at),
    };
}

on("GET", "account/notifications/poll", () => {
    const { id } = user();
    const list = userNotifications(id);

    return {
        unread_count: list.filter((notification) => !notification.read).length,
        data: list.slice(0, 5).map((notification) => presentNotification(notification, id)),
    };
});

on("POST", "account/notifications/{id}/read", ([notificationId]) => {
    const { id } = user();

    saveUserNotifications(id, userNotifications(id).map((entry) => (entry.id === notificationId ? { ...entry, read: true } : entry)));

    return "";
});

on("POST", "account/notifications/read-all", () => {
    const { id } = user();

    saveUserNotifications(id, userNotifications(id).map((entry) => ({ ...entry, read: true })));

    return "";
});

/* ----------------------------------------------------------------------------
 | Addresses (AccountAddressController)
 * ------------------------------------------------------------------------- */

/** AddressViewModel. */
export const addressView = (address: Omit<Address, "id" | "customer_id"> & { id?: number }) => ({
    id: address.id,
    first_name: address.first_name,
    last_name: address.last_name,
    full_name: fullName(address),
    address_1: address.address_1,
    address_2: address.address_2 ?? null,
    city: address.city,
    state: address.state,
    state_name: states[address.country]?.[address.state] ?? address.state,
    zip: address.zip,
    country: address.country,
    country_name: countries[address.country] ?? null,
});

const ADDRESS_FIELDS = ["first_name", "last_name", "address_1", "address_2", "city", "state", "zip", "country"] as const;

function addressInput(body: Record<string, any>) {
    validateJson(
        body,
        {
            first_name: ["required", "max:191"],
            last_name: ["required", "max:191"],
            address_1: ["required", "max:191"],
            city: ["required"],
            zip: ["required"],
            country: ["required"],
            state: ["required"],
        },
        "account::attributes.addresses",
    );

    return Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, body[field] ?? null])) as Omit<Address, "id" | "customer_id">;
}

on("POST", "account/addresses", (_, __, body) => {
    const address = createAddress(user().id, addressInput(body));

    return { address: addressView(address), message: trans("account::messages.address_created") };
});

on("PUT", "account/addresses/{id}", ([addressId], _, body) => {
    const { id } = user();
    const list = userAddresses(id);
    const existing = list.find((address) => address.id === Number(addressId));

    if (!existing) {
        throw new HttpError(404, { message: "No query results for model [Modules\\Account\\Models\\Address]." });
    }

    const updated = { ...existing, ...addressInput(body) };

    saveUserAddresses(id, list.map((address) => (address.id === updated.id ? updated : address)));

    return { address: addressView(updated), message: trans("account::messages.address_updated") };
});

on("DELETE", "account/addresses/{id}", ([addressId]) => {
    const { id } = user();
    const list = userAddresses(id);

    if (!list.some((address) => address.id === Number(addressId))) {
        throw new HttpError(404, { message: "No query results for model [Modules\\Account\\Models\\Address]." });
    }

    saveUserAddresses(id, list.filter((address) => address.id !== Number(addressId)));

    // The default address row is deleted with its address (foreign key cascade).
    if (defaultAddressId(id) === Number(addressId)) {
        setDefaultAddressId(id, null);
    }

    return { message: trans("account::messages.address_deleted") };
});

on("PUT", "account/default-address", (_, __, { address_id }) => {
    const { id } = user();

    if (userAddresses(id).some((address) => address.id === Number(address_id))) {
        setDefaultAddressId(id, Number(address_id));
    }

    return { message: trans("account::messages.default_address_updated") };
});
