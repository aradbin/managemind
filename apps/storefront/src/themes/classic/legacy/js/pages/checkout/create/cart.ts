import type { CheckoutPart } from "./types";

export default (): CheckoutPart => ({
    applyingCoupon: false,
    couponCode: null,
    couponError: null,

    get cartFetched() {
        return this.$store.cart.fetched;
    },

    get cart() {
        return this.$store.cart.cart;
    },

    get hasShippingMethod() {
        return Object.keys(this.cart.availableShippingMethods).length !== 0;
    },

    get hasFreeShipping() {
        return this.cart.coupon?.free_shipping ?? false;
    },

    get firstShippingMethod() {
        return Object.keys(this.cart.availableShippingMethods)[0];
    },

    hideSkeleton() {
        const selectors = [
            ".cart-items-skeleton",
            ".shipping-methods-skeleton",
            ".payment-methods-skeleton",
            ".order-summary-total-skeleton",
        ];

        selectors.forEach((selector) => {
            document.querySelector(selector)?.remove();
        });
    },

    changeShippingMethod(shippingMethodName: string) {
        this.form.shipping_method = shippingMethodName;
    },

    async updateShippingMethod(shippingMethodName: string) {
        if (!shippingMethodName) {
            return;
        }

        this.changeShippingMethod(shippingMethodName);

        try {
            const response = await axios.post("/cart/shipping-method", {
                shipping_method: shippingMethodName,
            });

            this.$store.cart.updateCart(response.data);
        } catch (error) {
            if (axios.isAxiosError(error)) {
                notify(error.response?.data.message);
            }
        }
    },

    async addTaxes() {
        try {
            const response = await axios.post("/cart/taxes", this.form);

            this.$store.cart.updateCart(response.data);
        } catch (error) {
            if (axios.isAxiosError(error)) {
                notify(error.response?.data.message);
            }
        }
    },

    applyCoupon() {
        if (!this.couponCode) {
            return;
        }

        this.applyingCoupon = true;

        axios
            .post("/cart/coupon", { coupon: this.couponCode })
            .then((response) => {
                this.couponCode = null;
                this.couponError = null;
                this.$store.cart.updateCart(response.data);
            })
            .catch((error) => {
                this.couponError = error.response.data.message;
            })
            .finally(() => {
                this.applyingCoupon = false;
            });
    },

    removeCoupon() {
        axios
            .delete("/cart/coupon")
            .then(() => {
                this.updateShippingMethod(this.form.shipping_method);
            })
            .catch((error) => {
                notify(error.response.data.message);
            });
    },
});
