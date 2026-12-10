import "../../../components/ProductCard";
import type { ProductCardData } from "../../../types/models";

Alpine.data("DashboardWishlist", (): any => ({
    products: [] as ProductCardData[],

    init() {
        this.fetchProducts();
    },

    async fetchProducts() {
        try {
            const response = await axios.get("/account/wishlist/products");

            this.products = response.data.data;
        } catch (error) {
            if (axios.isAxiosError(error)) {
                notify(error.response?.data.message);
            }
        } finally {
            this.$el
                .querySelectorAll("[data-skeleton]")
                .forEach((skeleton: Element) => skeleton.remove());
        }
    },
}));
