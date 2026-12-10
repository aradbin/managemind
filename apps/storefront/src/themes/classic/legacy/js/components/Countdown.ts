const pad = (value: number) => String(value).padStart(2, "0");

Alpine.data(
    "Countdown",
    (end: () => string | Date | null | undefined): any => ({
        date: { days: "00", hours: "00", minutes: "00", seconds: "00" },
        ended: true,
        timer: 0,

        init() {
            this.update();
            this.timer = window.setInterval(() => this.update(), 1000);
        },

        destroy() {
            window.clearInterval(this.timer);
        },

        update() {
            const time = Math.max(new Date(end() as string).getTime() - Date.now(), 0) || 0;

            this.ended = time === 0;
            
            this.date = {
                days: pad(Math.floor(time / 86_400_000)),
                hours: pad(Math.floor(time / 3_600_000) % 24),
                minutes: pad(Math.floor(time / 60_000) % 60),
                seconds: pad(Math.floor(time / 1000) % 60),
            };
        },
    })
);
