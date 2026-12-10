import type { CheckoutPart } from "../types";

export default (): CheckoutPart => ({
    confirmPaytmPayment({
        orderId,
        amount,
        txnToken,
    }: {
        orderId: string | number;
        amount: number;
        txnToken: string;
    }) {
        const config = {
            root: "",
            flow: "DEFAULT",
            data: {
                orderId: orderId,
                token: txnToken,
                tokenType: "TXN_TOKEN",
                amount: amount,
            },
            merchant: {
                name: FleetCart.storeName,
                redirect: false,
            },
            handler: {
                transactionStatus: (response) => {
                    if (response.STATUS === "TXN_SUCCESS") {
                        this.confirmOrder(orderId, "paytm", response);
                    } else if (response.STATUS === "TXN_FAILURE") {
                        this.placingOrder = false;
                        this.deleteOrder(orderId);
                    }

                    window.Paytm.CheckoutJS.close();
                },
                notifyMerchant: (eventName) => {
                    if (eventName === "APP_CLOSED") {
                        this.placingOrder = false;
                        this.deleteOrder(orderId);
                    }
                },
            },
        };

        window.Paytm.CheckoutJS.init(config)
            .then(() => {
                window.Paytm.CheckoutJS.invoke();
            })
            .catch(() => {
                this.deleteOrder(orderId);
            });
    },
});
