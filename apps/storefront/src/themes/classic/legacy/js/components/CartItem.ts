import type { CartItem as CartItemData, Option } from "../types/models";
import { localizedUrl } from "../functions";

Alpine.data("CartItem", (cartItem: CartItemData): any => ({
    controller: null,
    removing: false,
    product: cartItem.product,
    item: cartItem.variant || cartItem.product,
    qty: cartItem.qty,

    get productName() {
        return this.product.name;
    },

    get productUrl() {
        let url = localizedUrl(`/products/${this.product.slug}`);

        if (this.hasAnyVariant) {
            url += `?variant=${this.item.uid}`;
        }

        return url;
    },

    get unitPrice() {
        return cartItem.unitPrice.inCurrentCurrency.amount;
    },

    get hasAnyVariation() {
        return Object.keys(cartItem.variations).length !== 0;
    },

    get hasAnyOption() {
        return Object.keys(cartItem.options).length !== 0;
    },

    get hasAnyVariant() {
        return this.product.variant !== null;
    },

    get hasAnyMedia() {
        return this.item.media.length !== 0;
    },

    get hasBaseImage() {
        if (this.hasAnyVariant) {
            return this.item.base_image.length !== 0 ||
                this.product.base_image.length !== 0
                ? true
                : false;
        }

        return this.item.base_image.length !== 0;
    },

    get baseImage() {
        return this.item.base_image.path || this.product.base_image.path;
    },

    get currentCartItem(): CartItemData {
        return this.$store.cart.items[cartItem.id] ?? cartItem;
    },

    get quantity() {
        return this.currentCartItem.qty;
    },

    get maxQuantity() {
        const { item } = this.currentCartItem;

        return item.is_in_stock && item.does_manage_stock ? item.qty : null;
    },

    get isQtyDecreaseDisabled() {
        return this.quantity <= 1;
    },

    get isQtyIncreaseDisabled() {
        return (
            this.maxQuantity !== null &&
            this.quantity >= (this.currentCartItem.item.qty ?? 0)
        );
    },

    get isQtyDisabled() {
        return false;
    },

    lineTotal(qty: number) {
        return qty * cartItem.unitPrice.inCurrentCurrency.amount;
    },

    optionValues(option: Option) {
        const values: string[] = [];

        for (const value of option.values) {
            values.push(value.label);
        }

        return values.join(", ");
    },

    exceedsMaxStock({ item, qty }: CartItemData) {
        return item.does_manage_stock && (item.qty ?? 0) < qty;
    },

    changeQuantity(qty: number) {
        const currentCartItem = this.currentCartItem;

        if (isNaN(qty) || qty < 1) {
            this.updateCart(1);

            return;
        }

        currentCartItem.qty = qty;

        if (this.exceedsMaxStock(currentCartItem)) {
            this.updateCart(currentCartItem.item.qty ?? 1);

            return;
        }

        this.updateCart(qty);
    },

    updateQuantity(qty: number) {
        const currentCartItem = this.currentCartItem;

        if (isNaN(qty) || qty < 1) {
            currentCartItem.qty = 1;

            return;
        }

        currentCartItem.qty = qty;

        if (this.exceedsMaxStock(currentCartItem)) {
            currentCartItem.qty = currentCartItem.item.qty ?? 1;
            this.updateCart(currentCartItem.qty);

            return;
        }

        this.updateCart(qty);
    },

    async updateCart(qty: number) {
        if (this.controller) {
            this.controller.abort();
        }

        this.controller = new AbortController();

        try {
            const { data } = await axios.put(
                `/cart/items/${cartItem.id}`,
                {
                    quantity: qty || 1,
                },
                {
                    signal: this.controller.signal,
                }
            );

            this.qty = data.items[cartItem.id].qty;
            this.$store.cart.updateCart(data);
        } catch (error) {
            if (!axios.isCancel(error)) {
                this.$store.cart.updateCartItemQty({
                    id: cartItem.id,
                    qty: this.qty,
                });

                notify(trans("storefront::storefront.something_went_wrong"));
            }
        }
    },

    async removeCartItem() {
        if (this.removing) return;

        this.removing = true;

        await this.animateRemoval();

        this.$store.cart.removeCartItem(cartItem.id);

        axios.delete(`/cart/items/${cartItem.id}`).then((response) => {
            this.$store.cart.updateCart(response.data);
        });
    },

    async animateRemoval() {
        const el = this.$root as HTMLElement;

        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        el.style.pointerEvents = "none";

        await el.animate(
            { opacity: 0, translate: `${document.dir === "rtl" ? -24 : 24}px` },
            { duration: 200, easing: "ease-in", fill: "forwards" }
        ).finished;

        if (el.tagName === "TR") return;

        el.style.overflow = "hidden";

        await el.animate(
            { height: 0, paddingBlock: 0, borderTopWidth: 0 },
            { duration: 240, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" }
        ).finished;
    },
}));
