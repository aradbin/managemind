// Replaces the Laravel backend: every axios request the original storefront
// JS makes is answered here, in the browser, from the dummy data. State that
// the server would keep in the session (cart, compare list, dismissed popups)
// is kept in localStorage instead.
//
// request.ts applies the query string to the page, the way the server would
// have rendered it (selected sort, search box text, open category, ...).
//
// To plug the storefront into a real backend, delete this import from
// src/layouts/Layout.astro and point FleetCart.baseUrl at your API.

import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from "axios";
import { dispatch, HttpError } from "./api";
import "./checkout";
import "./account";
import "./contact";
import "./web";
import "./request";

const LATENCY = { min: 120, max: 320 };

function delay(signal?: AbortSignal | null) {
    const ms = LATENCY.min + Math.random() * (LATENCY.max - LATENCY.min);

    return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);

        signal?.addEventListener?.("abort", () => {
            clearTimeout(timer);
            reject(new axios.CanceledError());
        });
    });
}

function parseBody(data: unknown): Record<string, unknown> {
    if (!data) return {};
    if (typeof data === "string") {
        try {
            return JSON.parse(data);
        } catch {
            return Object.fromEntries(new URLSearchParams(data));
        }
    }
    if (data instanceof FormData) return Object.fromEntries(data.entries());

    return data as Record<string, unknown>;
}

const mockAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
    const url = new URL(config.url ?? "", "http://mock/");
    const path = url.pathname.replace(/^\/+|\/+$/g, "");
    const params: Record<string, any> = { ...Object.fromEntries(url.searchParams) };

    // Like axios would send them: null and undefined are left out, objects
    // (the attribute filters) are kept as they are.
    for (const [key, value] of Object.entries(config.params ?? {})) {
        if (value !== undefined && value !== null) params[key] = typeof value === "object" ? value : String(value);
    }

    const method = (config.method ?? "get").toUpperCase();

    await delay(config.signal as AbortSignal | undefined);

    try {
        const data = dispatch(method, path, params, parseBody(config.data));

        return { data, status: 200, statusText: "OK", headers: {}, config, request: {} };
    } catch (error) {
        const status = error instanceof HttpError ? error.status : 500;
        const data = error instanceof HttpError ? error.data : { message: "Something went wrong!" };
        const response = { data, status, statusText: "Error", headers: {}, config, request: {} };

        if (!(error instanceof HttpError)) console.error(error);

        throw new AxiosError(`Request failed with status code ${status}`, String(status), config, {}, response as never);
    }
};

axios.defaults.adapter = mockAdapter;
