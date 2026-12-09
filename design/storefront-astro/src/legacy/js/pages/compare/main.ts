import "../../components/ProductCard";
import "../../components/ProductRating";
import "../../components/LandscapeProducts";
import type { ProductCardData, ProductAttribute } from "../../types/models";

Alpine.data("Compare", (): any => ({
    get hasAnyProduct() {
        return Object.keys(this.$store.compare.products).length !== 0;
    },

    init() {
        this.$store.compare.fetchCompareProducts();

        Alpine.watch(
            () => Alpine.store("compare").fetchedCompareProducts,
            (newValue) => {
                if (newValue) {
                    this.hideSkeleton();
                }
            }
        );
    },

    hideSkeleton() {
        document.querySelector(".compare-skeleton")?.remove();
    },

    badgeClass(product: ProductCardData) {
        if (product.is_in_stock) {
            return "badge-success";
        }

        return "badge-danger";
    },

    hasAttribute(product: ProductCardData, attribute: ProductAttribute) {
        for (const productAttribute of product.attributes) {
            if (productAttribute.name === attribute.name) {
                return true;
            }
        }
    },

    attributeValues(product: ProductCardData, attribute: ProductAttribute) {
        for (const productAttribute of product.attributes) {
            if (productAttribute.name === attribute.name) {
                return productAttribute.values
                    .map((productAttributeValue) => {
                        return productAttributeValue.value;
                    })
                    .join(", ");
            }
        }
    },

    removeItem() {
        this.$store.compare.removeFromCompareList(this.product.id);
    },
}));
