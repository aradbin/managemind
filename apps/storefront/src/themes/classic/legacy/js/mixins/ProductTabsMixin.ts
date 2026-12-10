export type Tab = string | { name: string };

export default function (tabs: Tab[]): any {
    return {
        tabs,
        activeTab: null,
        loading: false,
        products: [],

        get hasAnyProduct() {
            return this.products.length;
        },

        tab(index: number) {
            return this.tabs[index].name || this.tabs[index];
        },

        async changeTab(index: number) {
            if (
                this.activeTab === this.tab(index) ||
                this.tab(index) === undefined
            ) {
                return;
            }

            this.activeTab = this.tab(index);
            this.fetchProducts(index);
        },

        classes(index) {
            return {
                active: this.activeTab === this.tab(index) && !this.loading,
                loading: this.activeTab === this.tab(index) && this.loading,
            };
        },

        hideSkeletons() {
            const skeletons = this.$root.querySelectorAll(
                `${this.selector()} [data-skeleton]`
            );

            skeletons.forEach((skeleton) => skeleton.remove());
        },

        async fetchProducts(tabIndex = 0) {
            this.loading = true;

            try {
                const response = await axios.get(this.url(tabIndex));

                this.products = response.data;
            } catch {
                // handle error
            } finally {
                this.loading = false;
                this.hideSkeletons();
            }
        },
    };
}
