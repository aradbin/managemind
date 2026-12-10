// The template's catalog data for listing pages: filled by the Listing template (5c).
import { memo } from "../../../../lib/request-scope";

export const currentCatalog = (): Record<string, any> => memo("classic.catalog", () => ({ tree: [], sorts: { latest: [] } }));
export const currentProducts = (): Record<string, any> => memo("classic.products", () => ({}));
