import type { ProductShowMixin } from "../types";

export default (): ProductShowMixin => ({
    activeTab: "description",

    showDescriptionContent: false,

    showMore: false,

    setDescriptionContentHeight() {
        this.$nextTick(() => {
            this.showMore =
                this.$refs.descriptionContent.clientHeight >= 400
                    ? true
                    : false;
        });
    },

    toggleDescriptionContent() {
        this.showDescriptionContent = !this.showDescriptionContent;
    },
});
