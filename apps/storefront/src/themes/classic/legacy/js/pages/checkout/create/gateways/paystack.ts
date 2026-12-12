import type { CheckoutPart } from "../types";

export default (): CheckoutPart => ({
    confirmPaystackPayment({
        key,
        email,
        amount,
        ref,
        currency,
        order_id,
    }: {
        key: string;
        email: string;
        amount: number;
        ref: string;
        currency: string;
        order_id: string | number;
    }) {
        PaystackPop.setup({
            key,
            email,
            amount,
            ref,
            currency,
            onClose: () => {
                this.placingOrder = false;
                this.deleteOrder(order_id);
            },
            callback: (response) => {
                this.placingOrder = false;
                this.confirmOrder(order_id, "paystack", response);
            },
            onBankTransferConfirmationPending: (response) => {
                this.placingOrder = false;
                this.confirmOrder(order_id, "paystack", response);
            },
        }).openIframe();
    },
});
