import "../../../components/Pagination";

const SUCCESS = "bg-green-50 text-green-500";
const DANGER = "bg-red-50 text-red-500";
const INFO = "bg-blue-50 text-blue-600";
const WARNING = "bg-amber-50 text-amber-500";

const STATUS_CLASSES: Record<string, string> = {
    completed: SUCCESS,
    canceled: DANGER,
    refunded: DANGER,
    on_hold: WARNING,
    pending_payment: WARNING,
};

Alpine.data("Orders", (): any => ({
    fetchingOrders: true,
    orders: { data: [] },
    currentPage: 1,

    get ordersAreEmpty() {
        return this.orders.data.length === 0;
    },

    get totalPage() {
        return Math.ceil(this.orders.total / this.orders.per_page);
    },

    init() {
        this.fetchOrders();
    },

    statusClass(status: string) {
        return STATUS_CLASSES[status] ?? INFO;
    },

    changePage(page: number) {
        this.currentPage = page;
        this.fetchOrders();
    },

    async fetchOrders() {
        this.fetchingOrders = true;

        try {
            const response = await axios.get(
                `/account/orders/summaries?page=${this.currentPage}`
            );

            this.orders = response.data;
        } catch (error) {
            if (axios.isAxiosError(error)) {
                notify(error.response?.data.message);
            }
        } finally {
            this.fetchingOrders = false;
        }
    },
}));
