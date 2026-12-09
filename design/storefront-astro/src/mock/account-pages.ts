// The account pages Laravel renders on the server (account/dashboard,
// account/orders/show, account/notifications, account/profile), written here
// from the signed-in customer's data before Alpine starts. The markup mirrors
// the Blade views.

import shippingMethods from "../data/shipping-methods.json";
import { type CustomerOrder, customerOrders, formattedDate, isUrl, presentNotification, reviewsCount, statusLabel } from "./account";
import { countries, gateways, states } from "./checkout";
import { type Address, type User, defaultAddressId, fullName, userAddresses, userNotifications, userWishlist } from "./session";
import { formatMoney } from "../lib/money";
import { e, iconHtml } from "../lib/icon-html";
import { cx } from "../lib/cx";
import { paginationHtml } from "../lib/pagination-html";
import { route, url } from "../lib/route";
import { trans, transChoice } from "../lib/trans";

const ACTIVE_STATUSES = ["pending", "pending_payment", "on_hold", "processing"];

/** order_status_badge_type(). */
function badgeType(status: string): string {
    if (["canceled", "refunded"].includes(status)) return "danger";
    if (status === "completed") return "success";
    if (["on_hold", "pending_payment"].includes(status)) return "warning";

    return "info";
}

/** <x-storefront::badge>. */
const badge = (type: string, content: string, className = "") => `<span class="${cx(
    "inline-block rounded-full px-2.5 py-1.5 text-center text-xs",
    {
        "bg-green-50 text-green-500": type === "success",
        "bg-red-50 text-red-500": type === "danger",
        "bg-blue-50 text-blue-600": type === "info",
        "bg-amber-50 text-amber-500": type === "warning",
    },
    className,
)}">
                    ${content}
                </span>`;

/** <x-storefront::panel>. */
const panel = (body: string, { title = "", href = "", link = "", className = "" } = {}) => `<div class="${cx("overflow-hidden rounded-xl border border-neutral-200 bg-white", className)}">
        ${
            title
                ? `<div class="flex items-center justify-between border-b border-neutral-200 px-6.25 py-4">
            <h4 class="text-lg">${e(title)}</h4>

            ${href ? `<a href="${e(href)}" class="text-sm font-medium text-neutral-600 transition-all duration-150 hover:text-primary">${e(link)}</a>` : ""}
        </div>`
                : ""
        }

        ${body}
    </div>`;

/** <x-storefront::account.icon-button>. */
const iconButton = (attributes: string, icon: string, tag = "a") => `<${tag}
    class="relative inline-flex size-7.5 shrink-0 cursor-pointer items-center justify-center rounded-default border border-neutral-200 bg-neutral-100 p-0 text-neutral-700 transition-all duration-150 hover:border-primary/15 hover:bg-primary/10 hover:text-primary"
    ${attributes}
>${icon}</${tag}>`;

/** <x-storefront::account.table>. */
const table = (head: string[], rows: string, className = "") => `<div class="overflow-x-auto">
    <table class="w-full border-collapse whitespace-nowrap">
        <thead>
            <tr class="bg-neutral-50 [&>th]:border-b [&>th]:border-neutral-200 [&>th]:px-6.25 [&>th]:py-3 [&>th]:text-start [&>th]:font-medium">
                ${head.map((label) => `<th>${e(label)}</th>`).join("\n                ")}
            </tr>
        </thead>

        <tbody class="${cx("[&_td]:px-6.25 [&_td]:py-3 [&_td]:align-middle [&>tr:first-of-type>td]:pt-4 [&>tr:last-of-type>td]:pb-4", className)}">
            ${rows}
        </tbody>
    </table>
</div>`;

/** <x-storefront::account.empty>. */
const empty = (message: string, slot = "") => `<div class="flex flex-col items-center px-3.75 pt-16 pb-15.75 text-center">
    <h3 class="font-normal">${e(message)}</h3>

    ${slot}
</div>`;

