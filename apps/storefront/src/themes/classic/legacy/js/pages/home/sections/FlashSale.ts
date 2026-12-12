import "./flash-sale/FlashSaleProductCard";
import "./flash-sale/VerticalProducts";

Alpine.data("FlashSale", (): any => ({
    products: [],

    get hasAnyProduct() {
        return this.products.length !== 0;
    },

    init() {
        this.fetchProducts();
    },

    async fetchProducts() {
        const response = await axios.get("storefront/flash-sale-products");

        this.products = response.data;
    },
}));
