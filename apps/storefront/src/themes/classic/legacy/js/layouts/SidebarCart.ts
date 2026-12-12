import "../components/CartItem";

Alpine.data(
    "SidebarCart",
    ({ freeShippingMinAmount }: { freeShippingMinAmount: number | null }): any => ({
        // Ours: the goal is the cart's own (a free-delivery promotion's
        // threshold, which the pricing engine reports until it is reached);
        // reached, the cart's delivery is free and the bar says so.
        get freeShippingMinAmount() {
            const cart = this.$store.cart.cart;
            const goal = cart.mm?.freeDelivery;
            if (goal) return goal.threshold / 100;
            return cart.coupon?.free_shipping ? 0 : freeShippingMinAmount;
        },

        get cartIsEmpty() {
            return this.$store.cart.isEmpty;
        },

        get hasFreeShippingGoal() {
            return this.freeShippingMinAmount !== null;
        },

        get freeShippingRemaining() {
            const goal = this.$store.cart.cart.mm?.freeDelivery;
            if (goal) return goal.remaining / 100;
            return Math.max(this.freeShippingMinAmount - this.$store.cart.subTotal, 0);
        },

        get freeShippingProgress() {
            const goal = this.$store.cart.cart.mm?.freeDelivery;
            if (goal) return ((goal.threshold - goal.remaining) / goal.threshold) * 100;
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