const startShopping = () => `<a
    href="${route("home")}"
    class="mt-5 rounded-default border border-primary px-6 py-1.5 text-sm leading-6.5 font-medium transition-all duration-150 hover:bg-primary hover:text-white"
>
    ${e(trans("storefront::account.dashboard.start_shopping"))}
</a>`;

const firstLetter = (value: string) => e(Array.from(value)[0] ?? "");

const stateName = (address: { state: string; country: string }) => states[address.country]?.[address.state] ?? address.state;
const shippingMethodLabel = (method: string | null) => (method ? ((shippingMethods as Record<string, { label: string }>)[method]?.label ?? method) : null);
const paymentMethodLabel = (method: string) => gateways[method]?.label ?? method;

/* ----------------------------------------------------------------------------
 | account/partials/orders_table.blade.php
 * ------------------------------------------------------------------------- */

function trackingCell(reference: string | null | undefined): string {
    if (!reference) {
        return `<td x-data="{ tracking: '', isUrl: false }">
                <span>-</span>
            </td>`;
    }

    const tracking = e(reference.replaceAll("\\", "\\\\").replaceAll("'", "\\'"));

    return `<td x-data="{ tracking: '${tracking}', isUrl: ${isUrl(reference)} }">
                <template x-if="isUrl">
                    ${iconButton(`:href="tracking" target="_blank" title="${e(trans("storefront::account.orders.open_link"))}"`, iconHtml("external-link", "size-4"))}
                </template>

                <template x-if="!isUrl">
                    <span x-text="tracking.length > 20 ? tracking.slice(0, 20) + '...' : tracking"></span>
                </template>
            </td>`;
}

const ordersTable = (orders: CustomerOrder[]) =>
    table(
        [
            trans("storefront::account.orders.order_id"),
            trans("storefront::account.date"),
            trans("storefront::account.status"),
            trans("storefront::account.orders.total"),
            trans("storefront::account.orders.tracking"),
            trans("storefront::account.action"),
        ],
        orders
            .map(
                (order) => `<tr>
            <td>${order.id}</td>

            <td>${formattedDate(order.created_at)}</td>

            <td>
                ${badge(badgeType(order.status), e(statusLabel(order.status)))}
            </td>

            <td>${formatMoney(order.total)}</td>

            ${trackingCell(order.tracking_reference)}

            <td>
                ${iconButton(`href="${route("account.orders.show", { id: order.id })}" title="${e(trans("storefront::account.orders.view"))}"`, iconHtml("eye", "size-4"))}
            </td>
        </tr>`,
            )
            .join("\n"),
        "[&_td]:min-w-30 [&_td:first-child]:font-medium [&_td:nth-child(2)]:min-w-35",
    );

/* ----------------------------------------------------------------------------
 | Dashboard (account/dashboard/*.blade.php)
 * ------------------------------------------------------------------------- */

const statCard = ({ href, icon, value, label, hint = null, color = "primary" }: { href: string; icon: string; value: number; label: string; hint?: string | null; color?: string }) => `<a
    href="${href}"
    class="group flex items-center bg-white px-6.25 py-5 transition-all duration-150 hover:bg-neutral-50 max-sm:px-5"
>
    <span class="${cx("flex size-11 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 group-hover:scale-105", {
        "bg-primary/10 text-primary": color === "primary",
        "bg-rose-50 text-rose-500": color === "rose",
        "bg-amber-50 text-amber-500": color === "amber",
        "bg-emerald-50 text-emerald-500": color === "emerald",
    })}">
        ${iconHtml(icon, "size-5.5")}
    </span>

    <span class="ms-3.5 flex min-w-0 flex-col">
        <span class="flex items-center">
            <span class="text-xl leading-7 font-semibold text-neutral-900">${value}</span>

            ${hint ? `<span class="ms-2 truncate rounded-full bg-primary/10 px-2 py-0.5 text-[11px] leading-4 font-medium text-primary">${e(hint)}</span>` : ""}
        </span>

        <span class="truncate text-sm text-neutral-500">${e(label)}</span>
    </span>
</a>`;

