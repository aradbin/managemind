import EmblaCarousel, { type EmblaCarouselType } from "embla-carousel";
import Autoplay from "embla-carousel-autoplay";

const MS_PER_DURATION = 40;
const MIN_DURATION = 20;

function clamp(value: number) {
    return Math.min(Math.max(value, -1), 1);
}

Alpine.data(
    "Hero",
    ({
        speed,
        autoplay,
        autoplaySpeed,
    }: {
        speed: number;
        autoplay: boolean;
        autoplaySpeed: number;
    }): any => {
        let slider: EmblaCarouselType;

        return {
            selected: 0,

            init() {
                slider = EmblaCarousel(
                    this.$refs.viewport,
                    {
                        loop: true,
                        direction: document.documentElement.dir === "rtl" ? "rtl" : "ltr",
                        duration: Math.max(speed / MS_PER_DURATION, MIN_DURATION),
                    },
                    autoplay
                        ? [
                              Autoplay({
                                  delay: autoplaySpeed,
                                  stopOnInteraction: false,
                                  stopOnMouseEnter: true,
                              }),
                          ]
                        : []
                );

                slider
                    .on("init", () => this.syncState())
                    .on("reInit", () => this.syncState())
                    .on("select", () => this.syncState())
                    .on("scroll", () => this.updateSlideProgress())
                    .on("reInit", () => this.updateSlideProgress());
            },

            syncState() {
                this.selected = slider.selectedScrollSnap();
            },

            updateSlideProgress() {
                const scrollProgress = slider.scrollProgress();
                const snaps = slider.scrollSnapList();
                const { loopPoints } = slider.internalEngine().slideLooper;

                slider.slideNodes().forEach((slide, index) => {
                    let distance = scrollProgress - snaps[index];
                    const loopPoint = loopPoints.find((point) => point.index === index && point.target() !== 0);

                    if (loopPoint) {
                        distance += loopPoint.target() < 0 ? 1 : -1;
                    }

                    const progress = clamp(distance * snaps.length);

                    slide.style.setProperty("--slide-progress", progress.toFixed(3));
                    slide.style.setProperty("--slide-distance", Math.abs(progress).toFixed(3));
                });
            },

            scrollPrev() {
                slider.scrollPrev();
            },

            scrollNext() {
                slider.scrollNext();
            },

            scrollTo(index: number) {
                slider.scrollTo(index);
            },
        };
    }
);
