import "./ProductCard";

Alpine.data("LandscapeProducts", ({ url, watchState }: { url: string; watchState?: string }): any => ({
    products: [],

    init() {
        this.fetchProducts();

        if (watchState) {
            this.$watch(watchState, (newValue) => {
                if (newValue) {
                    this.products = [];
                    this.$refs.landscapeProductsWrap.remove();
                }
            });
        }
    },

    hideLandscapeProductsSkeleton() {
        const skeletons = document.querySelectorAll(
            ".landscape-products [data-skeleton]"
        );

        skeletons.forEach((skeleton) => skeleton.remove());
    },

    async fetchProducts() {
        try {
            const response = await axios.get(url);

            this.products = response.data;
        } catch (error) {
            if (axios.isAxiosError(error)) {
                notify(error.response?.data.message);
            }
        } finally {
            this.hideLandscapeProductsSkeleton();
        }
    },
}));