function activeOrderPanel(order: CustomerOrder, className: string): string {
    const step = order.status === "processing" ? 2 : 1;
    const thumbnails = order.products.slice(0, 4);
    const steps = ["placed", "processing", "completed"]
        .map(
            (name, index) => `<li class="relative flex flex-1 flex-col items-center text-center">
                ${
                    index > 0
                        ? `<span class="${cx("absolute inset-e-1/2 top-3.5 h-1 w-full rounded-full", { "bg-primary": index < step, "bg-neutral-200": index >= step })}"></span>`
                        : ""
                }

                <span class="${cx("relative z-1 flex size-8 items-center justify-center rounded-full text-sm font-medium", {
                    "bg-primary text-white": index < step,
                    "ring-4 ring-primary/15": index === step - 1,
                    "border-2 border-neutral-200 bg-white text-neutral-400": index >= step,
                })}">
                    ${index < step ? iconHtml("check", "size-4") : index + 1}
                </span>

                <span class="${cx("mt-2.5 text-sm", { "font-medium text-neutral-900": index < step, "text-neutral-500": index >= step })}">
                    ${e(trans(`storefront::account.dashboard.steps.${name}`))}
                </span>
            </li>`,
        )
        .join("\n            ");

    return panel(
        `<div class="px-6.25 py-6 max-sm:px-5">
        <div class="flex items-start justify-between gap-4">
            <div class="flex min-w-0 items-center">
                <span class="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    ${iconHtml("package", "size-6")}
                </span>

                <div class="ms-4">
                    <h5 class="text-lg leading-6 font-medium">${e(trans("storefront::account.dashboard.order_number", { id: order.id }))}</h5>

                    <p class="mt-1 text-sm text-neutral-600">
                        ${e(trans("storefront::account.dashboard.placed_on", { date: formattedDate(order.created_at) }))}

                        <span class="mx-1.5 text-neutral-300">|</span>

                        ${e(transChoice("storefront::account.dashboard.items", order.products.length))}
                    </p>
                </div>
            </div>

            ${badge(badgeType(order.status), e(statusLabel(order.status)), "shrink-0 whitespace-nowrap")}
        </div>

        <ol class="mt-8 mb-7 flex">
            ${steps}
        </ol>

        <div class="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-xl bg-neutral-50 p-4">
            <div class="me-auto flex items-center">
                <div class="flex -space-x-3">
                    ${thumbnails
                        .map(
                            (thumbnail) => `<span class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-neutral-200 bg-white ring-2 ring-neutral-50" title="${e(thumbnail.name)}">
                            ${
                                thumbnail.image
                                    ? `<img src="${e(url(thumbnail.image))}" alt="${e(thumbnail.name)}" class="size-full object-contain">`
                                    : iconHtml("image", "size-5 text-neutral-300")
                            }
                        </span>`,
                        )
                        .join("\n                    ")}
                </div>

                ${order.products.length > thumbnails.length ? `<span class="ms-3 text-sm font-medium text-neutral-600">+${order.products.length - thumbnails.length}</span>` : ""}
            </div>

            <div class="flex flex-col">
                <span class="text-xs text-neutral-500">${e(trans("storefront::account.orders.total"))}</span>
                <span class="text-lg leading-6 font-semibold">${formatMoney(order.total)}</span>
            </div>

            <div class="flex gap-2.5 max-sm:w-full">
                ${
                    isUrl(order.tracking_reference)
                        ? `<a
                    href="${e(order.tracking_reference)}"
                    target="_blank"
                    class="rounded-default border border-neutral-200 bg-white px-5 py-1.75 text-center text-sm font-medium transition-all duration-150 hover:border-primary hover:text-primary whitespace-nowrap max-sm:flex-1 max-sm:px-3"
                >
                    ${e(trans("storefront::account.dashboard.track_order"))}
                </a>`
                        : ""
                }

                <a
                    href="${route("account.orders.show", { id: order.id })}"
                    class="rounded-default bg-primary px-5 py-1.75 text-center text-sm font-medium text-white transition-all duration-150 hover:bg-primary-hover whitespace-nowrap max-sm:flex-1 max-sm:px-3"
                >
                    ${e(trans("storefront::account.dashboard.view_order"))}
                </a>
            </div>
        </div>
    </div>`,
        { title: trans("storefront::account.dashboard.active_order"), className },
    );
}

