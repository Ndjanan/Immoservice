import { CalendarCheck, ChevronRight, MessageCircle, UserPlus } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import ApptCard from "../components/ApptCard";
import { EmptyState, ErrorBox, Spinner } from "../components/ui";
import { fmtDayLong } from "../lib/format";
import { usePoll, type Appt, type Resource } from "../lib/immo";

interface Home { today: Appt[]; to_confirm: number; new_leads: number; waiting_messages: number }

export default function HomePage() {
  const { data, error, reload } = usePoll<Home>("/immo/home");
  const { data: resources } = usePoll<Resource[]>("/resources");
  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Spinner />;
  const todo = data.to_confirm + data.new_leads + data.waiting_messages;
  const stat = (to: string, n: number, label: string, icon: ReactNode) => (
    <Link to={to} className={`card group relative flex flex-col gap-3 !p-4 ${n > 0 ? "ring-2 ring-sun/70" : ""}`}>
      <span className={`grid h-10 w-10 place-items-center rounded-xl ${n > 0 ? "bg-sun text-navy" : "bg-slate-100 text-slate-500"}`}>{icon}</span>
      <span><strong className="block text-4xl font-extrabold leading-none tracking-tight">{n}</strong><span className="mt-1.5 block text-sm font-semibold text-slate-700">{label}</span></span>
      <ChevronRight size={18} className="absolute right-3 top-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-700" />
    </Link>
  );
  return (
    <>
      <section className="hero-grad mb-4 rounded-[24px] p-6 text-white">
        <p className="text-sm font-semibold capitalize text-[#B9D3CA]">{fmtDayLong(new Date())}</p>
        <h1 className="mt-1 text-[34px] font-extrabold leading-none tracking-[-.04em]">Aujourd'hui</h1>
        <p className="mt-3 max-w-sm text-[#B9D3CA]">{todo === 0 ? "Rien n'attend votre réponse. Profitez-en." : `${todo} chose${todo > 1 ? "s" : ""} à traiter, des plus urgentes aux moins urgentes ci-dessous.`}</p>
      </section>
      <div className="mb-6 grid grid-cols-3 gap-3">
        {stat("/rendez-vous", data.to_confirm, "À confirmer", <CalendarCheck size={20} />)}
        {stat("/prospects", data.new_leads, "Nouveaux prospects", <UserPlus size={20} />)}
        {stat("/conversations", data.waiting_messages, "Messages en attente", <MessageCircle size={20} />)}
      </div>
      <h2 className="mb-3 text-xl font-extrabold">Rendez-vous du jour</h2>
      {data.today.length === 0 ? <EmptyState title="Aucun rendez-vous aujourd'hui" /> : <div className="grid gap-3">{data.today.map((a) => <ApptCard key={a.id} a={a} resources={resources ?? []} onChange={reload} />)}</div>}
    </>
  );
}
