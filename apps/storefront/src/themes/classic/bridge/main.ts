// The bridge's entry (theme-replacement-plan §5), loaded after the template's
// app.ts and before its main.ts: every route the template's scripts call.
import { api, config, format, router } from './index';
import { cartRoutes } from './routes/cart';
import { homeRoutes } from './routes/home';
import { listingRoutes } from './routes/listing';
import { searchRoutes } from './routes/search';
import { setupSession } from './session';
import { setupTracking } from './tracking';

setupSession(config);
setupTracking(router);
cartRoutes(router, api, format);
homeRoutes(router, api, format, config.store, config.locale);
searchRoutes(router, api, format, config.prefix);
listingRoutes(router, api, format);