function defaultAddressPanel(address: Address | null, className: string): string {
    const body = address
        ? `<address class="flex flex-col text-sm/5.5 text-neutral-600 not-italic">
                <span class="mb-1.25 text-base font-medium text-neutral-900">${e(fullName(address))}</span>
                <span>${e(address.address_1)}</span>

                ${address.address_2 ? `<span>${e(address.address_2)}</span>` : ""}

                <span>${e(address.city)}, ${e(stateName(address))} ${e(address.zip)}</span>
                <span>${e(countries[address.country] ?? "")}</span>
            </address>`
        : `<div class="flex flex-wrap items-center justify-between gap-4">
                <p class="text-neutral-600">${e(trans("storefront::account.dashboard.no_default_address"))}</p>

                <a
                    href="${route("account.addresses.index")}"
                    class="rounded-default border border-primary px-5 py-1.5 text-sm leading-6.5 font-medium transition-all duration-150 hover:bg-primary hover:text-white"
                >
                    ${e(trans("storefront::account.dashboard.add_address"))}
                </a>
            </div>`;

    return panel(`<div class="px-6.25 py-5">
        ${body}
    </div>`, {
        title: trans("storefront::account.dashboard.default_address"),
        href: route("account.addresses.index"),
        link: trans("storefront::account.dashboard.manage"),
        className,
    });
}

function recentOrdersPanel(orders: CustomerOrder[], className: string): string {
    return panel(orders.length ? ordersTable(orders) : empty(trans("storefront::account.dashboard.no_orders"), startShopping()), {
        title: trans("storefront::account.dashboard.recent_orders"),
        href: orders.length ? route("account.orders.index") : "",
        link: trans("storefront::account.dashboard.view_all"),
        className,
    });
}

