import "../components/CartItem";

Alpine.data(
    "SidebarCart",
    ({ freeShippingMinAmount }: { freeShippingMinAmount: number | null }): any => ({
        freeShippingMinAmount,

        get cartIsEmpty() {
            return this.$store.cart.isEmpty;
        },

        get hasFreeShippingGoal() {
            return this.freeShippingMinAmount !== null;
        },

        get freeShippingRemaining() {
            return Math.max(this.freeShippingMinAmount - this.$store.cart.subTotal, 0);
        },

        get freeShippingProgress() {
            return Math.min((this.$store.cart.subTotal / this.freeShippingMinAmount) * 100, 100);
        },

        clearCart() {
            this.$store.cart.clearCart();

            axios
                .delete("/cart/clear")
                .then(({ data }) => {
                    this.$store.cart.updateCart(data);
                })
                .catch((error) => {
                    notify(error.response.data.message);
                });
        },
    })
);
