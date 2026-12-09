// @ts-check
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
    // Keep the HTML whitespace exactly as written, like the Blade output.
    compressHTML: false,
    build: {
        format: "directory",
    },
    vite: {
        plugins: [tailwindcss()],
        resolve: {
            alias: {
                // Only module the original storefront JS imports from outside its own folder.
                "@modules/Core/resources/js/sharedPoll": fileURLToPath(new URL("./src/legacy-core/sharedPoll.ts", import.meta.url)),
            },
        },
    },
});
