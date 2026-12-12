import { localizedUrl } from "../functions";

Alpine.store("wishlist", {
    wishlist: [] as number[],
    fetching: true,

    get count() {
        return this.fetching ? FleetCart.wishlistCount : this.wishlist.length;
    },

    init() {
        this.fetchWishlist();
    },

    async fetchWishlist() {
        if (FleetCart.loggedIn) {
            try {
                this.fetching = true;

                const { data } = await axios.get(
                    "/account/wishlist/products?as=ids"
                );

                this.wishlist = data;
            } catch {
                // Handle error
            } finally {
                this.fetching = false;
            }

            return;
        }

        this.fetching = false;
    },

    inWishlist(id: number) {
        return this.wishlist.includes(id);
    },

    syncWishlist(id: number) {
        if (this.inWishlist(id)) {
            this.removeFromWishlist(id);

            return;
        }

        this.addToWishlist(id);
    },

    async addToWishlist(id: number) {
        if (FleetCart.loggedIn) {
            this.wishlist.push(id);

            await axios.post("/account/wishlist/products", {
                productId: id,
            });

            return;
        }

        window.location.href = localizedUrl("/login");
    },

    removeFromWishlist(id: number) {
        this.wishlist.splice(this.wishlist.indexOf(id), 1);
        axios.delete(`/account/wishlist/products/${id}`);
    },
});
