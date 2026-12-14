import { useState } from "react";
import { api, errorMessage } from "../lib/api";
import { fmtDateTime, fmtTime, phoneDisplay } from "../lib/format";
import type { Appt, Resource } from "../lib/immo";
import { useToast } from "./toast";
import { Badge, ConfirmDialog } from "./ui";

const STATUS = { requested: ["orange", "À confirmer"], confirmed: ["green", "Confirmé"], rescheduled: ["blue", "Déplacé"], cancelled: ["red", "Annulé"], done: ["gray", "Terminé"], no_show: ["gray", "Absent"] } as const;
type Action = "confirm" | "move" | "cancel" | "done" | "no_show";

export default function ApptCard({ a, resources, onChange }: { a: Appt; resources: Resource[]; onChange: () => void }) {
  const toast = useToast();
  const [moving, setMoving] = useState(false);
  const [at, setAt] = useState("");
  const [who, setWho] = useState(a.resource?.id ?? "");
  const [cancel, setCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tone, label] = STATUS[a.status];
  const open = a.status !== "cancelled" && a.status !== "done" && a.status !== "no_show";
  const role = a.kind === "visit" ? "agent" : "technician";

  async function act(action: Action) {
    setBusy(true);
    try {
      // Saisie en heure de Douala (UTC+1), quel que soit le fuseau du téléphone.
      const res = await api.post<{ notified: string }>(`/appointments/${a.id}/action`, { action, ...(at ? { starts_at: `${at}:00+01:00` } : {}), ...(who && who !== a.resource?.id ? { resource_id: who } : {}) });
      toast(res.notified === "skipped" && action !== "done" && action !== "no_show" ? "Enregistré. Le client n'a PAS été prévenu : appelez-le." : "Enregistré.");
      setMoving(false); setCancel(false); onChange();
    } catch (e) { toast(errorMessage(e), "error"); } finally { setBusy(false); }
  }
  async function photo() {
    const tab = window.open("", "_blank");
    try { const { url } = await api.get<{ url: string }>(`/immo/appointments/${a.id}/photo`); if (tab) tab.location.href = url; }
    catch (e) { tab?.close(); toast(errorMessage(e), "error"); }
  }

  return (
    <article className={`card space-y-2 border-l-[5px] ${{ orange: "border-l-sun", green: "border-l-emerald-500", blue: "border-l-sky-500", red: "border-l-red-400", gray: "border-l-slate-300" }[tone]}`}>
      <div className="flex items-start justify-between gap-2">
        <b className="text-lg">{a.starts_at ? `${fmtDateTime(a.starts_at)} – ${fmtTime(a.ends_at!)}` : "Créneau à fixer"}</b><Badge tone={tone}>{label}</Badge>
      </div>
      <p className="font-semibold">{a.kind === "visit" ? "Visite" : "Intervention"} · {a.item ? `${a.item.reference ?? ""} ${a.item.name}` : "article supprimé"}</p>
      <p>{a.client.name ?? "Client"}{a.client.phone && <> · <a className="font-semibold text-brand-700 underline" href={`tel:${a.client.phone}`}>{phoneDisplay(a.client.phone)}</a></>}</p>
      <p className="text-slate-600">{a.resource ? a.resource.name : "Personne n'est assigné"}</p>
      {a.address && <p>📍 {a.address}</p>}
      {a.notes && <p className="text-slate-700">{a.notes}</p>}
      {a.status === "requested" && a.hold_expires_at && <p className="text-sm font-semibold text-red-700">À confirmer avant le {fmtDateTime(a.hold_expires_at)}</p>}
      {a.has_photo && <button className="btn-secondary btn-sm" onClick={() => void photo()}>Voir la photo</button>}
      {moving && (
        <div className="space-y-2">
          <input type="datetime-local" className="input" aria-label="Nouvelle date et heure" value={at} onChange={(e) => setAt(e.target.value)} />
          <select className="input" aria-label="Assigné à" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Choisir une personne</option>{resources.filter((r) => r.role === role && r.is_active).map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}
          </select>
          <button className="btn-primary btn-sm w-full" disabled={busy || !at || !who} onClick={() => void act("move")}>Enregistrer le nouveau créneau</button>
        </div>
      )}
      {open && (
        <div className="grid grid-cols-2 gap-2">
          {a.status === "requested" && a.starts_at && <button className="btn-success btn-sm col-span-2" disabled={busy} onClick={() => void act("confirm")}>Confirmer</button>}
          {a.status !== "requested" && <><button className="btn-success btn-sm" disabled={busy} onClick={() => void act("done")}>Terminé</button><button className="btn-secondary btn-sm" disabled={busy} onClick={() => void act("no_show")}>Absent</button></>}
          <button className="btn-secondary btn-sm" onClick={() => setMoving((m) => !m)}>{a.starts_at ? "Déplacer" : "Fixer un créneau"}</button>
          <button className="btn-danger btn-sm" onClick={() => setCancel(true)}>Annuler</button>
        </div>
      )}
      <ConfirmDialog open={cancel} title="Annuler ce rendez-vous ?" confirmLabel="Oui, annuler" danger loading={busy} onConfirm={() => void act("cancel")} onCancel={() => setCancel(false)}>Le créneau sera libéré et le client prévenu si WhatsApp le permet.</ConfirmDialog>
    </article>
  );
}
