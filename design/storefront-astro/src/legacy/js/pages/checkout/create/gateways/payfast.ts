import type { CheckoutPart } from "../types";

export default (): CheckoutPart => ({
    payFastFormFields: {},

    confirmPayFastPayment(payFastOrder: { formFields: Record<string, string> }) {
        this.payFastFormFields = payFastOrder.formFields;

        this.$nextTick(() => {
            this.$refs.payFastForm.submit();
        });
    },
});
