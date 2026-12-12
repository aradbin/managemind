import { fileURLToPath } from 'node:url';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

const theme = (path) => fileURLToPath(new URL(`./src/themes/classic/${path}`, import.meta.url));

export default defineConfig({
  output: 'server',
  // No KV sessions (1,000 writes a day on the free plan) and no Cloudflare
  // Images; photos are resized in the admin before upload (ADR 0006).
  session: false,
  adapter: cloudflare({ imageService: 'passthrough' }),
  // The theme's stylesheet is one file, cached for good under /_astro/;
  // only small page-specific styles go inline (theme-replacement-plan D8).
  build: { inlineStylesheets: 'auto' },
  // The template's markup keeps its whitespace as written: inline elements
  // are spaced by it.
  compressHTML: false,
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        // The template's axios is the bridge's wrapper (theme-replacement-plan D2).
        axios: theme('bridge/axios.ts'),
        // The one module the template's scripts import from outside their folder.
        '@modules/Core/resources/js/sharedPoll': theme('legacy-core/sharedPoll.ts'),
      },
    },
    // Source maps only for production deploys, which upload them to Sentry and
    // delete them before deploying (scripts/production/sourcemaps.ts).
    build: { sourcemap: process.env.SENTRY_SOURCEMAPS ? 'hidden' : false },
  },
});
