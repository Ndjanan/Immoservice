import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import ApptCard from "../../components/ApptCard";
import { EmptyState, ErrorBox, PageHeader, Spinner } from "../../components/ui";
import { addDays, fmtDayLong, startOfDayWat, startOfWeekWat } from "../../lib/format";
import { usePoll, type Appt, type Resource } from "../../lib/immo";

export default function AgendaPage() {
  const [view, setView] = useState<"day" | "week">("day");
  const [date, setDate] = useState(() => startOfDayWat(new Date()));
  const [who, setWho] = useState("");
  const [kind, setKind] = useState("");
  const from = view === "day" ? date : startOfWeekWat(date);
  const to = addDays(from, view === "day" ? 1 : 7);
  const qs = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), ...(who ? { resource_id: who } : {}), ...(kind ? { kind } : {}) });
  const { data, error, reload } = usePoll<{ appointments: Appt[]; pending: Appt[] }>(`/immo/appointments?${qs}`);
  const { data: resources } = usePoll<Resource[]>("/resources");
  const card = (a: Appt) => <ApptCard key={a.id} a={a} resources={resources ?? []} onChange={reload} />;
  const step = view === "day" ? 1 : 7;

  return (
    <>
      <PageHeader title="Rendez-vous" />
      {!!data?.pending.length && <section className="mb-6"><h2 className="mb-2 text-lg font-bold">À confirmer</h2><div className="grid gap-3">{data.pending.map(card)}</div></section>}
      <div className="mb-3 grid grid-cols-3 gap-2">
        <select className="input" aria-label="Vue" value={view} onChange={(e) => setView(e.target.value as "day" | "week")}><option value="day">Jour</option><option value="week">Semaine</option></select>
        <select className="input" aria-label="Personne" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Toute l'équipe</option>{resources?.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}</select>
        <select className="input" aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Tous types</option><option value="visit">Visites</option><option value="intervention">Interventions</option></select>
      </div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <button className="btn-secondary btn-sm" aria-label="Précédent" onClick={() => setDate(addDays(date, -step))}><ChevronLeft size={18} /></button>
        <b className="text-center capitalize">{view === "day" ? fmtDayLong(date) : `Semaine du ${fmtDayLong(from)}`}</b>
        <button className="btn-secondary btn-sm" aria-label="Suivant" onClick={() => setDate(addDays(date, step))}><ChevronRight size={18} /></button>
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && !error && <Spinner />}
      {data && (data.appointments.length === 0 ? <EmptyState title="Aucun rendez-vous sur cette période" /> : <div className="grid gap-3">{data.appointments.map(card)}</div>)}
    </>
  );
}
