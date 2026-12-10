import type { CartResponse, CartItem, CartTax, Money } from "../types/models";

const zeroMoney: Money = {
    amount: 0,
    formatted: "",
    currency: "",
    inCurrentCurrency: { amount: 0, formatted: "", currency: "" },
};

Alpine.store("cart", {
    cart: {
        items: {},
        availableShippingMethods: {},
        coupon: {},
        quantity: 0,
        shippingCost: zeroMoney,
        shippingMethodName: null,
        subTotal: zeroMoney,
        taxes: [],
        total: zeroMoney,
    } as CartResponse,
    loading: false,
    fetching: false,
    fetched: false,

    get items() {
        return this.cart.items;
    },

    get quantity() {
        return this.fetched
            ? Object.values(this.items).length
            : FleetCart.cartQuantity;
    },

    get isEmpty() {
        return Object.keys(this.cart.items).length === 0;
    },

    get shippingCost() {
        return this.cart.shippingCost?.inCurrentCurrency?.amount || 0;
    },

    get taxTotal() {
        return this.cart.taxes.reduce((accumulator: number, tax: CartTax) => {
            return accumulator + tax.amount.inCurrentCurrency.amount;
        }, 0);
    },

    get subTotal() {
        return Object.values<CartItem>(this.items).reduce((accumulator: number, cartItem: CartItem) => {
            return (
                accumulator +
                cartItem.qty * cartItem.unitPrice.inCurrentCurrency.amount
            );
        }, 0);
    },

    get total() {
        return (
            this.subTotal - this.couponValue + this.taxTotal + this.shippingCost
        );
    },

    get hasCoupon() {
        return Boolean(this.cart.coupon.code);
    },

    get couponValue() {
        return this.cart.coupon?.value?.inCurrentCurrency?.amount ?? 0;
    },

    init() {
        this.fetchingCart();
    },

    async fetchingCart() {
        try {
            this.fetching = true;

            const { data } = await axios.get("/cart/items");

            this.cart = data;
        } catch {
            // Handle error
        } finally {
            this.fetching = false;
            this.fetched = true;
        }
    },

    updateCart(cart: CartResponse) {
        this.cart = { ...cart };
        this.setCoupon(cart);
    },

    updateCartItemQty({ id, qty }: { id: string; qty: number }) {
        this.cart.items[id].qty = qty;
    },

    removeCartItem(id: string) {
        delete this.cart.items[id];
    },

    clearCart() {
        this.cart.items = {};
    },

    setCoupon(cart: CartResponse) {
        if (cart.coupon.code) {
            this.cart.coupon = cart.coupon;
        }
    },
});
