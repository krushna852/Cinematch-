import "server-only";
import { DevCatalogMissingError, getDevCatalog, type DevCatalogData } from "./dev-catalog";

export type CatalogResult = { ok: true; data: DevCatalogData } | { ok: false; reason: string };

/** Pages call this so a missing dev catalogue renders a clear setup state instead of a crash. */
export function tryCatalog(): CatalogResult {
  try {
    return { ok: true, data: getDevCatalog() };
  } catch (e) {
    if (e instanceof DevCatalogMissingError) return { ok: false, reason: e.message };
    throw e;
  }
}
