// The signed-in customer and the rest of what Laravel keeps in its session or
// database for customers: accounts, their addresses, wishlists and
// notifications, kept in localStorage and seeded from src/data/account.json on
// the first visit. Flashed data (messages, validation errors, old input) lives
// in sessionStorage until the next page reads it, as Laravel flashes it.
//
// This file does not use axios, so the auth pages (which load no storefront
// JavaScript) can use it too.

import seed from "../data/account.json";
import { load, save } from "./store";

export type User = {
    id: number;
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    password: string;
    created_at: string;
};

export type Address = {
    id: number;
    customer_id: number;
    first_name: string;
    last_name: string;
    address_1: string;
    address_2: string | null;
    city: string;
    state: string;
    zip: string;
    country: string;
};

export type Notification = {
    id: string;
    type: "placed" | "status_changed";
    status?: string;
    order_id: number;
    read: boolean;
    created_at: string;
};

/* ----------------------------------------------------------------------------
 | Seeding
 * ------------------------------------------------------------------------- */

const SEED_VERSION = 1;

function ensureSeeded(): void {
    if (load<number>("seed_version", 0) === SEED_VERSION) {
        return;
    }

    save("users", seed.users);
    save("addresses", seed.addresses);
    save("default_addresses", seed.default_addresses);
    save("wishlists", seed.wishlists);
    save("notifications", seed.notifications);

    // Orders placed before the seed (as a guest) are kept.
    const seedIds = new Set(seed.orders.map((order) => order.id));
    const orders = load<{ id: number }[]>("orders", []).filter((order) => !seedIds.has(order.id));

    save("orders", [...seed.orders, ...orders]);
    save("last_order_id", Math.max(load<number>("last_order_id", 0), ...seed.orders.map((order) => order.id)));
    save("seed_version", SEED_VERSION);
}

ensureSeeded();

/* ----------------------------------------------------------------------------
 | Users and the signed-in customer
 * ------------------------------------------------------------------------- */

export const users = () => load<User[]>("users", []);

export const findUserByEmail = (email: string) => users().find((user) => user.email.toLowerCase() === email.trim().toLowerCase());

export function currentUser(): User | null {
    const id = load<number | null>("auth_user_id", null);

    return id === null ? null : (users().find((user) => user.id === id) ?? null);
}

export function login(user: User): void {
    save("auth_user_id", user.id);
}

export function logout(): void {
    localStorage.removeItem("fleetcart:auth_user_id");
}

export function createUser(data: Omit<User, "id" | "created_at">): User {
    const list = users();
    const user: User = { ...data, id: Math.max(0, ...list.map((entry) => entry.id)) + 1, created_at: new Date().toISOString() };

    save("users", [...list, user]);

    return user;
}

export function updateUser(id: number, changes: Partial<User>): void {
    save("users", users().map((user) => (user.id === id ? { ...user, ...changes } : user)));
}

export const fullName = (person: { first_name: string; last_name: string }) => `${person.first_name} ${person.last_name}`;

/* ----------------------------------------------------------------------------
 | Addresses, wishlist and notifications of a customer
 * ------------------------------------------------------------------------- */

export const userAddresses = (userId: number) => load<Address[]>("addresses", []).filter((address) => address.customer_id === userId);

export function saveUserAddresses(userId: number, list: Address[]): void {
    save("addresses", [...load<Address[]>("addresses", []).filter((address) => address.customer_id !== userId), ...list]);
}

export function createAddress(userId: number, data: Omit<Address, "id" | "customer_id">): Address {
    const all = load<Address[]>("addresses", []);
    const address: Address = { ...data, id: Math.max(0, ...all.map((entry) => entry.id)) + 1, customer_id: userId };

    save("addresses", [...all, address]);

    return address;
}

export const defaultAddressId = (userId: number) => load<Record<string, number>>("default_addresses", {})[userId] ?? null;

export function setDefaultAddressId(userId: number, addressId: number | null): void {
    const map = load<Record<string, number>>("default_addresses", {});

    if (addressId === null) {
        delete map[userId];
    } else {
        map[userId] = addressId;
    }

    save("default_addresses", map);
}

/** Newest first, as the wishlist pivot's created_at orders it. */
export const userWishlist = (userId: number) => load<Record<string, number[]>>("wishlists", {})[userId] ?? [];

export function saveUserWishlist(userId: number, ids: number[]): void {
    save("wishlists", { ...load<Record<string, number[]>>("wishlists", {}), [userId]: ids });
}

/** Newest first. */
export const userNotifications = (userId: number) => load<Record<string, Notification[]>>("notifications", {})[userId] ?? [];

export function saveUserNotifications(userId: number, list: Notification[]): void {
    save("notifications", { ...load<Record<string, Notification[]>>("notifications", {}), [userId]: list });
}

export function notify(userId: number, notification: Omit<Notification, "id" | "read" | "created_at">): void {
    const entry: Notification = { ...notification, id: crypto.randomUUID(), read: false, created_at: new Date().toISOString() };

    saveUserNotifications(userId, [entry, ...userNotifications(userId)]);
}

/* ----------------------------------------------------------------------------
 | Flashed session data
 * ------------------------------------------------------------------------- */

export type Flash = {
    success?: string;
    error?: string;
    /** Validation errors (the $errors bag): field → messages. */
    errors?: Record<string, string[]>;
    /** The previous request's input (old()). */
    old?: Record<string, string>;
};

const FLASH_KEY = "fleetcart:flash";

export function flash(data: Flash): void {
    sessionStorage.setItem(FLASH_KEY, JSON.stringify(data));
}

let current: Flash | null = null;

/** This request's flashed data: read once per page, then gone, as in Laravel. */
export function flashed(): Flash {
    if (current === null) {
        current = JSON.parse(sessionStorage.getItem(FLASH_KEY) ?? "{}") as Flash;

        sessionStorage.removeItem(FLASH_KEY);
    }

    return current;
}

/** redirect()->intended(): the page a guest was sent to the login page from. */
export function setIntendedUrl(url: string): void {
    sessionStorage.setItem("fleetcart:intended", url);
}

export function pullIntendedUrl(fallback: string): string {
    const url = sessionStorage.getItem("fleetcart:intended");

    sessionStorage.removeItem("fleetcart:intended");

    return url ?? fallback;
}
