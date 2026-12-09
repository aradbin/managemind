// Order complete page (checkout/complete/show.blade.php). Laravel renders it
// from the order flashed to the session; here the order comes from
// localStorage and the page's markup is written before Alpine starts.

import shippingMethods from "../data/shipping-methods.json";
import { type Address, type Order, countries, gateways, states } from "./checkout";
import { formatMoney } from "../lib/money";
import { route } from "../lib/route";
import { trans } from "../lib/trans";

/** Blade's e(). */
const e = (value: unknown) =>
    String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");

/** CheckoutCompletePageComposer::addressLines(). */
function addressLines(address: Address): string[] {
    const cityAndState = [address.city, states[address.country]?.[address.state] ?? address.state].filter(Boolean).join(", ");

    return [
        `${address.first_name} ${address.last_name}`.trim(),
        address.address_1,
        address.address_2,
        `${cityAndState} ${address.zip ?? ""}`.trim(),
        countries[address.country],
    ].filter((line): line is string => Boolean(line));
}

const address = (lines: string[]) => `
                    <address class="text-sm leading-6 text-neutral-600 not-italic">
                        ${lines.map((line) => `<span class="block">${e(line)}</span>`).join("\n                        ")}
                    </address>`;

/** A product's variations or options: "Name: value · Name: value". */
const choices = (entries: { name: string; value: string }[]) => `
                                <p class="mt-0.5 truncate text-xs leading-4.5">
                                    ${entries
                                        .map(
                                            (entry, index) => `<span>
                                            ${index > 0 ? '<span class="text-neutral-300"> · </span>' : ""}
                                            <span class="text-neutral-400">${e(entry.name)}: </span>
                                            <span class="font-medium text-neutral-700">${e(entry.value)}</span>
                                        </span>`,
                                        )
                                        .join("\n                                    ")}
                                </p>`;

const row = (label: string, value: string, valueClass = "font-medium text-neutral-900") => `
                <div class="flex justify-between gap-4">
                    <dt class="text-neutral-600">${e(label)}</dt>
                    <dd class="${valueClass}">${e(value)}</dd>
                </div>`;

