import ProductMixin from "../mixins/ProductMixin";
import "./ProductRating";
import type { ProductCardData } from "../types/models";

Alpine.data("ProductCard", (product: ProductCardData): any => ({
    ...ProductMixin(product),

    get inWishlist() {
        return this.$store.wishlist.inWishlist(this.product.id);
    },

    get inCompareList() {
        return this.$store.compare.inCompareList(this.product.id);
    },
}));
