import { BarChart3, Bell, Users } from "lucide-react";
import InstallButton from "../components/InstallButton";
import { useNotifications } from "../components/Notifications";
import { IMMO } from "../lib/features";
import { CalendarDays, ChevronRight, CircleHelp, CreditCard, LogOut, Settings, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { PageHeader } from "../components/ui";

export default function MorePage() {
  const { me, signOut } = useAuth();
  const { unread } = useNotifications();
  const items = [
    ...(IMMO ? [
      { to: "/notifications", label: unread ? `Notifications (${unread})` : "Notifications", icon: Bell },
      { to: "/prospects", label: "Prospects", icon: Users },
      { to: "/equipe", label: "Équipe, horaires et zones", icon: Users },
      { to: "/statistiques", label: "Statistiques", icon: BarChart3 }
    ] : []),
    { to: "/rendez-vous", label: "Rendez-vous et horaires", icon: CalendarDays },
    { to: "/faq", label: "Questions fréquentes (FAQ)", icon: CircleHelp },
    { to: "/parametres", label: "Paramètres de mon assistant", icon: Settings }
  ];
  return (
    <>
      <PageHeader title="Plus" subtitle={me?.business?.business_name} />
      <div className="grid gap-2">
        {IMMO && <InstallButton />}
        {items.map(({ to, label, icon: Icon }) => (
          <Link key={to} to={to} className="card flex min-h-[60px] items-center gap-3 font-semibold"><Icon className="text-brand-700" size={22} />{label}<ChevronRight className="ml-auto text-slate-400" size={20} /></Link>
        ))}
        <button onClick={signOut} className="btn-secondary mt-3"><LogOut size={18} /> Me déconnecter</button>
      </div>
    </>
  );
}
