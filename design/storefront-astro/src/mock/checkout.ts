// Checkout: the Checkout module's endpoints (place order, complete, payment
// canceled) and the countries' states, answered from the dummy data.
//
// Orders are kept in localStorage. No payment is taken: the payment gateways'
// SDKs (Stripe, PayPal, Razorpay, ...) are not loaded, and every gateway that
// would hand the visitor to a payment provider completes the order instead.

import checkout from "../data/checkout.json";
import statesBD from "../data/states/BD.json";
import statesUS from "../data/states/US.json";
import { HttpError, cartIsEmpty, cartResponse, clearCartConditions, markCouponUsed, on } from "./api";
import { load, save } from "./store";
import { createAddress, createUser, currentUser, findUserByEmail, login, notify, setDefaultAddressId, userAddresses } from "./session";
import { trans } from "../lib/trans";

export const states: Record<string, Record<string, string>> = { BD: statesBD, US: statesUS };
export const gateways = checkout.gateways as Record<string, { label: string; description?: string; instructions?: string }>;
export const countries = checkout.countries as Record<string, string>;

/** Gateways that take the order without an online payment (NullResponse). */
const OFFLINE_GATEWAYS = ["cod", "bank_transfer", "check_payment"];

/** CountryStateController: the country's states, or {} for a country without a list. */
on("GET", "countries/{country}/states", ([country]) => states[decodeURIComponent(country)] ?? {});

/* ----------------------------------------------------------------------------
 | Orders
 * ------------------------------------------------------------------------- */

export type Address = { first_name: string; last_name: string; address_1: string; address_2?: string; city: string; state: string; zip: string; country: string };

export type Order = {
    id: number;
    customer_id?: number | null;
    tracking_reference?: string | null;
    status: string;
    customer_email: string;
    customer_phone: string;
    customer_first_name: string;
    billing: Address;
    shipping: Address;
    shipping_method: string | null;
    payment_method: string;
    coupon: string | null;
    note: string | null;
    products: {
        product_id: number;
        slug: string;
        name: string;
        image: string | null;
        qty: number;
        unit_price: number;
        line_total: number;
        variations: { name: string; value: string }[];
        options: { name: string; value: string }[];
    }[];
    sub_total: number;
    shipping_cost: number;
    discount: number;
    total: number;
    created_at: string;
};

const orders = () => load<Order[]>("orders", []);
const saveOrders = (list: Order[]) => save("orders", list);
const findOrder = (id: number) => orders().find((order) => order.id === id);

/** The order the next order complete page shows (Session::flash('order')). */
export function takeCompletedOrder(): Order | null {
    const id = load<number | null>("completed_order", null);

    localStorage.removeItem("fleetcart:completed_order");

    return id ? findOrder(id) ?? null : null;
}

/* ----------------------------------------------------------------------------
 | StoreOrderRequest
 * ------------------------------------------------------------------------- */

const attribute = (key: string) => {
    const name = trans(`checkout::attributes.${key}`);

    return (name === `checkout::attributes.${key}` ? key.split(".").pop()!.replaceAll("_", " ") : name).toLowerCase();
};

const blank = (value: unknown) => value === undefined || value === null || (typeof value === "string" && value.trim() === "") || (Array.isArray(value) && value.length === 0);

/** $request->input('create_an_account') as the controller reads it: any truthy value. */
const wantsAccount = (input: Record<string, any>) => Boolean(input.create_an_account) && !["0", "false"].includes(String(input.create_an_account));

// Laravel's `email` rule, close enough for a demo.
const EMAIL = /^[^\s@]+@[^\s@]+$/;

