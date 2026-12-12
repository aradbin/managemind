import { getIconForFilePath, getIconUrlByName } from "vscode-material-icons";
import "../../../components/Pagination";

const MATERIAL_ICONS_URL = "/build/assets/material-icons";

Alpine.data("Downloads", (): any => ({
    fetchingDownloads: true,
    downloads: { data: [] },
    currentPage: 1,

    get downloadsAreEmpty() {
        return this.downloads.data.length === 0;
    },

    get totalPage() {
        return Math.ceil(this.downloads.total / this.downloads.per_page);
    },

    init() {
        this.fetchDownloads();
    },

    fileIconUrl(filename: string) {
        return getIconUrlByName(getIconForFilePath(filename), MATERIAL_ICONS_URL);
    },

    changePage(page: number) {
        this.currentPage = page;
        this.fetchDownloads();
    },

    async fetchDownloads() {
        this.fetchingDownloads = true;

        try {
            const response = await axios.get(
                `/account/downloads/files?page=${this.currentPage}`
            );

            this.downloads = response.data;
        } catch (error) {
            if (axios.isAxiosError(error)) {
                notify(error.response?.data.message);
            }
        } finally {
            this.fetchingDownloads = false;
        }
    },
}));
