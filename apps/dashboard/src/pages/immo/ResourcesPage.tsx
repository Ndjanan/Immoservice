import { useState, type FormEvent } from "react";
import { useToast } from "../../components/toast";
import { ErrorBox, PageHeader, Spinner, Toggle } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { usePoll, type Resource } from "../../lib/immo";

const DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const SKILLS: [string, string][] = [["electricite", "Électricité"], ["photovoltaique", "Photovoltaïque"], ["maintenance", "Maintenance"]];
/** Deux plages par jour : matin et après-midi ; l'écart entre elles est la pause. */
type Grid = [string, string, string, string][];
const toGrid = (h: Resource["weekly_hours"]): Grid => DAYS.map((_, d) => [h[d]?.[0]?.[0] ?? "", h[d]?.[0]?.[1] ?? "", h[d]?.[1]?.[0] ?? "", h[d]?.[1]?.[1] ?? ""]);
const toHours = (g: Grid) => Object.fromEntries(g.map((r, d) => [String(d), [[r[0], r[1]], [r[2], r[3]]].filter(([a, b]) => a && b)]).filter(([, v]) => (v as unknown[]).length));
const DEFAULT_GRID: Grid = DAYS.map((_, d) => (d === 0 ? ["", "", "", ""] : ["08:00", "12:00", "13:00", "17:00"]));

function Editor({ r, onDone }: { r: Resource | null; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ full_name: r?.full_name ?? "", role: r?.role ?? "agent", phone: r?.phone ?? "", zones: r?.zones.join(", ") ?? "", skills: r?.skills ?? [], is_active: r?.is_active ?? true });
  const [grid, setGrid] = useState<Grid>(r ? toGrid(r.weekly_hours) : DEFAULT_GRID);
  const [abs, setAbs] = useState({ from: "", to: "" });
  const [saving, setSaving] = useState(false);
  async function run(p: Promise<unknown>, done = true) {
    setSaving(true);
    try { await p; toast("Enregistré."); if (done) onDone(); } catch (e) { toast(errorMessage(e), "error"); } finally { setSaving(false); }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const body = { full_name: f.full_name, role: f.role, phone: f.phone || null, zones: f.zones.split(",").map((z) => z.trim()).filter(Boolean), skills: f.role === "technician" ? f.skills : [], weekly_hours: toHours(grid), is_active: f.is_active };
    void run(r ? api.patch(`/resources/${r.id}`, body) : api.post("/resources", body));
  }
  return (
    <form onSubmit={submit} className="card space-y-3">
      <input className="input" aria-label="Nom" placeholder="Nom complet" required value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
      <select className="input" aria-label="Rôle" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Resource["role"] })}><option value="agent">Agent immobilier</option><option value="technician">Technicien</option></select>
      <input className="input" aria-label="Téléphone" placeholder="Téléphone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      <input className="input" aria-label="Zones" placeholder="Zones, séparées par des virgules (Logpom, Logbessou)" value={f.zones} onChange={(e) => setF({ ...f, zones: e.target.value })} />
      {f.role === "technician" && <div className="flex flex-wrap gap-3">{SKILLS.map(([v, l]) => <label key={v} className="flex min-h-[44px] items-center gap-2"><input type="checkbox" checked={f.skills.includes(v)} onChange={(e) => setF({ ...f, skills: e.target.checked ? [...f.skills, v] : f.skills.filter((s) => s !== v) })} />{l}</label>)}</div>}
      <fieldset className="space-y-2"><legend className="font-bold">Horaires (matin, après-midi)</legend>
        {DAYS.map((day, d) => <div key={day}><span className="text-sm font-semibold">{day}</span><div className="grid grid-cols-4 gap-1">{[0, 1, 2, 3].map((i) =>
          <input key={i} type="time" className="input px-1" aria-label={`${day} ${["début matin", "fin matin", "début après-midi", "fin après-midi"][i]}`} value={grid[d][i]} onChange={(e) => setGrid(grid.map((row, j) => j === d ? row.map((v, k) => (k === i ? e.target.value : v)) as Grid[number] : row))} />)}</div></div>)}
      </fieldset>
      <div className="flex items-center gap-3"><b className="flex-1">Active</b><Toggle checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label="Active" /></div>
      <button className="btn-primary w-full" disabled={saving}>Enregistrer</button>
      {r && <fieldset className="space-y-2"><legend className="font-bold">Absences et congés</legend>
        {r.absences?.map((a) => <div key={a.id} className="flex items-center justify-between gap-2 text-sm"><span>{fmtDateTime(a.starts_at)} → {fmtDateTime(a.ends_at)}</span><button type="button" className="btn-secondary btn-sm" onClick={() => void run(api.del(`/absences/${a.id}`))}>Retirer</button></div>)}
        <input type="date" className="input" aria-label="Absent du" value={abs.from} onChange={(e) => setAbs({ ...abs, from: e.target.value })} />
        <input type="date" className="input" aria-label="Absent jusqu'au (inclus)" value={abs.to} onChange={(e) => setAbs({ ...abs, to: e.target.value })} />
        <button type="button" className="btn-secondary w-full" disabled={!abs.from || !abs.to || abs.to < abs.from || saving} onClick={() => void run(api.post(`/resources/${r.id}/absences`, { starts_at: `${abs.from}T00:00:00+01:00`, ends_at: `${abs.to}T23:59:00+01:00` }))}>Ajouter l'absence</button>
        <p className="hint">Les rendez-vous déjà pris pendant cette période ne sont pas annulés : déplacez-les.</p>
      </fieldset>}
    </form>
  );
}

export default function ResourcesPage() {
  const { data, error, reload } = usePoll<Resource[]>("/resources");
  const [open, setOpen] = useState<string | null>(null);
  const done = () => { setOpen(null); reload(); };
  return (
    <>
      <PageHeader title="Équipe et zones" action={<button className="btn-primary btn-sm" onClick={() => setOpen("new")}>Ajouter</button>} />
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && !error && <Spinner />}
      {open === "new" && <div className="mb-3"><Editor r={null} onDone={done} /></div>}
      <div className="grid gap-3">{data?.map((r) => (
        <div key={r.id}>
          <button className="card w-full text-left" onClick={() => setOpen(open === r.id ? null : r.id)}>
            <b className="block">{r.full_name}{!r.is_active && " (inactif)"}</b><span className="text-sm text-slate-600">{r.role === "agent" ? "Agent" : "Technicien"} · {r.zones.join(", ") || "toutes zones"}</span>
          </button>
          {open === r.id && <Editor r={r} onDone={done} />}
        </div>))}</div>
    </>
  );
}