function validate(input: Record<string, any>) {
    const errors: Record<string, string[]> = {};
    const add = (key: string, message: string) => (errors[key] ??= []).push(message);
    const get = (key: string) => key.split(".").reduce((value: any, segment) => value?.[segment], input);
    const shipToDifferentAddress = String(input.ship_to_a_different_address) === "1";

    if (blank(input.customer_email)) add("customer_email", `The ${attribute("customer_email")} field is required`);
    else if (!EMAIL.test(String(input.customer_email))) add("customer_email", `The ${attribute("customer_email")} must be a valid email address`);

    // emailUniqueRule(): only when the guest creates an account.
    else if (wantsAccount(input) && !currentUser() && findUserByEmail(String(input.customer_email))) {
        add("customer_email", `The ${attribute("customer_email")} has already been taken`);
    }

    if (blank(input.customer_phone)) add("customer_phone", `The ${attribute("customer_phone")} field is required`);

    // required_if:create_an_account,1 (a JSON true is not "1").
    if (String(input.create_an_account) === "1" && blank(input.password)) {
        add("password", `The ${attribute("password")} field is required when ${attribute("create_an_account")} is 1`);
    }

    if (blank(input.payment_method)) add("payment_method", "The payment method field is required");
    else if (!(input.payment_method in gateways)) add("payment_method", "The selected payment method is invalid");

    if (![true, 1, "1", "yes", "on", "true"].includes(input.terms_and_conditions)) add("terms_and_conditions", "The terms and conditions must be accepted");

    if (blank(input.shipping_method)) add("shipping_method", "The shipping method field is required");

    for (const type of ["billing", "shipping"]) {
        for (const field of ["first_name", "last_name", "address_1", "city", "zip", "country", "state"]) {
            const key = `${type}.${field}`;
            const value = get(key);

            if (type === "billing" && blank(value)) {
                add(key, `The ${attribute(key)} field is required`);
            } else if (type === "shipping" && shipToDifferentAddress && blank(value)) {
                add(key, `The ${attribute(key)} field is required when ${attribute("ship_to_a_different_address")} is 1`);
            } else if (field === "country" && !blank(value) && !(value in countries)) {
                add(key, `The selected ${attribute(key)} is invalid`);
            }
        }
    }

    if (Object.keys(errors).length > 0) {
        throw new HttpError(422, { message: "The given data was invalid", errors });
    }
}

/* ----------------------------------------------------------------------------
 | Place order (CheckoutController::store)
 * ------------------------------------------------------------------------- */

on("POST", "checkout", (_, params, body) => {
    const input: Record<string, any> = { ...params, ...body };

    // RedirectIfCartIsEmpty, then CheckCartItemsStock.
    if (cartIsEmpty()) {
        throw new HttpError(400, { message: trans("cart::messages.cart_is_empty") });
    }

    const cart = cartResponse();
    const items = Object.values(cart.items) as any[];

    for (const item of items) {
        if (item.item.is_out_of_stock) {
            throw new HttpError(400, { message: trans("cart::messages.one_or_more_product_is_out_of_stock") });
        }

        if (item.item.does_manage_stock && Number(item.item.qty) < item.qty) {
            throw new HttpError(400, { message: trans("cart::messages.one_or_more_product_doesn't_have_enough_stock") });
        }
    }

    // StoreOrderRequest::prepareForValidation(): no shipping method at all.
    if (!input.shipping_method) {
        throw new HttpError(403, { message: trans("checkout::messages.no_shipping_method") });
    }

    validate(input);

    // A guest who asked for an account is registered and signed in first
    // (RegisterCustomerAction; customer email verification is off).
    if (!currentUser() && wantsAccount(input)) {
        login(
            createUser({
                first_name: input.billing.first_name,
                last_name: input.billing.last_name,
                email: input.customer_email,
                phone: input.customer_phone,
                password: String(input.password),
            }),
        );
    }

    const customer = currentUser();

    // The cart's shipping method, if none was chosen yet (PlaceOrderAction).
    const placed = cart.shippingMethodName ? cart : cartWithShipping(input.shipping_method);
    const billing = input.billing as Address;
    const shipping = String(input.ship_to_a_different_address) === "1" ? (input.shipping as Address) : billing;
    const id = load<number>("last_order_id", 0) + 1;

    // SaveCheckoutAddressesAction: the customer's new addresses join their
    // address book, and the first one becomes the default.
    if (customer) {
        const fields = (address: Address) => ({
            first_name: address.first_name,
            last_name: address.last_name,
            address_1: address.address_1,
            address_2: address.address_2 || null,
            city: address.city,
            state: address.state,
            zip: address.zip,
            country: address.country,
        });

        if (String(input.new_billing_address) === "1" || input.new_billing_address === true) {
            const created = createAddress(customer.id, fields(billing) as never);

            if (userAddresses(customer.id).length === 1) {
                setDefaultAddressId(customer.id, created.id);
            }
        }

        if (String(input.new_shipping_address) === "1" || input.new_shipping_address === true) {
            createAddress(customer.id, fields(input.shipping as Address) as never);
        }
    }

    const order: Order = {
        id,
        customer_id: customer?.id ?? null,
        status: "pending_payment",
        customer_email: input.customer_email,
        customer_phone: input.customer_phone,
        customer_first_name: billing.first_name,
        billing,
        shipping,
        shipping_method: placed.shippingMethodName,
        payment_method: input.payment_method,
        coupon: (placed.coupon as any).code ?? null,
        note: input.order_note || null,
        products: (Object.values(placed.items) as any[]).map((item) => ({
            product_id: item.product.id,
            slug: item.product.slug,
            name: item.product.name,
            image: (item.variant?.base_image?.path ?? item.product.base_image?.path) || null,
            qty: item.qty,
            unit_price: item.unitPrice.amount,
            line_total: item.total.amount,
            variations: Object.values(item.variations).map((variation: any) => ({ name: variation.name, value: variation.values[0].label })),
            options: Object.values(item.options).map((option: any) => ({
                name: option.name,
                value: option.values.map((value: any) => value.label).join(", "),
            })),
        })),
        sub_total: placed.subTotal.amount,
        shipping_cost: placed.shippingCost.amount,
        discount: (placed.coupon as any).value?.amount ?? 0,
        total: placed.total.amount,
        created_at: new Date().toISOString(),
    };

    save("last_order_id", id);
    saveOrders([...orders(), order]);
    save("pending_order", id);

    if ((placed.coupon as any).code) {
        markCouponUsed({ code: (placed.coupon as any).code } as never);
    }

    if (OFFLINE_GATEWAYS.includes(order.payment_method)) {
        return { orderId: id };
    }

    if (order.payment_method === "paypal") {
        return { orderId: id, resourceId: `MOCK-${id}` };
    }

    // Every other gateway would redirect to (or open) its payment page: the
    // payment is taken as made, and the visitor goes to the order complete page.
    completeOrder(id);

    return { orderId: id, redirectUrl: `${FleetCart.baseUrl.replace(/\/$/, "")}/checkout/complete` };
});

