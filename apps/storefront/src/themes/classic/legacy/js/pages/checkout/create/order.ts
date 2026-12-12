import { localizedUrl } from "../../../functions";
import type { CheckoutPart } from "./types";

const paymentConfirmations: Record<string, string> = {
    stripe: "confirmStripePayment",
    paytm: "confirmPaytmPayment",
    razorpay: "confirmRazorpayPayment",
    paystack: "confirmPaystackPayment",
    authorizenet: "confirmAuthorizeNetPayment",
    flutterwave: "confirmFlutterWavePayment",
    mercadopago: "confirmMercadoPagoPayment",
    payfast: "confirmPayFastPayment",
};

export default (): CheckoutPart => ({
    placingOrder: false,

    placeOrder() {
        if (this.placingOrder) {
            return;
        }

        this.placingOrder = true;

        axios
            .post("/checkout", {
                ...this.form,
                ship_to_a_different_address: +this.form.ship_to_a_different_address,
            })
            .then(({ data }) => {
                const confirmation = paymentConfirmations[this.form.payment_method];

                if (data.redirectUrl) {
                    window.location.href = data.redirectUrl;
                } else if (confirmation) {
                    this[confirmation](data);
                } else {
                    this.confirmOrder(data.orderId, this.form.payment_method);
                }
            })
            .catch(({ response }) => {
                this.placingOrder = false;

                if (response.status === 422) {
                    this.recordErrors(response.data.errors);
                }

                notify(response.data.message);
            });
    },

    recordErrors(errors: Record<string, string[]>) {
        this.errors.record(errors);

        this.$nextTick(() => {
            const field = document.querySelector("[data-checkout-error]")?.parentElement;

            field?.scrollIntoView({ behavior: "smooth", block: "center" });
            // Ours: the first wrong field takes the focus too, for keyboards and screen readers.
            field?.querySelector<HTMLElement>("input, select, textarea")?.focus({ preventScroll: true });
        });
    },

    confirmOrder(orderId: string | number, paymentMethod: string, params: Record<string, unknown> = {}) {
        axios
            .get(`/checkout/${orderId}/complete`, {
                params: {
                    paymentMethod,
                    ...params,
                },
            })
            .then(() => {
                window.location.href = localizedUrl("/checkout/complete");
            })
            .catch((error) => {
                this.placingOrder = false;
                this.deleteOrder(orderId);
                notify(error.response.data.message);
            });
    },

    deleteOrder(orderId: string | number) {
        if (!orderId) {
            return;
        }

        axios
            .get(`/checkout/${orderId}/payment-canceled`)
            .then(({ data }) => {
                notify(data.message);
            })
            .catch(() => {});
    },
});