export function renderDashboard(root: HTMLElement, user: User): void {
    const orders = customerOrders(user.id);
    const activeOrders = orders.filter((order) => ACTIVE_STATUSES.includes(order.status));
    const activeOrder = activeOrders[0] ?? null;
    const addresses = userAddresses(user.id);
    const defaultAddress = addresses.find((address) => address.id === defaultAddressId(user.id)) ?? null;
    const wishlistCount = userWishlist(user.id).length;
    const wishlist = root.querySelector<HTMLTemplateElement>("template[data-dashboard-wishlist]")!;
    const recentOrders = orders.slice(0, 5);

    root.innerHTML = `<div class="mb-7.5 overflow-hidden rounded-xl border border-neutral-200 bg-white">
        <div class="flex flex-wrap items-center justify-between gap-5 px-6.25 py-5.5 max-sm:px-5">
            <div class="flex min-w-0 items-center">
                <span class="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xl font-semibold text-primary uppercase">
                    ${firstLetter(user.first_name)}
                </span>

                <div class="ms-4 min-w-0">
                    <h3 class="truncate text-xl leading-7">${e(trans("storefront::account.dashboard.welcome_back", { name: user.first_name }))}</h3>

                    <p class="mt-0.5 text-sm break-all text-neutral-500">
                        ${e(user.email)}

                        <span class="mx-1.5 text-neutral-300">|</span>

                        ${e(trans("storefront::account.dashboard.member_since", { date: formattedDate(user.created_at) }))}
                    </p>
                </div>
            </div>

            <a
                href="${route("home")}"
                class="shrink-0 rounded-default border border-neutral-200 px-5 py-2 text-sm font-medium transition-all duration-150 hover:border-primary hover:text-primary"
            >
                ${e(trans("storefront::account.dashboard.continue_shopping"))}
            </a>
        </div>

        <div class="grid grid-cols-2 gap-px border-t border-neutral-200 bg-neutral-200 max-sm:grid-cols-1 xl:grid-cols-4">
            ${statCard({
                href: route("account.orders.index"),
                icon: "shopping-cart",
                value: orders.length,
                label: trans("storefront::account.dashboard.orders"),
                hint: activeOrders.length > 0 ? trans("storefront::account.dashboard.in_progress", { count: activeOrders.length }) : null,
            })}

            ${statCard({ href: route("account.wishlist.index"), icon: "heart", color: "rose", value: wishlistCount, label: trans("storefront::account.dashboard.saved_items") })}

            ${statCard({ href: route("account.reviews.index"), icon: "message-square-text", color: "amber", value: reviewsCount(user.id), label: trans("storefront::account.dashboard.reviews_written") })}

            ${statCard({ href: route("account.addresses.index"), icon: "book-user", color: "emerald", value: addresses.length, label: trans("storefront::account.dashboard.saved_addresses") })}
        </div>
    </div>

    <div class="grid gap-7.5 xl:grid-cols-6">
        ${
            activeOrder
                ? [activeOrderPanel(activeOrder, "xl:col-span-4"), defaultAddressPanel(defaultAddress, "xl:col-span-2"), recentOrdersPanel(recentOrders, "xl:col-span-6")].join("\n\n        ")
                : [recentOrdersPanel(recentOrders, "xl:col-span-4"), defaultAddressPanel(defaultAddress, "xl:col-span-2")].join("\n\n        ")
        }
    </div>`;

    // account/dashboard/wishlist.blade.php: only with saved products.
    if (wishlistCount > 0) {
        root.lastElementChild!.append(wishlist.content.cloneNode(true));
    }
}

/* ----------------------------------------------------------------------------
 | Order detail (account/orders/show*.blade.php)
 * ------------------------------------------------------------------------- */

function orderInformation(order: CustomerOrder): string {
    const shippingMethod = shippingMethodLabel(order.shipping_method);
    const paymentMethod = paymentMethodLabel(order.payment_method);
    const reference = order.tracking_reference ?? "";
    const dl = "flex flex-col gap-y-4 [&_dd]:mt-0.5 [&_dd]:break-all [&_dd]:text-neutral-600 [&_dt]:text-sm [&_dt]:font-medium [&_dt]:text-neutral-900";

    return panel(
        `<div class="grid gap-x-7.5 gap-y-4 px-6.25 py-5 sm:grid-cols-2">
        <dl class="${dl}">
            <div>
                <dt>${e(trans("storefront::account.view_order.date"))}</dt>
                <dd>${formattedDate(order.created_at)}</dd>
            </div>

            <div>
                <dt>${e(trans("storefront::account.status"))}</dt>

                <dd>
                    ${badge(badgeType(order.status), e(statusLabel(order.status)))}
                </dd>
            </div>

            <div>
                <dt>${e(trans("storefront::account.view_order.shipping_method"))}</dt>
                <dd>${e(shippingMethod || "—")}</dd>
            </div>
        </dl>

        <dl class="${dl}">
            <div>
                <dt>${e(trans("storefront::account.view_order.payment_method"))}</dt>

                <dd>
                    ${e(paymentMethod)}

                    ${paymentMethod === "Bank Transfer" ? `<span class="mt-1 block text-[13px] text-neutral-500">${gateways.bank_transfer?.instructions ?? ""}</span>` : ""}
                </dd>
            </div>

            <div x-data="{ tracking: '${e(reference.replaceAll("\\", "\\\\").replaceAll("'", "\\'"))}' }">
                <dt>${e(trans("storefront::account.view_order.tracking_reference"))}</dt>

                <dd class="flex items-center gap-2">
                    ${
                        reference
                            ? `<span class="max-w-61.25 min-w-0 truncate" x-text="tracking"></span>

                        ${iconButton(
                            `title="${e(trans("storefront::account.view_order.copy"))}"
    @click="
        navigator.clipboard.writeText(tracking).then(() => {
            notify('Copied to clipboard');
        });
    "`,
                            iconHtml("copy", "size-3.75"),
                            "button",
                        )}

                        ${
                            isUrl(reference)
                                ? iconButton(`href="${e(reference)}" target="_blank" title="${e(trans("storefront::account.view_order.open_link"))}"`, iconHtml("external-link", "size-3.75"))
                                : ""
                        }`
                            : "—"
                    }
                </dd>
            </div>
        </dl>
    </div>`,
        { title: trans("storefront::account.view_order.order_information") },
    );
}

