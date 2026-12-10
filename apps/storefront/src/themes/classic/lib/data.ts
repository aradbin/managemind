// The template's data, for the current request (theme-replacement-plan §7):
// the same exports as the template's data files, built from the store's API
// answers by bridge/server, so components import them unchanged.
import { scoped } from "../../../lib/request-scope";
import { currentCatalog, currentProducts } from "../bridge/server/catalog";
import { currentHome } from "../bridge/server/home";
import { currentSite } from "../bridge/server/site";

export type { MenuItem, SubMenu } from "../bridge/server/site";

export const site = scoped(currentSite);

export const home = scoped(currentHome);

/** Category tree and the listing's sidebar data for the current page. */
export const catalog = scoped(currentCatalog) as any;

/** Product card data, by id. */
export const productsById = scoped(currentProducts) as unknown as Record<string, any>;