export function renderOrderComplete(main: HTMLElement, order: Order, imageIcon: string, signedIn = false): void {
    const instructions = gateways[order.payment_method]?.instructions;
    const shippingMethod = order.shipping_method ? ((shippingMethods as Record<string, { label: string }>)[order.shipping_method]?.label ?? null) : null;
    const checkmark = main.querySelector("svg")!.outerHTML;

    main.innerHTML = `
        <div class="text-center">
            ${checkmark}

            <h1 class="text-2xl font-medium text-neutral-900">${e(trans("storefront::checkout.thank_you_name", { name: order.customer_first_name }))}</h1>

            <p class="mt-2 font-medium text-neutral-900">${e(trans("storefront::checkout.order_confirmed", { id: order.id }))}</p>

            <p class="mt-1 text-sm text-neutral-500">${trans("storefront::checkout.confirmation_sent_to", { email: e(order.customer_email) })}</p>
        </div>

        ${
            instructions
                ? `<section class="rounded-xl border border-neutral-200 p-5">
                <h2 class="mb-3 text-base font-medium text-neutral-900">${e(trans("storefront::checkout.payment_instructions"))}</h2>

                <div class="text-sm leading-6 text-neutral-600">${instructions}</div>
            </section>`
                : ""
        }

        <div class="grid gap-4 sm:grid-cols-2">
            ${
                shippingMethod !== null
                    ? `<section class="rounded-xl border border-neutral-200 p-5">
                    <h2 class="mb-3 text-base font-medium text-neutral-900">${e(trans("storefront::checkout.shipping_address"))}</h2>
${address(addressLines(order.shipping))}

                    <p class="mt-3 text-sm text-neutral-500">${e(shippingMethod)}</p>
                </section>`
                    : ""
            }

            <section class="rounded-xl border border-neutral-200 p-5">
                <h2 class="mb-3 text-base font-medium text-neutral-900">${e(trans("storefront::checkout.billing_address"))}</h2>
${address(addressLines(order.billing))}

                <p class="mt-3 text-sm text-neutral-500">${e(trans("storefront::checkout.payment_method"))}: ${e(gateways[order.payment_method]?.label ?? "")}</p>
            </section>
        </div>

        <section class="rounded-xl border border-neutral-200 p-5">
            <h2 class="mb-3 text-base font-medium text-neutral-900">${e(trans("storefront::checkout.order_summary"))}</h2>

            <ul class="flex flex-col gap-4">
                ${order.products
                    .map(
                        (product) => `<li class="flex items-center gap-4">
                        <span class="relative flex size-16 shrink-0 items-center justify-center rounded-xl border border-neutral-200 bg-white">
                            ${product.image ? `<img src="${e(product.image)}" alt="${e(product.name)}" class="size-full rounded-xl object-contain">` : imageIcon}

                            <span class="absolute -top-2 -inset-e-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-neutral-600 px-1.5 text-xs font-medium text-white">${product.qty}</span>
                        </span>

                        <div class="min-w-0 grow">
                            <a
                                href="${e(route("products.show", { product: product.slug }))}"
                                class="line-clamp-2 text-sm font-medium text-neutral-900 transition-colors duration-150 hover:text-primary"
                            >
                                ${e(product.name)}
                            </a>
${product.variations.length ? choices(product.variations) : ""}
${product.options.length ? choices(product.options) : ""}
                        </div>

                        <span class="shrink-0 text-sm font-medium text-neutral-900">${e(formatMoney(product.line_total))}</span>
                    </li>`,
                    )
                    .join("\n                ")}
            </ul>

            <dl class="mt-5 flex flex-col gap-2.5 border-t border-neutral-200 pt-5 text-sm">
                ${row(trans("storefront::checkout.subtotal"), formatMoney(order.sub_total))}
                ${order.coupon ? row(trans("storefront::checkout.coupon"), `-${formatMoney(order.discount)}`, "font-medium text-primary") : ""}
                ${shippingMethod !== null ? row(trans("storefront::checkout.shipping"), formatMoney(order.shipping_cost)) : ""}

                <div class="mt-1 flex items-baseline justify-between gap-4">
                    <dt class="text-lg font-medium text-neutral-900">${e(trans("storefront::checkout.total"))}</dt>
                    <dd class="text-xl font-semibold text-neutral-900">${e(formatMoney(order.total))}</dd>
                </div>
            </dl>
        </section>

        ${
            shippingMethod !== null
                ? `<section class="rounded-xl border border-neutral-200 p-5">
                <h2 class="mb-3 text-base font-medium text-neutral-900">${e(trans("storefront::checkout.what_happens_next"))}</h2>

                <ol class="flex flex-col gap-3">
                    ${["next_step_confirmation", "next_step_shipping", "next_step_tracking"]
                        .map(
                            (step, index) => `<li class="flex items-center gap-3 text-sm text-neutral-600">
                            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary">${index + 1}</span>

                            ${e(trans(`storefront::checkout.${step}`))}
                        </li>`,
                        )
                        .join("\n                    ")}
                </ol>
            </section>`
                : ""
        }

        <div class="mt-2 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <a href="${e(route("home"))}" class="flex h-10 items-center justify-center rounded-full px-6 text-sm font-medium transition-colors duration-150 bg-primary text-white hover:bg-primary-hover">
                ${e(trans("storefront::checkout.continue_shopping"))}
            </a>${
                signedIn
                    ? `

            <a href="${e(route("account.orders.show", { id: order.id }))}" class="flex h-10 items-center justify-center rounded-full px-6 text-sm font-medium transition-colors duration-150 border border-neutral-200 text-neutral-900 hover:border-primary hover:text-primary">
                ${e(trans("storefront::checkout.view_order"))}
            </a>`
                    : ""
            }
        </div>`;
}
