import type { CheckoutPart } from "../types";

export default (): CheckoutPart => ({
    authorizeNetToken: null,

    confirmAuthorizeNetPayment({ token }: { token: string }) {
        this.authorizeNetToken = token;

        this.$nextTick(() => {
            this.$refs.authorizeNetForm.submit();
            this.authorizeNetToken = null;
        });
    },
});
