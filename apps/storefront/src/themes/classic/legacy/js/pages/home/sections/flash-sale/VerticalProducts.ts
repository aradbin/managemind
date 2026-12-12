import { chunk } from "lodash-es";
import "../../../../components/ProductCard";

Alpine.data("VerticalProducts", (columnNumber: number): any => ({
    chunk,
    products: [],

    get hasAnyProduct() {
        return this.products.length !== 0;
    },

    init() {
        this.fetchProducts();
    },

    async fetchProducts() {
        const response = await axios.get(
            `/storefront/vertical-products/${columnNumber}`
        );

        this.products = response.data;
    },
}));
