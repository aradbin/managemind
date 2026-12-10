import type { CheckoutPart } from "../types";

export default (): CheckoutPart => ({
    confirmRazorpayPayment(razorpayOrder: {
        razorpayKeyId: string;
        receipt: string | number;
        id: string;
    }) {
        this.placingOrder = false;

        new window.Razorpay({
            key: razorpayOrder.razorpayKeyId,
            name: FleetCart.storeName,
            description: trans("storefront::checkout.payment_for_order", {
                id: razorpayOrder.receipt,
            }),
            image: FleetCart.storeLogo,
            order_id: razorpayOrder.id,
            handler: (response) => {
                this.placingOrder = true;

                this.confirmOrder(razorpayOrder.receipt, "razorpay", response);
            },
            modal: {
                ondismiss: () => {
                    this.deleteOrder(razorpayOrder.receipt);
                },
            },
            prefill: {
                name: `${this.form.billing.first_name} ${this.form.billing.last_name}`,
                email: this.form.customer_email,
                contact: this.form.customer_phone,
            },
        }).open();
    },
});
