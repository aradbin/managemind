import EmblaCarousel, { type EmblaCarouselType } from "embla-carousel";
import Autoplay from "embla-carousel-autoplay";

Alpine.data(
    "Carousel",
    ({
        autoplay,
        loop = true,
        pauseOnHover,
        pagination,
    }: {
        autoplay?: number;
        loop?: boolean;
        pauseOnHover?: boolean;
        pagination?: boolean | string;
    } = {}): any => {
        let carousel: EmblaCarouselType;

        return {
            selected: 0,
            snapCount: 0,
            canScrollPrev: false,
            canScrollNext: false,

            init() {
                carousel = EmblaCarousel(
                    this.$refs.viewport,
                    {
                        align: "start",
                        loop,
                        direction: document.documentElement.dir === "rtl" ? "rtl" : "ltr",
                        slides: ":scope > :not(template, [data-skeleton])",
                        slidesToScroll: pagination === true ? "auto" : 1,
                        breakpoints:
                            typeof pagination === "string"
                                ? { [pagination]: { slidesToScroll: "auto" } }
                                : {},
                    },
                    autoplay
                        ? [
                              Autoplay({
                                  delay: autoplay,
                                  stopOnInteraction: false,
                                  stopOnMouseEnter: pauseOnHover,
                              }),
                          ]
                        : []
                );

                carousel
                    .on("init", () => this.syncState())
                    .on("reInit", () => this.syncState())
                    .on("select", () => this.syncState())
                    .on("slidesChanged", () => carousel.scrollTo(0, true));
            },

            destroy() {
                carousel.destroy();
            },

            syncState() {
                this.selected = carousel.selectedScrollSnap();
                this.snapCount = carousel.scrollSnapList().length;
                this.canScrollPrev = carousel.canScrollPrev();
                this.canScrollNext = carousel.canScrollNext();
            },

            scrollPrev() {
                carousel.scrollPrev();
            },

            scrollNext() {
                carousel.scrollNext();
            },

            scrollTo(index: number) {
                carousel.scrollTo(index);
            },
        };
    }
);
