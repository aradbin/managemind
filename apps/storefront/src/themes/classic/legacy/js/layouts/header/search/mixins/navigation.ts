import type { HeaderSearchMixin, Suggestion } from "../types";

export default (): HeaderSearchMixin => ({
    activeSuggestion: null,

    get allSuggestions() {
        return [
            ...this.suggestions.categories,
            ...this.suggestions.products,
        ];
    },

    get firstSuggestion() {
        return this.allSuggestions[0];
    },

    get lastSuggestion() {
        return this.allSuggestions[this.allSuggestions.length - 1];
    },

    isActiveSuggestion(suggestion: Suggestion) {
        if (!this.activeSuggestion) {
            return false;
        }

        return this.activeSuggestion.slug === suggestion.slug;
    },

    changeActiveSuggestion(suggestion: Suggestion) {
        this.activeSuggestion = suggestion;
    },

    clearActiveSuggestion() {
        this.activeSuggestion = null;
    },

    nextSuggestion() {
        if (!this.hasAnySuggestion) {
            return;
        }

        this.activeSuggestion =
            this.allSuggestions[this.nextSuggestionIndex()];

        if (!this.activeSuggestion) {
            this.activeSuggestion = this.firstSuggestion;
        }

        this.adjustSuggestionScrollBar();
    },

    prevSuggestion() {
        if (!this.hasAnySuggestion) {
            return;
        }

        if (this.prevSuggestionIndex() === -1) {
            this.clearActiveSuggestion();

            return;
        }

        this.activeSuggestion =
            this.allSuggestions[this.prevSuggestionIndex()];

        if (!this.activeSuggestion) {
            this.activeSuggestion = this.lastSuggestion;
        }

        this.adjustSuggestionScrollBar();
    },

    nextSuggestionIndex() {
        return this.currentSuggestionIndex() + 1;
    },

    prevSuggestionIndex() {
        return this.currentSuggestionIndex() - 1;
    },

    currentSuggestionIndex() {
        return this.allSuggestions.indexOf(this.activeSuggestion);
    },

    adjustSuggestionScrollBar() {
        const element = (this.$refs.searchSuggestionsInner as HTMLElement | undefined)?.querySelector<HTMLElement>(
            `li[data-slug='${this.activeSuggestion.slug}']`
        );

        if (element) {
            this.$refs.searchSuggestionsInner.scrollTop =
                element.offsetTop - 200;
        }
    },

    resetSuggestionScrollBar() {
        if (this.$refs.searchSuggestionsInner !== undefined) {
            this.$refs.searchSuggestionsInner.scrollTop = 0;
        }
    },
});
