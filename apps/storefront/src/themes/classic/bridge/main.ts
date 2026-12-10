// The bridge's entry (theme-replacement-plan §5), loaded after the template's
// app.ts and before its main.ts: every route the template's scripts call.
import { api, config, format, router } from './index';
import { cartRoutes } from './routes/cart';
import { homeRoutes } from './routes/home';
import { setupTracking } from './tracking';

setupTracking(router);
cartRoutes(router, api, format);
homeRoutes(router, api, format, config.store, config.locale);
