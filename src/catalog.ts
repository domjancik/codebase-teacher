import { request } from "./api";
import type { CatalogRepository } from "../shared/types";
// Client-side view of GET /api/catalog. The backend owns the data; the UI
// treats a missing or failing endpoint as "no catalog" and offers a custom
// checkout only.
export type Catalog = {
  repositories: CatalogRepository[];
  packs?: {links?:Record<string,string>; id:string; version:string; repositories:CatalogRepository[]}[];
  managed?:boolean;
};
export const CUSTOM = "__custom__";
export async function loadCatalog(): Promise<Catalog> {
  try {
    const c = await request<Partial<Catalog>>("catalog");
    return {
      packs:Array.isArray(c?.packs) ? c.packs : undefined,
      managed:c?.managed,
      repositories: Array.isArray(c?.repositories) ? c.repositories : [],
    };
  } catch {
    return { repositories: [] };
  }
}
export function defaultRepository(c: Catalog) {
  return c.repositories[0] ?? null;
}
// Repositories grouped by system. Catalog order is preserved for systems,
// repositories and tracks; the backend decides what leads.
export function systems(c: Catalog) {
  const seen = new Map<string, CatalogRepository[]>();
  for (const r of c.repositories)
    seen.set(r.system, [...(seen.get(r.system) ?? []), r]);
  return [...seen.entries()];
}