function choiceList(entries: { name: string; value: string }[], comma: boolean): string {
    return `<ul class="mt-1 flex flex-wrap text-[13px] text-neutral-500">
                                    ${entries
                                        .map(
                                            (entry, index) => `<li class="me-1.25">
                                            <label>${e(entry.name)}:</label>
                                            <span class="text-neutral-700">${e(entry.value)}${comma && index < entries.length - 1 ? "," : ""}</span>
                                        </li>`,
                                        )
                                        .join("\n                                    ")}
                                </ul>`;
}

function itemsOrdered(order: CustomerOrder, imageIcon: string): string {
    const rows = order.products
        .map(
            (product) => `<tr>
                <td>
                    <div class="flex items-center">
                        <span class="flex size-12.5 shrink-0 items-center justify-center overflow-hidden rounded-default border border-neutral-200 bg-white">
                            ${product.image ? `<img src="${e(url(product.image))}" alt="${e(product.name)}" class="size-full object-contain">` : imageIcon}
                        </span>

                        <div class="ms-3.75 min-w-50">
                            <a
                                href="${route("products.show", { product: product.slug })}"
                                class="inline-block font-medium underline decoration-transparent transition-all duration-150 hover:decoration-neutral-900"
                            >
                                ${e(product.name)}
                            </a>

                            ${product.variations.length ? choiceList(product.variations, true) : ""}

                            ${product.options.length ? choiceList(product.options, false) : ""}
                        </div>
                    </div>
                </td>

                <td>
                    ${formatMoney(product.unit_price)}
                </td>

                <td>${product.qty}</td>

                <td class="font-medium">
                    ${formatMoney(product.line_total)}
                </td>
            </tr>`,
        )
        .join("\n");

    const shippingMethod = shippingMethodLabel(order.shipping_method);
    const line = (label: string, value: string) => `<li class="flex justify-between">
                    <label class="pe-5 text-neutral-600">${label}</label>

                    <span class="font-medium">
                        ${value}
                    </span>
                </li>`;

    return panel(
        `${table(
            [
                trans("storefront::account.product"),
                trans("storefront::account.view_order.unit_price"),
                trans("storefront::account.view_order.quantity"),
                trans("storefront::account.view_order.line_total"),
            ],
            rows,
            "[&_td:first-child]:whitespace-normal [&_td:not(:first-child)]:min-w-30",
        )}

    <div class="flex justify-end border-t border-neutral-200 px-6.25 py-5">
        <div class="w-full max-w-90">
            <ul class="flex flex-col gap-2.25">
                ${line(e(trans("storefront::account.view_order.subtotal")), formatMoney(order.sub_total))}

                ${shippingMethod ? line(e(shippingMethod), formatMoney(order.shipping_cost)) : ""}

                ${
                    order.coupon
                        ? `<li class="flex justify-between">
                    <label class="pe-5 text-neutral-600">
                        ${e(trans("storefront::account.view_order.coupon"))}

                        <span class="font-medium whitespace-nowrap text-neutral-900">(${e(order.coupon)})</span>
                    </label>

                    <span class="font-medium text-primary">
                        -${formatMoney(order.discount)}
                    </span>
                </li>`
                        : ""
                }
            </ul>

            <div class="mt-4 flex justify-between border-t border-neutral-200 pt-3 text-lg font-semibold">
                <label>${e(trans("storefront::account.view_order.total"))}</label>

                <span>
                    ${formatMoney(order.total)}
                </span>
            </div>
        </div>
    </div>`,
        { title: trans("storefront::account.view_order.items_ordered") },
    );
}

