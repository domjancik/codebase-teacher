import { request } from "./api";
import type { CatalogRepository } from "../shared/types";
// Client-side view of GET /api/catalog. The backend owns the data; the UI
// treats a missing or failing endpoint as "no catalog" and offers a custom
// checkout only.
export type Catalog = { repositories: CatalogRepository[] };
export const CUSTOM = "__custom__";
export async function loadCatalog(): Promise<Catalog> {
  try {
    const c = await request<Partial<Catalog>>("catalog");
    return {
      repositories: Array.isArray(c?.repositories) ? c.repositories : [],
    };
  } catch {
    return { repositories: [] };
  }
}
export function isMono(r: CatalogRepository) {
  return /^demo-mono$/i.test(r.id) || /^demo-mono$/i.test(r.name);
}
// Default repository on a fresh setup: demo-mono when present, else the first.
export function defaultRepository(c: Catalog) {
  return c.repositories.find(isMono) ?? c.repositories[0] ?? null;
}
// Repositories grouped by system. Catalog order is preserved for systems,
// repositories and tracks; the backend decides what leads.
export function systems(c: Catalog) {
  const seen = new Map<string, CatalogRepository[]>();
  for (const r of c.repositories)
    seen.set(r.system, [...(seen.get(r.system) ?? []), r]);
  return [...seen.entries()];
}
