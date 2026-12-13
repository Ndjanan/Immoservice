// Données lues DANS le même Worker : aucun appel réseau, même liste blanche que /public/*.
export interface Item {
  id: string; name: string; description: string | null; price_xaf: number; reference: string | null; slug: string | null;
  listing_type: 'location' | 'vente' | 'service' | null; available: boolean; images: string[];
  attributes: { type?: string; quartier?: string; pieces?: number; surface_m2?: number | null; disponible_le?: string | null; options?: string[];
    categorie?: string; zone?: string; delai?: string; sur_devis?: boolean };
}
type Locals = App.Locals;

async function get<T>(locals: Locals, path: string): Promise<{ status: number; data: T | null; total: number }> {
  try {
    const r = await locals.runtime.env.PUBLIC_API!.get(path);
    const j = (await r.json()) as { data?: T; meta?: { total?: number } };
    return { status: r.status, data: r.ok ? (j.data ?? null) : null, total: j.meta?.total ?? 0 };
  } catch {
    return { status: 503, data: null, total: 0 };
  }
}
export const listItems = (l: Locals, q: Record<string, string>) => get<Item[]>(l, `/catalog?${new URLSearchParams(q)}`);
export const itemBySlug = (l: Locals, slug: string) => get<Item>(l, `/catalog/by-slug/${encodeURIComponent(slug)}`);
