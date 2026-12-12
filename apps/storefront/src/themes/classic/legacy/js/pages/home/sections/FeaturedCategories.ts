import ProductTabsMixin, { Tab } from "../../../mixins/ProductTabsMixin";
import "../../../components/ProductCard";

Alpine.data("FeaturedCategories", (tabs: Tab[]): any => ({
    ...ProductTabsMixin(tabs),
    initialLoaded: false,

    init() {
        this.changeTab(0);

        this.$watch("loading", (loading: boolean) => {
            if (!loading) {
                this.initialLoaded = true;
            }
        });
    },

    url(tabIndex: number) {
        return `/storefront/featured-categories/${this.$root.dataset.section}/${tabIndex + 1}/products`;
    },

    selector() {
        return ".featured-category-products";
    },
}));
