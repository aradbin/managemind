import type { CheckoutPart } from "../types";

export default (): CheckoutPart => ({
    renderPayPalButton() {
        let response;

        window.paypal
            .Buttons({
                createOrder: async () => {
                    try {
                        response = await axios.post("/checkout", this.form);

                        return response.data.resourceId;
                    } catch (error) {
                        if (!axios.isAxiosError(error) || !error.response) {
                            return;
                        }

                        if (error.response.status === 422) {
                            this.recordErrors(error.response.data.errors);

                            return;
                        }

                        notify(error.response.data.message);
                    }
                },
                onApprove: () => {
                    this.confirmOrder(response.data.orderId, "paypal", response.data);
                },
                onError: () => {
                    this.deleteOrder(response.data.orderId);
                },
                onCancel: () => {
                    this.deleteOrder(response.data.orderId);
                },
            })
            .render("#paypal-button-container");
    },
});
