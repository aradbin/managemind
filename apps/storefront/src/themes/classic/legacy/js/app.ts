import { trans, formatCurrency, digits } from "./functions";
import { notify } from "./components/Toaster";
import Alpine from "alpinejs";
import Collapse from "@alpinejs/collapse";
import "./vendors/axios";

Alpine.plugin(Collapse);
window.Alpine = Alpine;
window.trans = trans;
window.formatCurrency = formatCurrency;
window.digits = digits;
window.notify = notify;

Alpine.data("App", (): any => ({
    hideOverlay() {
        const layoutStore = this.$store.layout;

        layoutStore.closeSidebarMenu();
        layoutStore.closeSidebarCart();
        layoutStore.closeSidebarFilter();
        layoutStore.closeLocalizationMenu();
    },
}));
