import { Link } from "react-router-dom";
import { EmptyState, PageHeader, Spinner } from "../../components/ui";
import { useNotifications } from "../../components/Notifications";
import PushButton from "../../components/PushButton";
import { timeAgo } from "../../lib/format";

export default function NotificationsPage() {
  const { items, unread, markRead } = useNotifications();
  return (
    <>
      <PageHeader title="Notifications" action={unread > 0 ? <button className="btn-secondary btn-sm" onClick={() => void markRead()}>Tout marquer lu</button> : undefined} />
      <div className="mb-3"><PushButton /></div>
      {!items && <Spinner />}
      {items?.length === 0 && <EmptyState title="Aucune notification" />}
      <div className="grid gap-2">{items?.map((n) => (
        <Link key={n.id} onClick={() => void markRead([n.id])} to={n.appointment_id ? "/rendez-vous" : n.lead_id ? "/prospects" : n.conversation_id ? `/conversations/${n.conversation_id}` : "/notifications"}
          className={`card block ${n.read_at ? "opacity-70" : "border-l-4 border-l-brand-700"}`}>
          <b className="block">{n.title}</b><span className="block text-sm">{n.body}</span><span className="text-xs text-slate-600">{timeAgo(n.created_at)}</span>
        </Link>))}</div>
    </>
  );
}
