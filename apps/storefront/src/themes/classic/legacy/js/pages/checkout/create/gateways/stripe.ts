import type { CheckoutPart } from "../types";

export default (): CheckoutPart => ({
    stripe: null,
    stripeElements: null,

    async renderStripeElements() {
        this.stripe = Stripe(FleetCart.stripePublishableKey, {});

        this.stripeElements = this.stripe.elements({
            mode: "payment",
            amount: Math.round(this.$store.cart.total * 100),
            currency: FleetCart.currency.toLowerCase(),
        });

        this.stripeElements.create("payment").mount("#stripe-element");
    },

    async confirmStripePayment({
        client_secret,
        orderId,
        return_url,
    }: {
        client_secret: string;
        orderId: string | number;
        return_url: string;
    }) {
        const elements = this.stripeElements;
        const { error: submitError } = await this.stripeElements.submit();

        if (submitError) {
            this.placingOrder = false;
            this.deleteOrder(orderId);
            notify(submitError.message);

            return;
        }

        const { error } = await this.stripe.confirmPayment({
            elements,
            clientSecret: client_secret,
            confirmParams: {
                return_url,
            },
        });

        if (error) {
            this.placingOrder = false;
            this.deleteOrder(orderId);
            notify(error.message);
        }
    },
});
