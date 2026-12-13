import { Link } from "react-router-dom";
import ApptCard from "../../components/ApptCard";
import { EmptyState, ErrorBox, PageHeader, Spinner } from "../../components/ui";
import { usePoll, type Appt, type Resource } from "../../lib/immo";

interface Home { today: Appt[]; to_confirm: number; new_leads: number; waiting_messages: number }

export default function ImmoHomePage() {
  const { data, error, reload } = usePoll<Home>("/immo/home");
  const { data: resources } = usePoll<Resource[]>("/resources");
  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Spinner />;
  const stat = (to: string, n: number, label: string) => <Link to={to} className="card"><strong className="block text-3xl font-extrabold">{n}</strong><span className="text-sm font-medium">{label}</span></Link>;
  return (
    <>
      <PageHeader title="Aujourd'hui" />
      <div className="mb-5 grid grid-cols-3 gap-3">
        {stat("/rendez-vous", data.to_confirm, "À confirmer")}
        {stat("/prospects", data.new_leads, "Nouveaux prospects")}
        {stat("/conversations", data.waiting_messages, "Messages en attente")}
      </div>
      <h2 className="mb-2 text-lg font-bold">Rendez-vous du jour</h2>
      {data.today.length === 0 ? <EmptyState title="Aucun rendez-vous aujourd'hui" /> : <div className="grid gap-3">{data.today.map((a) => <ApptCard key={a.id} a={a} resources={resources ?? []} onChange={reload} />)}</div>}
    </>
  );
}