function customerPanel(order: CustomerOrder, customer: User): string {
    const name = `${order.billing.first_name} ${order.billing.last_name}`;
    const addresses = (["shipping", "billing"] as const)
        .map((type) => {
            const address = order[type];

            return `<div class="border-t border-neutral-200 px-6.25 py-5">
            <h5 class="mb-3 text-sm font-medium">${e(trans(`storefront::account.view_order.${type}_address`))}</h5>

            <address class="flex flex-col gap-1 rounded-lg bg-neutral-50 p-3.5 text-sm text-neutral-600 not-italic">
                <span>${e(fullName(address))}</span>
                <span>${e(address.address_1)}</span>

                ${address.address_2 ? `<span>${e(address.address_2)}</span>` : ""}

                <span>${e(address.city)}, ${stateName(address)} ${e(address.zip)}</span>
                <span>${e(countries[address.country] ?? "")}</span>
            </address>
        </div>`;
        })
        .join("\n\n    ");

    return panel(
        `<div class="px-6.25 py-5">
        <div class="flex items-center">
            <span class="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary uppercase">
                ${firstLetter(name)}
            </span>

            <div class="ms-3.5 min-w-0 grow">
                <span class="block truncate font-medium">${e(name)}</span>

                <span class="block text-[13px] text-neutral-500">
                    ${e(trans("storefront::account.dashboard.member_since", { date: formattedDate(customer.created_at) }))}
                </span>
            </div>
        </div>

        <ul class="mt-4 flex flex-col gap-2 rounded-lg bg-neutral-50 p-3.5 text-sm text-neutral-600">
            <li class="flex items-center">
                ${iconHtml("mail", "me-2 size-4 text-neutral-400")}
                <span class="break-all">${e(order.customer_email)}</span>
            </li>

            ${
                order.customer_phone
                    ? `<li class="flex items-center">
                ${iconHtml("phone", "me-2 size-4 text-neutral-400")}
                <span>${e(order.customer_phone)}</span>
            </li>`
                    : ""
            }
        </ul>
    </div>

    ${addresses}`,
        { className: "lg:sticky lg:top-22.5" },
    );
}

/** Fills the order page's placeholders; false when the order is not the customer's (404). */
export function renderOrderView(root: HTMLElement, user: User, id: number): boolean {
    const order = customerOrders(user.id).find((entry) => entry.id === id);

    if (!order) {
        return false;
    }

    const title = trans("storefront::account.view_order.order_number", { id: order.id });
    const imageIcon = root.querySelector<HTMLTemplateElement>("template[data-image-icon]")!.innerHTML.trim();

    root.querySelector("[data-order-title]")!.textContent = title;
    root.querySelector("[data-order-main]")!.innerHTML = [orderInformation(order), itemsOrdered(order, imageIcon), order.note
        ? panel(`<p class="px-6.25 py-5 leading-relaxed whitespace-pre-wrap text-neutral-600">${e(order.note)}</p>`, { title: trans("storefront::account.view_order.order_note") })
        : ""].join("\n\n");
    root.querySelector("[data-order-main]")!.insertAdjacentHTML("afterend", customerPanel(order, user));

    return true;
}

