import { useState } from "react";
import { useToast } from "../../components/toast";
import { EmptyState, ErrorBox, PageHeader, Spinner } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";
import { fmtDateTime, phoneDisplay } from "../../lib/format";
import { usePoll } from "../../lib/immo";

interface Lead { id: string; full_name: string | null; phone: string; need: string | null; source: string; status: string; created_at: string; item: { name: string; reference: string | null } | null }
const STATUSES: [string, string][] = [["new", "Nouveau"], ["demo_sent", "Démo envoyée"], ["appointment_set", "Rendez-vous fixé"], ["quote_sent", "Devis envoyé"], ["client", "Client"], ["lost", "Perdu"]];

export default function LeadsPage() {
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, reload } = usePoll<Lead[]>(`/leads?page=${page}${status ? `&status=${status}` : ""}`);
  async function change(id: string, next: string) {
    try { await api.patch(`/leads/${id}`, { status: next }); toast("Enregistré."); reload(); } catch (e) { toast(errorMessage(e), "error"); }
  }
  return (
    <>
      <PageHeader title="Prospects" />
      <select className="input mb-3" aria-label="Statut" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Tous les statuts</option>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && !error && <Spinner />}
      {data?.length === 0 && <EmptyState title="Aucun prospect" />}
      <div className="grid gap-3">{data?.map((l) => (
        <article key={l.id} className="card space-y-2">
          <b className="block">{l.full_name ?? "Sans nom"} · <a className="text-brand-700 underline" href={`tel:${l.phone}`}>{phoneDisplay(l.phone)}</a></b>
          <p>{l.need}</p>
          <p className="text-sm text-slate-600">{[l.item && `${l.item.reference ?? ""} ${l.item.name}`, l.source === "site" ? "Site" : "WhatsApp", fmtDateTime(l.created_at)].filter(Boolean).join(" · ")}</p>
          <select className="input" aria-label={`Statut de ${l.full_name ?? l.phone}`} value={l.status} onChange={(e) => void change(l.id, e.target.value)}>{STATUSES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        </article>))}</div>
      <div className="mt-4 flex justify-center gap-3">
        {page > 1 && <button className="btn-secondary btn-sm" onClick={() => setPage(page - 1)}>Précédent</button>}
        {data?.length === 30 && <button className="btn-secondary btn-sm" onClick={() => setPage(page + 1)}>Suivant</button>}
      </div>
    </>
  );
}
