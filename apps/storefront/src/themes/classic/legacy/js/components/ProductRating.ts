Alpine.data("ProductRating", ({ rating_percent, reviews }: { rating_percent: number | null; reviews?: unknown[] }): any => ({
    ratingPercent: rating_percent,
    reviewCount: reviews?.length,

    get hasReviewCount() {
        return this.reviewCount !== undefined;
    },
}));
