// The template's data, for the current request (theme-replacement-plan §7):
// the same exports as the template's data files, built from the store's API
// answers by bridge/server, so components import them unchanged. The
// listing's catalog comes to its page as props (bridge/server/catalog.ts).
import { scoped } from "../../../lib/request-scope";
import { currentHome } from "../bridge/server/home";
import { currentSite } from "../bridge/server/site";

export type { MenuItem, SubMenu } from "../bridge/server/site";

export const site = scoped(currentSite);

export const home = scoped(currentHome);
