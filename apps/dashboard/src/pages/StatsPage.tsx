import { CalendarCheck, MessageCircle, Wrench, Home } from "lucide-react";
import { useState } from "react";
import { ErrorBox, PageHeader, Spinner } from "../components/ui";
import { usePoll } from "../lib/immo";

interface Stats { conversations: number; visit_requests: number; interventions: number; confirmed: number }

export default function StatsPage() {
  const [days, setDays] = useState(30);
  const { data, error, reload } = usePoll<Stats>(`/immo/stats?days=${days}`);
  const rows = data ? ([["Conversations", data.conversations, MessageCircle], ["Demandes de visite", data.visit_requests, Home], ["Interventions", data.interventions, Wrench], ["Rendez-vous confirmés", data.confirmed, CalendarCheck]] as const) : [];
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <>
      <PageHeader title="Statistiques" subtitle={`Activité des ${days} derniers jours.`} />
      <select className="input mb-4" aria-label="Période" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option></select>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && !error && <Spinner />}
      {data && <div className="grid grid-cols-2 gap-3">{rows.map(([l, n, Icon]) => (
        <div key={l} className="card flex flex-col gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon size={20} /></span>
          <span><strong className="block text-4xl font-extrabold leading-none tracking-tight">{n}</strong><span className="mt-1.5 block text-sm font-semibold text-slate-700">{l}</span></span>
          <i aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-slate-100"><b className="block h-full rounded-full bg-sun" style={{ width: `${Math.max(4, (n / max) * 100)}%` }} /></i>
        </div>))}</div>}
    </>
  );
}