/* ----------------------------------------------------------------------------
 | Notifications (account/notifications/index.blade.php, 10 per page)
 * ------------------------------------------------------------------------- */

export function renderNotifications(root: HTMLElement, user: User, requestedPage: number): void {
    const perPage = 10;
    const all = userNotifications(user.id);
    const lastPage = Math.max(Math.ceil(all.length / perPage), 1);
    const page = Math.max(requestedPage, 1);
    const items = all.slice((page - 1) * perPage, page * perPage).map((notification) => presentNotification(notification, user.id));
    const header = root.querySelector<HTMLElement>("[data-notifications-header]")!;

    if (!items.some((item) => !item.read)) {
        header.querySelector("form")?.remove();
    }

    const rows = items
        .map(
            (item) => `<tr class="${cx("border-b border-neutral-200 last:border-b-0", { "bg-primary/5": !item.read })}">
                <td>
                    <span class="flex items-start gap-2.5">
                        <span
                            class="${cx("mt-1.5 size-2 shrink-0 rounded-full", { "bg-primary": !item.read })}"
                            ${item.read ? "" : `title="${e(trans("storefront::account.notifications.unread"))}"`}
                        ></span>

                        <span class="flex min-w-0 flex-col gap-1">
                            <span class="${cx("text-sm text-neutral-900", { "font-semibold": !item.read, "text-neutral-400 line-through": !item.available })}">${e(item.message)}</span>

                            ${item.unavailable_message ? `<small class="text-xs text-red-500">${e(item.unavailable_message)}</small>` : ""}
                        </span>
                    </span>
                </td>

                <td class="text-sm text-neutral-500">
                    <time datetime="${e(item.created_at)}">${e(item.time)}</time>
                </td>

                <td>
                    ${
                        item.url
                            ? iconButton(
                                  `href="${e(item.url)}"
    title="${e(trans("storefront::account.notifications.view"))}"
    aria-label="${e(trans("storefront::account.notifications.view"))}"
    x-on:click="$store.notification.markAsRead(${e(JSON.stringify({ id: item.id, read: item.read }))})"`,
                                  iconHtml("eye", "size-4"),
                              )
                            : `<span class="text-neutral-400">-</span>`
                    }
                </td>
            </tr>`,
        )
        .join("\n");

    const body = items.length
        ? table(
              [trans("storefront::account.notifications.notification"), trans("storefront::account.date"), trans("storefront::account.action")],
              rows,
              "[&_td:first-child]:w-full [&_td:first-child]:min-w-60 [&_td:first-child]:whitespace-normal",
          )
        : empty(trans("storefront::account.notifications.empty"));

    header.insertAdjacentHTML("afterend", body);

    if (lastPage > 1) {
        const from = (page - 1) * perPage + 1;

        header.parentElement!.insertAdjacentHTML(
            "beforeend",
            `<div class="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 px-6.25 py-4 max-lg:px-5">
                <span class="text-sm text-neutral-500">
                    ${e(trans("storefront::account.notifications.showing", items.length ? { from, to: from + items.length - 1, total: all.length } : { from: "", to: "", total: all.length }))}
                </span>

                ${paginationHtml(page, lastPage, (number) => `${route("account.notifications.index")}?page=${number}`)}
            </div>`,
        );
    }
}

/* ----------------------------------------------------------------------------
 | Profile (account/profile/edit.blade.php)
 * ------------------------------------------------------------------------- */

export function renderProfile(root: HTMLElement, user: User): void {
    root.querySelector("[data-profile-initial]")!.textContent = Array.from(user.first_name)[0] ?? "";
    root.querySelector("[data-profile-name]")!.textContent = fullName(user);
    root.querySelector("[data-profile-since]")!.textContent = trans("storefront::account.profile.member_since", { date: formattedDate(user.created_at) });

    for (const name of ["first_name", "last_name", "email", "phone"] as const) {
        root.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value = user[name] ?? "";
    }
}

