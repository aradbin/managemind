import { debounce } from "lodash-es";
import { compose } from "../../../functions";
import type { HeaderSearchCategory } from "../../../types/models";
import navigation from "./mixins/navigation";
import suggestions from "./mixins/suggestions";
import type { HeaderSearchMixin, SearchProps } from "./types";

Alpine.data(
    "HeaderSearch",
    ({ categories, initialQuery, initialCategory }: SearchProps): any =>
        compose(
            <HeaderSearchMixin>{
                categories,
                initialQuery,
                initialCategory,
                skeleton: true,
                showMiniSearch: false,
                form: {
                    query: initialQuery,
                    category: initialCategory,
                },

            init() {
                this.hideSkeleton();

                this.$watch(
                    "form.query",
                    debounce((newQuery) => {
                        if (newQuery === "") {
                            this.clearSuggestions();
                        } else {
                            this.showSuggestions = true;
                            this.fetchSuggestions();
                        }
                    }, 300)
                );

                this.$watch("showMiniSearch", (newValue) => {
                    if (newValue) {
                        this.$refs.miniSearchInput.focus();

                        return;
                    }

                    this.hideSuggestions();
                });

                this.fetchSuggestions();
            },

            hideSkeleton() {
                setTimeout(() => {
                    this.skeleton = false;
                }, 100);
            },

            getCategoryNameBySlug(slug: string) {
                return (
                    this.categories.find((category: HeaderSearchCategory) => category.slug === slug)
                        ?.name || ""
                );
            },

            changeCategory(category = "") {
                this.form.category = category;
                this.fetchSuggestions();
            },
            },
            suggestions(),
            navigation()
        )
);
