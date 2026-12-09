import type { CheckoutPart } from "../types";

export default (): CheckoutPart => ({
    confirmFlutterWavePayment({
        public_key,
        tx_ref,
        order_id,
        amount,
        currency,
        payment_options,
        redirect_url,
    }: {
        public_key: string;
        tx_ref: string;
        order_id: string | number;
        amount: number;
        currency: string;
        payment_options: string[];
        redirect_url: string;
    }) {
        FlutterwaveCheckout({
            public_key,
            tx_ref,
            amount,
            currency,
            payment_options: payment_options.join(", "),
            redirect_url,
            customer: {
                email: this.form.customer_email,
                phone_number: this.form.customer_phone,
                name: this.form.billing.full_name,
            },
            customizations: {
                title: FleetCart.storeName,
                logo: FleetCart.storeLogo,
            },
            onclose: (incomplete) => {
                this.placingOrder = false;

                if (incomplete) {
                    this.deleteOrder(order_id);
                }
            },
        });
    },
});
