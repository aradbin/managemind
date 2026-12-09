// Renders what a Blade page shows from the session's flashed data: @error
// messages under their fields, old() input, and the flashed success / error
// message (the auth pages' notification, or the storefront's toast).

import { type Flash, flashed } from "./session";
import { e, iconHtml } from "../lib/icon-html";

/** @error($name): the field's first message, after the field ([data-field]). */
export function renderFieldErrors(errors: Flash["errors"] = flashed().errors): void {
    for (const [name, messages] of Object.entries(errors ?? {})) {
        document.querySelector(`[data-field="${CSS.escape(name)}"]`)?.insertAdjacentHTML(
            "beforeend",
            `<span class="-mb-1.25 mt-1 block leading-5 text-red-500">${e(messages[0])}</span>`,
        );
    }
}

/** old(): the inputs of the previous request that the page fills back in. */
export function applyOldInput(old: Flash["old"] = flashed().old): void {
    for (const [name, value] of Object.entries(old ?? {})) {
        document.querySelectorAll<HTMLInputElement>(`form [name="${CSS.escape(name)}"]:not([type=password]):not([type=hidden])`).forEach((input) => {
            if (input.type === "checkbox") {
                input.checked = input.value === value;
            } else {
                input.value = value;
            }
        });
    }
}

const NOTIFICATION_STYLES = {
    success: ["bg-green-50", "text-green-600", "bg-green-100 hover:bg-green-200"],
    error: ["bg-red-50", "text-red-500", "bg-red-100 hover:bg-red-200"],
} as const;

/** auth/partials/notification.blade.php, in place of its <template data-notification>. */
export function renderAuthNotification(): void {
    const placeholder = document.querySelector("template[data-notification]");

    if (!placeholder) {
        return;
    }

    const html = (["success", "error"] as const)
        .filter((type) => flashed()[type])
        .map((type) => {
            const [bg, text, closeBg] = NOTIFICATION_STYLES[type];

            return `<div
            class="relative mt-6 flex w-full items-start gap-3 rounded-xl p-4 ${bg}"
            x-data="{ close: true }"
            x-show="close"
            x-transition.duration.500ms
        >
            ${iconHtml(type === "success" ? "check" : "alert-circle", `mt-0.5 size-5 ${text}`)}

            <span class="block flex-1 pe-8 text-sm leading-5 ${text}">${e(flashed()[type])}</span>

            <button
                type="button"
                class="absolute top-3.5 inset-e-3.5 flex size-6 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 ${closeBg} ${text}"
                x-on:click="close = false"
            >
                ${iconHtml("x", "size-4")}
            </button>
        </div>`;
        })
        .join("\n");

    placeholder.outerHTML = html;
}

/** layouts/alert.blade.php: the flashed message as a toast. */
export function renderFlashToast(): void {
    for (const [type, duration] of [["success", 3000], ["error", 5000]] as const) {
        const message = flashed()[type];

        if (message) {
            notify(message, { duration });
        }
    }
}
