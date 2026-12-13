import { ArrowLeft } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ItemImages from "../components/ItemImages";
import { useToast } from "../components/toast";
import { Button, ConfirmDialog, ErrorBox, Field, Spinner, Toggle } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import type { CatalogItem, ImmoAttributes, ItemImage } from "../lib/types";

const OPTIONS: [string, string][] = [["parking", "Parking"], ["eau", "Eau"], ["electricite", "Électricité"], ["securite", "Sécurité"]];
const EMPTY = { listing_type: "location", name: "", price: "", description: "", type: "studio", quartier: "Logpom", pieces: "1", surface: "", date: "",
  options: [] as string[], categorie: "electricite", zone: "Douala", delai: "", sur_devis: true, available: true, published: true };

export default function ImmoFormPage() {
  const { id } = useParams();
  const isNew = !id;
  const nav = useNavigate();
  const toast = useToast();
  const { data: item, error: loadError, loading, reload } = useAsync(() => (isNew ? Promise.resolve(null) : api.get<CatalogItem>(`/catalog/${id}`)), [id]);
  const [f, setF] = useState(EMPTY);
  const [images, setImages] = useState<ItemImage[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const up = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setF((x) => ({ ...x, [k]: v }));
  const service = f.listing_type === "service";

  useEffect(() => {
    if (!item) return;
    const a: ImmoAttributes = item.attributes ?? {};
    setF({ ...EMPTY, listing_type: item.listing_type ?? (item.kind === "service" ? "service" : "location"), name: item.name, price: String(item.price_xaf),
      description: item.description ?? "", type: a.type ?? "studio", quartier: a.quartier ?? "Logpom", pieces: String(a.pieces ?? 1),
      surface: a.surface_m2 ? String(a.surface_m2) : "", date: a.disponible_le ?? "", options: a.options ?? [], categorie: a.categorie ?? "electricite",
      zone: a.zone ?? "", delai: a.delai ?? "", sur_devis: a.sur_devis ?? true, available: item.is_available, published: item.is_published !== false });
    setImages(item.images);
  }, [item]);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = "Donnez un nom.";
    if (!service && !/^\d+$/.test(f.price)) e.price = "Entrez le prix en FCFA, en chiffres.";
    if (!service && !/^[1-9]\d?$/.test(f.pieces)) e.pieces = "Nombre de pièces (au moins 1).";
    setErrors(e);
    if (Object.keys(e).length) return;
    const attributes = service
      ? { categorie: f.categorie, zone: f.zone, delai: f.delai, sur_devis: f.sur_devis }
      : { type: f.type, quartier: f.quartier, pieces: Number(f.pieces), surface_m2: f.surface ? Number(f.surface.replace(",", ".")) : null, disponible_le: f.date || null, options: f.options };
    const body = { name: f.name.trim(), price_xaf: Number(f.price || 0), description: f.description.trim() || null, attributes,
      category: service ? "Services techniques" : f.listing_type === "vente" ? "Biens à vendre" : "Biens à louer",
      is_available: f.available, is_published: f.published };
    setSaving(true);
    try {
      if (isNew) {
        const created = await api.post<CatalogItem>("/catalog", { ...body, kind: service ? "service" : "product", listing_type: f.listing_type,
          ...(service ? { service: { duration_minutes: 90, buffer_minutes: 15 } } : {}) });
        toast("Enregistré. Ajoutez maintenant les photos.");
        nav(`/catalogue/${created.id}`, { replace: true });
      } else {
        await api.patch(`/catalog/${id}`, body);
        toast("Modifications enregistrées."); nav("/catalogue");
      }
    } catch (err) { toast(errorMessage(err), "error"); } finally { setSaving(false); }
  }

  async function remove() {
    try { await api.del(`/catalog/${id}`); toast("Supprimé."); nav("/catalogue", { replace: true }); }
    catch (e) { toast(errorMessage(e), "error"); setConfirmDelete(false); }
  }

  if (loading && !isNew) return <Spinner />;
  if (loadError) return <ErrorBox message={loadError} onRetry={reload} />;

  const text = (label: string, k: "name" | "price" | "pieces" | "surface" | "zone" | "delai" | "date", type = "text") => (
    <Field label={label} error={errors[k]}>{(fid, d) => <input id={fid} aria-describedby={d} className="input" type={type} value={f[k]} onChange={(e) => up(k, e.target.value)} />}</Field>
  );
  const choice = (label: string, k: "listing_type" | "type" | "quartier" | "categorie", options: [string, string][], disabled = false) => (
    <Field label={label}>{(fid) => <select id={fid} className="input" value={f[k]} disabled={disabled} onChange={(e) => up(k, e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Link to="/catalogue" className="inline-flex min-h-[44px] items-center gap-1 font-semibold text-brand-800"><ArrowLeft size={20} /> Retour au catalogue</Link>
      <h1 className="text-2xl font-extrabold">{isNew ? "Ajouter au catalogue" : `${item?.reference ?? ""} ${item?.name ?? ""}`}</h1>
      <div className="card space-y-4">
        {choice("Type d'annonce", "listing_type", [["location", "Location"], ["vente", "Vente"], ["service", "Service technique"]], !isNew)}
        {text("Nom", "name")}
        {!service && text(f.listing_type === "location" ? "Loyer mensuel (FCFA)" : "Prix (FCFA)", "price")}
        <Field label="Description">{(fid) => <textarea id={fid} className="input min-h-[96px] py-2" maxLength={2000} value={f.description} onChange={(e) => up("description", e.target.value)} />}</Field>
      </div>
      {service ? (
        <div className="card space-y-4">
          {choice("Catégorie", "categorie", [["electricite", "Électricité"], ["photovoltaique", "Photovoltaïque"], ["maintenance", "Maintenance"]])}
          {text("Zone d'intervention", "zone")}
          {text("Délai estimé", "delai")}
          <div className="flex items-center gap-3"><b className="flex-1">Sur devis</b><Toggle checked={f.sur_devis} onChange={(v) => up("sur_devis", v)} label="Sur devis" /></div>
        </div>
      ) : (
        <div className="card space-y-4">
          {choice("Type de bien", "type", [["studio", "Studio"], ["appartement", "Appartement"]])}
          {choice("Quartier", "quartier", [["Logpom", "Logpom"], ["Logbessou", "Logbessou"], ["autre", "Autre"]])}
          {text("Nombre de pièces", "pieces")}
          {text("Surface (m²)", "surface")}
          {text("Disponible à partir du (vide = maintenant)", "date", "date")}
          <fieldset className="flex flex-wrap gap-3"><legend className="mb-2 font-semibold">Options</legend>
            {OPTIONS.map(([v, l]) => <label key={v} className="flex min-h-[44px] items-center gap-2"><input type="checkbox" checked={f.options.includes(v)} onChange={(e) => up("options", e.target.checked ? [...f.options, v] : f.options.filter((o) => o !== v))} />{l}</label>)}
          </fieldset>
        </div>
      )}
      <div className="card space-y-3">
        <div className="flex items-center gap-3"><b className="flex-1">Disponible</b><Toggle checked={f.available} onChange={(v) => up("available", v)} label="Disponible" /></div>
        <div className="flex items-center gap-3"><b className="flex-1">Publié (site et assistant)</b><Toggle checked={f.published} onChange={(v) => up("published", v)} label="Publié" /></div>
      </div>
      {!isNew && <div className="card"><b className="mb-3 block">Photos</b><ItemImages itemId={id!} images={images} onChange={setImages} /></div>}
      <div className="grid gap-2">
        <Button type="submit" className="btn-primary" loading={saving}>Enregistrer</Button>
        {!isNew && <button type="button" className="btn-secondary" onClick={() => setConfirmDelete(true)}>Supprimer</button>}
      </div>
      <ConfirmDialog open={confirmDelete} title="Supprimer cet élément ?" confirmLabel="Supprimer" onConfirm={() => void remove()} onCancel={() => setConfirmDelete(false)}>Il disparaîtra du site et de l'assistant.</ConfirmDialog>
    </form>
  );
}
