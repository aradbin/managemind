import { createSharedPoll, type SharedPoll } from "@modules/Core/resources/js/sharedPoll";

const POLL_INTERVAL_MS = 30_000;

export interface CustomerNotification {
    id: string;
    message: string;
    url: string | null;
    // False when the referenced order has been deleted since.
    available: boolean;
    unavailable_message: string | null;
    read: boolean;
    time: string;
}

interface PollResponse {
    unread_count: number;
    data: CustomerNotification[];
}

// Created lazily: guests never poll, so they never touch storage either.
let poll: SharedPoll<PollResponse> | null = null;

Alpine.store("notification", {
    unreadCount: 0,
    items: [] as CustomerNotification[],
    open: false,
    timer: null as number | null,

    init() {
        // Guests have no notifications: never poll for them.
        if (!FleetCart.loggedIn) {
            return;
        }

        poll = createSharedPoll<PollResponse>({
            name: "storefront-notifications",
            userId: FleetCart.userId,
            locale: FleetCart.locale,
            intervalMs: POLL_INTERVAL_MS,
            fetcher: async () => (await axios.get("/account/notifications/poll")).data,
        });

        // Show what another tab already fetched without waiting for a request.
        const cached = poll.peek();

        if (cached) {
            this.apply(cached);
        }

        // Results fetched (or read changes made) in other tabs.
        poll.subscribe((data) => this.apply(data));

        // Polling only runs while the tab is visible: hidden tabs stay silent
        // and catch up from the shared cache when shown again.
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) {
                this.stopPolling();

                return;
            }

            this.fetchNotifications();
            this.startPolling();
        });

        // A page restored from the back/forward cache keeps the old timer state.
        window.addEventListener("pageshow", (event) => {
            if (event.persisted && !document.hidden) {
                this.fetchNotifications();
                this.startPolling();
            }
        });

        window.addEventListener("pagehide", () => this.stopPolling());

        // Let the page and its own requests finish before the first poll.
        afterPageLoad(() => {
            if (!document.hidden) {
                this.fetchNotifications();
                this.startPolling();
            }
        });
    },

    apply(data: PollResponse) {
        this.unreadCount = data.unread_count;
        this.items = data.data;
    },

    startPolling() {
        if (this.timer === null) {
            this.timer = window.setInterval(() => this.fetchNotifications(), POLL_INTERVAL_MS);
        }
    },

    stopPolling() {
        if (this.timer !== null) {
            window.clearInterval(this.timer);
            this.timer = null;
        }
    },

    async fetchNotifications(force = false) {
        if (poll === null) {
            return;
        }

        try {
            this.apply(await poll.get(force));
        } catch {
            // Silent: the next poll will retry.
        }
    },

    toggle() {
        this.open = !this.open;
    },

    close() {
        this.open = false;
    },

    async markAsRead(item: Pick<CustomerNotification, "id" | "read">) {
        if (item.read) {
            return;
        }

        item.read = true;
        this.unreadCount = Math.max(0, this.unreadCount - 1);

        try {
            await axios.post(`/account/notifications/${item.id}/read`);
        } catch {
            // Fall through: the refresh below restores the real state.
        }

        // Sync the real state and push it to the other tabs.
        this.fetchNotifications(true);
    },

    async markAllAsRead() {
        this.items.forEach((item: CustomerNotification) => (item.read = true));
        this.unreadCount = 0;

        try {
            await axios.post("/account/notifications/read-all");
        } catch {
            // Fall through: the refresh below restores the real state.
        }

        this.fetchNotifications(true);
    },
});

function afterPageLoad(callback: () => void): void {
    // Safari has no requestIdleCallback.
    const run = () =>
        typeof window.requestIdleCallback === "function"
            ? window.requestIdleCallback(callback, { timeout: 2_000 })
            : window.setTimeout(callback, 0);

    if (document.readyState === "complete") {
        run();

        return;
    }

    window.addEventListener("load", run, { once: true });
}
