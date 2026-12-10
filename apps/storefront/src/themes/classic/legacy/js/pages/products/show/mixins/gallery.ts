import EmblaCarousel, { type EmblaCarouselType, type EmblaOptionsType } from "embla-carousel";
import Drift from "drift-zoom";
import GLightbox from "glightbox";
import type { ProductShowMixin } from "../types";

let galleryPreviewSlider: EmblaCarouselType;
let galleryThumbnailSlider: EmblaCarouselType;
let galleryPreviewLightbox: ReturnType<typeof GLightbox>;
const galleryPreviewZoomInstances: { destroy(): void }[] = [];

function createSlider(viewport: HTMLElement, options: EmblaOptionsType, onChange: () => void) {
    const slider = EmblaCarousel(viewport, {
        direction: document.documentElement.dir === "rtl" ? "rtl" : "ltr",
        ...options,
    });

    slider.on("init", onChange).on("reInit", onChange).on("select", onChange);

    return slider;
}

export default (): ProductShowMixin => ({
    gallerySelected: 0,
    gallerySlideCount: 0,
    galleryCanScrollPrev: false,
    galleryCanScrollNext: false,
    galleryThumbnailsScrollable: false,
    galleryThumbnailsCanScrollPrev: false,
    galleryThumbnailsCanScrollNext: false,

    get hasAnyMedia() {
        return this.item.media.length !== 0;
    },

    initGallery() {
        galleryPreviewSlider = this.initGalleryPreviewSlider();
        galleryThumbnailSlider = this.initGalleryThumbnailSlider();
        galleryPreviewLightbox = this.initGalleryPreviewLightbox();
    },

    initGalleryPreviewSlider() {
        return createSlider(
            this.$root.querySelector("[data-gallery-preview]"),
            { watchDrag: this.isMobileDevice() },
            () => this.syncGalleryPreviewState()
        );
    },

    initGalleryThumbnailSlider() {
        return createSlider(
            this.$root.querySelector("[data-gallery-thumbnails]"),
            {},
            () => this.syncGalleryThumbnailsState()
        );
    },

    syncGalleryPreviewState() {
        this.gallerySelected = galleryPreviewSlider.selectedScrollSnap();
        this.gallerySlideCount = galleryPreviewSlider.slideNodes().length;
        this.galleryCanScrollPrev = galleryPreviewSlider.canScrollPrev();
        this.galleryCanScrollNext = galleryPreviewSlider.canScrollNext();

        galleryThumbnailSlider.scrollTo(this.gallerySelected);
        galleryThumbnailSlider.slideNodes().forEach((slide, index) => {
            slide.toggleAttribute("data-active", index === this.gallerySelected);
        });
    },

    syncGalleryThumbnailsState() {
        this.galleryThumbnailsScrollable = galleryThumbnailSlider.scrollSnapList().length > 1;
        this.galleryThumbnailsCanScrollPrev = galleryThumbnailSlider.canScrollPrev();
        this.galleryThumbnailsCanScrollNext = galleryThumbnailSlider.canScrollNext();
    },

    scrollGalleryPrev() {
        galleryPreviewSlider.scrollPrev();
    },

    scrollGalleryNext() {
        galleryPreviewSlider.scrollNext();
    },

    scrollGalleryThumbnailsPrev() {
        galleryThumbnailSlider.scrollPrev();
    },

    scrollGalleryThumbnailsNext() {
        galleryThumbnailSlider.scrollNext();
    },

    selectGallerySlide(slide: HTMLElement) {
        galleryPreviewSlider.scrollTo(galleryThumbnailSlider.slideNodes().indexOf(slide));
    },

    updateGallerySlider() {
        this.removeAllGallerySlides();

        if (this.product.media.length === 0 && !this.hasAnyMedia) {
            this.addGalleryEmptySlide();
        } else {
            this.addGallerySlides();
        }

        this.reInitGallerySliders();
        this.addGalleryEventListeners();
    },

    addGallerySlides() {
        [...this.item.media, ...this.product.media].forEach(({ path }, index) => {
            galleryPreviewSlider
                .containerNode()
                .append(this.createGallerySlide("galleryPreviewSlide", path));

            const thumbnailSlide = this.createGallerySlide("galleryThumbnailSlide", path);

            thumbnailSlide.querySelector("img")!.alt = `${this.productName} ${index + 1}`;

            galleryThumbnailSlider.containerNode().append(thumbnailSlide);
        });
    },

    addGalleryEmptySlide() {
        galleryPreviewSlider
            .containerNode()
            .append(this.createGallerySlide("galleryPreviewPlaceholderSlide"));

        galleryThumbnailSlider
            .containerNode()
            .append(this.createGallerySlide("galleryThumbnailPlaceholderSlide"));
    },

    removeAllGallerySlides() {
        galleryPreviewSlider.containerNode().replaceChildren();
        galleryThumbnailSlider.containerNode().replaceChildren();
    },

    reInitGallerySliders() {
        galleryThumbnailSlider.reInit();
        galleryPreviewSlider.reInit();
        galleryPreviewSlider.scrollTo(0, true);
        galleryThumbnailSlider.scrollTo(0, true);
    },

    addGalleryEventListeners() {
        this.$nextTick(() => {
            this.initGalleryPreviewZoom();
            galleryPreviewLightbox.reload();
        });
    },

    initGalleryPreviewZoom() {
        if (this.isMobileDevice()) {
            this.destroyGalleryPreviewZoomInstances();

            return;
        }

        this.initGalleryPreviewDesktopZoom();
    },

    initGalleryPreviewDesktopZoom() {
        this.destroyGalleryPreviewZoomInstances();

        [
            ...document.querySelectorAll(".gallery-preview-item > img"),
        ].forEach((el) => {
            galleryPreviewZoomInstances.push(
                new Drift(el, {
                    inlinePane: false,
                    hoverBoundingBox: true,
                    boundingBoxContainer: document.body,
                    paneContainer:
                        document.querySelector(".product-gallery"),
                })
            );
        });
    },

    destroyGalleryPreviewZoomInstances() {
        if (galleryPreviewZoomInstances.length !== 0) {
            galleryPreviewZoomInstances.forEach((instance) => {
                instance.destroy();
            });
        }
    },

    initGalleryPreviewLightbox() {
        return GLightbox({
            zoomable: true,
            preload: false,
        });
    },

    triggerGalleryPreviewLightbox(event: MouseEvent) {
        ((event.currentTarget as HTMLElement).nextElementSibling as HTMLElement).click();
    },

    createGallerySlide(ref: string, path?: string) {
        const template = this.$refs[ref] as HTMLTemplateElement;
        const slide = template.content.firstElementChild!.cloneNode(true) as HTMLElement;

        if (path) {
            slide.querySelectorAll("img").forEach((image) => {
                image.src = path;

                if (image.dataset.zoom !== undefined) {
                    image.dataset.zoom = path;
                }
            });

            slide.querySelector("a")?.setAttribute("href", path);
        }

        return slide;
    },
});
