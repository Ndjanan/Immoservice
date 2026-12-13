import { useState } from "react";
import { ErrorBox, PageHeader, Spinner } from "../../components/ui";
import { usePoll } from "../../lib/immo";

interface Stats { conversations: number; visit_requests: number; interventions: number; confirmed: number }

export default function StatsPage() {
  const [days, setDays] = useState(30);
  const { data, error, reload } = usePoll<Stats>(`/immo/stats?days=${days}`);
  return (
    <>
      <PageHeader title="Statistiques" />
      <select className="input mb-3" aria-label="Période" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option></select>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && !error && <Spinner />}
      {data && <div className="grid grid-cols-2 gap-3">{([["Conversations", data.conversations], ["Demandes de visite", data.visit_requests], ["Interventions", data.interventions], ["Rendez-vous confirmés", data.confirmed]] as const).map(([l, n]) =>
        <div key={l} className="card"><strong className="block text-3xl font-extrabold">{n}</strong><span className="text-sm font-medium">{l}</span></div>)}</div>}
    </>
  );
}
