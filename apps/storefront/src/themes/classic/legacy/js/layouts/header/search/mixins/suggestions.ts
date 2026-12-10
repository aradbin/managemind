import { localizedUrl } from "../../../../functions";
import type { HeaderSearchSuggestionProduct } from "../../../../types/models";
import type { HeaderSearchMixin } from "../types";

export default (): HeaderSearchMixin => ({
    showSuggestions: false,

    suggestions: {
    categories: [],
    products: [],
    remaining: 0,
},

    get shouldShowSuggestions() {
        if (!this.showSuggestions) {
            return false;
        }

        return this.hasAnySuggestion;
    },

    get moreResultsUrl() {
        if (this.form.category) {
            return localizedUrl(
                `/categories/${this.form.category}/products?query=${this.form.query}`
            );
        }

        return localizedUrl(`/products?query=${this.form.query}`);
    },

    get hasAnySuggestion() {
        return this.suggestions.products.length !== 0;
    },

    get hasAnyCategorySuggestion() {
        return this.suggestions.categories.length !== 0;
    },

    async fetchSuggestions() {
        if (this.form.query === "") return;

        const { data } = await axios.get(`/suggestions`, {
            params: this.form,
        });

        this.clearActiveSuggestion();
        this.resetSuggestionScrollBar();
        this.suggestions.categories = data.categories;
        this.suggestions.products = data.products;
        this.suggestions.remaining = data.remaining;
    },

    search() {
        if (!this.form.query) {
            return;
        }

        if (this.activeSuggestion) {
            window.location.href = this.activeSuggestion.url;
            this.hideSuggestions();

            return;
        }

        window.location.href = this.moreResultsUrl;
    },

    showExistingSuggestions() {
        this.showSuggestions = true;
    },

    clearSuggestions() {
        this.suggestions.categories = [];
        this.suggestions.products = [];
    },

    hideSuggestions() {
        this.showSuggestions = false;
        this.clearActiveSuggestion();
    },

    hasBaseImage(product: HeaderSearchSuggestionProduct) {
        return product.base_image.length !== 0;
    },

    baseImage(product: HeaderSearchSuggestionProduct) {
        return product.base_image.path;
    },
});
