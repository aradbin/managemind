import type { ProductShowMixin, ProductProps } from "../types";

export default ({ reviewCount, avgRating }: ProductProps): ProductShowMixin => ({
    fetchingReviews: false,

    reviews: {},

    reviewCount,

    avgRating,

    addingNewReview: false,

    reviewForm: {},

    currentPage: 1,

    get totalReviews() {
        if (!this.reviews.total) {
            return this.reviewCount;
        }

        return this.reviews.total;
    },

    get ratingPercent() {
        return (this.avgRating / 5) * 100;
    },

    get emptyReviews() {
        return this.totalReviews === 0;
    },

    get totalPage() {
        return Math.ceil(this.reviews.total / 5);
    },

    async fetchReviews() {
        this.fetchingReviews = true;

        try {
            const response = await axios.get(
                `/products/${this.product.id}/reviews?page=${this.currentPage}`
            );

            this.reviews = response.data;
        } catch (error) {
            if (axios.isAxiosError(error)) {
                notify(error.response?.data.message);
            }
        } finally {
            this.fetchingReviews = false;
        }
    },

    addNewReview(form: HTMLFormElement) {
        this.addingNewReview = true;

        axios
            .post(`/products/${this.product.id}/reviews`, {
                ...Object.fromEntries(new FormData(form)),
                ...this.reviewForm,
            })
            .then((response) => {
                this.reviewForm = {};
                this.reviews.total++;
                this.reviews.data.unshift(response.data);
                notify(trans("storefront::product.review_submitted"));
                this.errors.reset();
            })
            .catch(({ response }) => {
                if (response.status === 422) {
                    this.errors.record(response.data.errors);

                    return;
                }

                notify(response.data.message);
            })
            .finally(() => {
                this.addingNewReview = false;

                if (window.grecaptcha) {
                    grecaptcha.reset();
                }
            });
    },

    changePage(page: number) {
        this.currentPage = page;
        this.fetchReviews();
    },
});