function cartWithShipping(name: string) {
    const conditions = load<Record<string, unknown>>("cart_conditions", {});
    const method = (cartResponse().availableShippingMethods as Record<string, any>)[name];

    save("cart_conditions", { ...conditions, shipping: { name, cost: Number(method?.cost.amount ?? 0) } });

    return cartResponse();
}

/** CheckoutCompleteController::store(): the order is placed, and the cart cleared. */
function completeOrder(id: number) {
    const order = findOrder(id);

    if (!order || order.status !== "pending_payment") {
        throw new HttpError(404, { message: "Not Found" });
    }

    saveOrders(orders().map((entry) => (entry.id === id ? { ...entry, status: "pending" } : entry)));

    // OrderPlaced: the registered customer's in-app notification.
    if (order.customer_id) {
        notify(order.customer_id, { type: "placed", order_id: id });
    }
    save("cart", []);
    clearCartConditions();
    save("completed_order", id);
}

on("GET", "checkout/{order}/complete", ([order]) => {
    completeOrder(Number(order));

    return "";
});

on("GET", "checkout/{order}/payment-canceled", ([order]) => {
    const id = Number(order);

    if (load<number | null>("pending_order", null) !== id) {
        throw new HttpError(403, { message: "This action is unauthorized." });
    }

    localStorage.removeItem("fleetcart:pending_order");

    if (findOrder(id)?.status !== "pending_payment") {
        throw new HttpError(404, { message: "Not Found" });
    }

    saveOrders(orders().filter((entry) => entry.id !== id));

    return { success: true, message: trans("payment::messages.payment_cancelled") };
});

/* ----------------------------------------------------------------------------
 | PayPal
 * ------------------------------------------------------------------------- */

// The checkout renders PayPal's own button with its SDK, which this build does
// not load. This stand-in renders the store's Place Order button and calls the
// same createOrder / onApprove callbacks, as if the payment were approved.
type PayPalOptions = { createOrder: () => Promise<string | undefined>; onApprove: () => void };

(window as any).paypal ??= {
    Buttons: (options: PayPalOptions) => ({
        render(selector: string) {
            const button = document.createElement("button");

            button.type = "button";
            button.className = "relative flex h-10 w-full cursor-pointer items-center justify-center rounded-full bg-primary px-6 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover disabled:pointer-events-none disabled:opacity-65";
            button.textContent = trans("storefront::checkout.place_order");
            button.addEventListener("click", async () => {
                button.disabled = true;
                button.classList.add("btn-loading");

                const resourceId = await options.createOrder();

                if (resourceId) {
                    options.onApprove();
                } else {
                    button.disabled = false;
                    button.classList.remove("btn-loading");
                }
            });

            document.querySelector(selector)?.replaceChildren(button);
        },
    }),
};
