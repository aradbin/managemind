import type { ProductShowMixin } from "../types";

export default (): ProductShowMixin => ({
    addingToCart: false,

    get isInStock() {
        return this.item.is_in_stock;
    },

    get isOutOfStock() {
        return this.item.is_out_of_stock;
    },

    get doesManageStock() {
        return this.item.does_manage_stock;
    },

    get isAddToCartDisabled() {
        return this.isActiveItem ? this.isOutOfStock : true;
    },

    get quantity() {
        return this.cartItemForm.quantity;
    },

    get isQtyDisabled() {
        return this.isAddToCartDisabled;
    },

    get maxQuantity() {
        return this.isInStock && this.doesManageStock
            ? this.item.qty
            : null;
    },

    get isQtyIncreaseDisabled() {
        return (
            this.isOutOfStock ||
            (this.maxQuantity !== null &&
                this.cartItemForm.quantity >= this.item.qty) ||
            !this.isActiveItem
        );
    },

    get isQtyDecreaseDisabled() {
        return (
            this.isOutOfStock ||
            this.cartItemForm.quantity <= 1 ||
            !this.isActiveItem
        );
    },

    updateQuantity(qty: number) {
        if (isNaN(qty) || qty < 1) {
            this.cartItemForm.quantity = 1;

            return;
        }

        this.cartItemForm.quantity = qty;

        if (this.exceedsMaxStock(qty)) {
            this.cartItemForm.quantity = this.item.qty;
        }
    },

    changeQuantity(qty: number) {
        this.updateQuantity(qty);
    },

    exceedsMaxStock(qty: number) {
        return this.doesManageStock && this.item.qty < qty;
    },

    reduceToMaxQuantity() {
        if (this.doesManageStock && this.cartItemForm.quantity > this.item.qty) {
            this.cartItemForm.quantity = this.item.qty || 1;
        }
    },

    addToCart() {
        if (this.isAddToCartDisabled) return;

        this.addingToCart = true;

        axios
            .post("/cart/items", {
                ...this.cartItemForm,
                ...(this.hasAnyVariant && { variant_id: this.item.id }),
            })
            .then((response) => {
                this.$store.cart.updateCart(response.data);
                this.$store.layout.openSidebarCart();
            })
            .catch(({ response }) => {
                if (response.status === 422) {
                    this.errors.record(response.data.errors);
                }

                notify(response.data.message);
            })
            .finally(() => {
                this.addingToCart = false;
            });
    },
});
