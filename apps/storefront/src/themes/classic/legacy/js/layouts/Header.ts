import "./header/search";

Alpine.data("Header", (): any => ({
    stickyHeight: 0,

    get isStickyHeader() {
        return this.stickyHeight > 0;
    },

    init() {
        this.updateSticky();

        window.addEventListener("scroll", () => this.updateSticky(), { passive: true });
        window.addEventListener("resize", () => this.updateSticky());
    },

    updateSticky() {
        const header = this.$refs.header;
        const wideEnough = window.matchMedia("(min-width: 992px)").matches;
        const shouldStick = wideEnough && window.scrollY > header.offsetTop + header.offsetHeight;
        const height = shouldStick ? header.offsetHeight : 0;

        header.style.paddingTop = `${height}px`;
        this.stickyHeight = height;
    },
}));
