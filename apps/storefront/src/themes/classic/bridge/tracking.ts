// The consent choice and the tag loader (phase-3-plan §3.10) behind the
// template's cookie bar: no Meta or Google script loads before "Accept",
// and a page being prerendered sends nothing until it is shown. The other
// scripts send their events through `tracker()`.
import { captureAttribution, forgetAttribution } from '../../../lib/client/attribution';
import { type Choice, choice, remember, whenShown } from '../../../lib/client/consent';
import { createTracker, type Tracker } from '../../../lib/client/events';
import { type Router, reply } from './router';

let current: Tracker | null = null;

/** The tags, once the shopper accepted and they loaded; null otherwise. */
export const tracker = (): Tracker | null => current;

function start(config: HTMLElement) {
  captureAttribution();
  const t = createTracker({
    pixelId: config.dataset.pixel || null,
    ga4Id: config.dataset.ga4 || null,
    pixelPurchase: config.dataset.pixelPurchase !== 'off',
  });
  const load = () => {
    t.load();
    current = t;
    t.pageView();
    const product = config.dataset.product ? JSON.parse(config.dataset.product) : null;
    if (product) t.viewItem(product);
  };
  if (document.readyState === 'complete') load();
  else addEventListener('load', load, { once: true });
}

export function setupTracking(router: Router) {
  const config = document.getElementById('mm-tracking');
  if (config && choice() === 'granted') whenShown(() => start(config));

  // The cookie bar's buttons: `axios.delete("/storefront/cookie-bar", { params: { choice } })`.
  router.delete('/storefront/cookie-bar', ({ query }) => {
    const value = query.choice as Choice;
    if (value === 'granted' || value === 'denied') {
      remember(value);
      if (value === 'granted' && config) start(config);
      if (value === 'denied') forgetAttribution();
    }
    return reply(204, null);
  });
}
