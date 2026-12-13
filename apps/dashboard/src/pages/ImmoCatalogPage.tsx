import { ImageOff, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, EmptyState, ErrorBox, PageHeader, Spinner, Toggle } from "../components/ui";
import { useToast } from "../components/toast";
import { api, errorMessage } from "../lib/api";
import { formatXaf } from "../lib/format";
import type { CatalogItem } from "../lib/types";

export default function ImmoCatalogPage() {
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [quartier, setQuartier] = useState("");
  const [published, setPublished] = useState("");
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async (p: number) => {
    setLoading(true); setError(null);
    try {
      const qs = new URLSearchParams({ page: String(p), limit: "20" });
      for (const [k, v] of Object.entries({ q: q.trim(), listing_type: type, quartier, published })) if (v) qs.set(k, v);
      const res = await api.getPage<CatalogItem[]>(`/catalog?${qs}`);
      setItems((prev) => (p === 1 ? res.data : [...prev, ...res.data]));
      setHasMore(!!res.meta?.has_more); setPage(p);
    } catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  }, [q, type, quartier, published]);

  useEffect(() => { const t = setTimeout(() => void load(1), q ? 350 : 0); return () => clearTimeout(t); }, [load, q]);

  async function publish(item: CatalogItem, on: boolean) {
    try {
      await api.patch(`/catalog/${item.id}`, { is_published: on });
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, is_published: on } : x)));
      toast(on ? "Publié." : "Masqué.");
    } catch (e) { toast(errorMessage(e), "error"); }
  }

  const select = (label: string, value: string, set: (v: string) => void, options: [string, string][]) => (
    <select className="input" aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
      <option value="">{label}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  return (
    <>
      <PageHeader title="Catalogue" subtitle="Biens et services proposés sur le site et par l'assistant."
        action={<Link to="/catalogue/nouveau" className="btn-primary btn-sm"><Plus size={18} /> Ajouter</Link>} />
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-3.5 text-slate-500" size={20} />
        <input className="input pl-10" type="search" placeholder="Rechercher" aria-label="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="mb-4 grid grid-cols-3 gap-2">
        {select("Tous les types", type, setType, [["location", "Location"], ["vente", "Vente"], ["service", "Service"]])}
        {select("Tous les quartiers", quartier, setQuartier, [["Logpom", "Logpom"], ["Logbessou", "Logbessou"], ["autre", "Autre"]])}
        {select("Tous les statuts", published, setPublished, [["1", "Publié"], ["0", "Masqué"]])}
      </div>
      {error && <ErrorBox message={error} onRetry={() => void load(1)} />}
      {!error && !loading && items.length === 0 && <EmptyState icon={<Search />} title="Aucun résultat">Ajoutez un bien ou changez les filtres.</EmptyState>}
      <div className="grid gap-3">
        {items.map((i) => {
          const src = i.images[0]?.enhanced_url ?? i.images[0]?.url;
          return (
            <div key={i.id} className="card flex items-center gap-3">
              <Link to={`/catalogue/${i.id}`} className="flex min-w-0 flex-1 gap-3">
                <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100 text-slate-400">
                  {src ? <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageOff size={26} aria-label="Pas de photo" />}
                </div>
                <div className="min-w-0">
                  <b className="block truncate">{i.name}</b>
                  <span className="text-sm text-slate-600">{[i.reference, i.attributes?.quartier].filter(Boolean).join(" · ")}</span>
                  <span className="block font-semibold text-brand-800">{i.listing_type === "service" ? "Sur devis" : `${formatXaf(i.price_xaf)}${i.listing_type === "location" ? "/mois" : ""}`}</span>
                  {!i.is_available && <Badge tone="gray">Indisponible</Badge>}
                </div>
              </Link>
              <Toggle checked={i.is_published !== false} onChange={(on) => void publish(i, on)} label={`Publier ${i.name}`} />
            </div>
          );
        })}
      </div>
      {loading && <Spinner />}
      {!loading && hasMore && <button className="btn-secondary mt-4 w-full" onClick={() => void load(page + 1)}>Voir plus</button>}
    </>
  );
}
