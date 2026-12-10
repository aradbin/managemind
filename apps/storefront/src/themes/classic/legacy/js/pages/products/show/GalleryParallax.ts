Alpine.data("GalleryParallax", (): any => ({
    init() {
        this.update();
    },

    update() {
        const progress = Math.min(window.scrollY / (this.$el.offsetHeight || 1), 1);

        this.$el.style.setProperty("--p", progress.toFixed(3));
    },
}));
