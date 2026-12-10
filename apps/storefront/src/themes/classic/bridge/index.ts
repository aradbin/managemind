// The bridge between the template's scripts and our store (theme-replacement-
// plan §5): runs before the template's own scripts, gives its axios the
// router, and gives each page's routes a place to register. The page's
// shared state (format, API client, links) comes from the #mm-shop JSON the
// layout writes; FleetCart's own global (window.FleetCart) stays as the
// template expects it.
import { createApi } from '../../../lib/client/api';
import {
  createFormat,
  type Locale,
  type Messages,
  type Numerals,
} from '../../../lib/client/format';
import { setHandler } from './axios';
import { createRouter, setErrorMessages } from './router';

export interface ShopConfig {
  /** The store's slug: keys the browser's storage. */
  store: string;
  locale: Locale;
  numerals: Numerals;
  /** The language prefix for links ('' or '/en'). */
  prefix: string;
  msg: Messages;
  shop?: { accounts?: boolean };
}

function readConfig(): ShopConfig {
  const el = document.getElementById('mm-shop');
  return JSON.parse(el?.textContent ?? '{}') as ShopConfig;
}

export const config = readConfig();
export const format = createFormat(config);
export const api = createApi(config.locale);
export const router = createRouter();

setErrorMessages({ error: format.t('cart.error'), notFound: format.t('notFound.title') });
setHandler(router.handle);
