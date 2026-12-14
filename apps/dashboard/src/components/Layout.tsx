import { BarChart3, Bell, CalendarDays, CircleHelp, LayoutDashboard, LogOut, MessageCircle, MoreHorizontal, Package, Settings, UserPlus, Users } from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { BRAND, BRAND_INITIAL } from "../lib/brand";
import "./InstallButton";
import { NotificationsProvider, useNotifications } from "./Notifications";
import { SummaryProvider, useSummary } from "./SummaryContext";

const mainTabs: { to: string; label: string; icon: typeof CalendarDays; end?: boolean }[] = [
  { to: "/", label: "Accueil", icon: LayoutDashboard, end: true },
  { to: "/rendez-vous", label: "Rendez-vous", icon: CalendarDays },
  { to: "/conversations", label: "Messages", icon: MessageCircle },
  { to: "/catalogue", label: "Catalogue", icon: Package },
  { to: "/plus", label: "Plus", icon: MoreHorizontal }
];
const sideExtra: typeof mainTabs = [
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/prospects", label: "Prospects", icon: UserPlus },
  { to: "/equipe", label: "Équipe et zones", icon: Users },
  { to: "/statistiques", label: "Statistiques", icon: BarChart3 },
  { to: "/faq", label: "Questions (FAQ)", icon: CircleHelp },
  { to: "/parametres", label: "Paramètres", icon: Settings }
];

function Dot({ n }: { n: number }) {
  return n > 0 ? <span aria-label={`${n} à traiter`} className="absolute -right-2 -top-1 grid h-5 min-w-[20px] place-items-center rounded-full bg-red-600 px-1 text-xs font-bold text-white">{n > 9 ? "9+" : n}</span> : null;
}

function Shell() {
  const { me, signOut } = useAuth();
  const { summary } = useSummary();
  const { unread } = useNotifications();
  const badge = (to: string) => (to === "/notifications" || to === "/plus" ? unread : to === "/conversations" ? summary?.handover_waiting ?? 0 : 0);
  const side = [...mainTabs.filter((t) => t.to !== "/plus"), ...sideExtra];
  const mark = <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-brand-700 text-lg font-extrabold text-white">{BRAND_INITIAL}<i className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-navy bg-sun" /></span>;

  return (
    <div className="min-h-screen md:flex">
      {/* Menu latéral : ordinateur et tablette */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-navy p-4 text-[#B9D3CA] md:flex">
        <div className="mb-5 flex items-center gap-2.5 px-2">{mark}<span className="truncate text-xl font-extrabold tracking-tight text-white">{BRAND}</span></div>
        <div className="mb-5 rounded-2xl border border-white/10 bg-white/[0.07] px-3.5 py-3"><b className="block truncate text-white">{me?.business?.business_name}</b><span className="mt-0.5 flex items-center gap-2 text-sm"><i className={`h-2 w-2 rounded-full ${me?.bot?.is_enabled ? "bg-sun shadow-[0_0_0_3px_rgb(var(--sun-rgb)/.25)]" : "bg-slate-500"}`} />{me?.bot?.is_enabled ? "Assistant actif" : "Assistant en pause"}</span></div>
        <nav className="grid gap-1" aria-label="Navigation principale">
          {side.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `relative flex min-h-[46px] items-center gap-3 rounded-xl px-3 font-semibold transition ${isActive ? "bg-white/[0.12] text-white" : "hover:bg-white/[0.07] hover:text-white"}`}>
              {({ isActive }) => <>{isActive && <i className="absolute -left-4 top-2.5 h-6 w-1.5 rounded-r-full bg-sun" />}<span className="relative"><Icon size={20} className={isActive ? "text-sun" : ""} /><Dot n={badge(to)} /></span>{label}</>}
            </NavLink>
          ))}
        </nav>
        <button onClick={signOut} className="btn mt-auto border-[1.5px] border-white/20 text-white hover:bg-white/10"><LogOut size={18} /> Me déconnecter</button>
      </aside>

      <div className="min-w-0 flex-1 md:ml-64">
        {/* En-tête (téléphone) */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2.5 bg-navy px-4 md:hidden">
          {mark}<span className="truncate text-lg font-extrabold tracking-tight text-white">{BRAND}</span>
          <span className="ml-auto flex items-center gap-2 text-xs font-semibold text-[#B9D3CA]"><i className={`h-2 w-2 rounded-full ${me?.bot?.is_enabled ? "bg-sun" : "bg-slate-500"}`} />{me?.bot?.is_enabled ? "Assistant actif" : "En pause"}</span>
        </header>
        <main className="mx-auto w-full max-w-3xl px-4 pb-28 pt-5 md:px-8 md:pb-10 md:pt-8"><Outlet /></main>
      </div>

      {/* Barre du bas : téléphone (pouce) */}
      <nav aria-label="Navigation principale" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {mainTabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `relative flex min-h-[64px] flex-col items-center justify-center gap-0.5 text-xs font-semibold ${isActive ? "text-brand-800" : "text-slate-600"}`}>
            {({ isActive }) => <>{isActive && <i className="absolute inset-x-5 top-0 h-1 rounded-b-full bg-sun" />}<span className="relative"><Icon size={24} /><Dot n={badge(to)} /></span>{label}</>}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export default function Layout() {
  return <SummaryProvider><NotificationsProvider><Shell /></NotificationsProvider></SummaryProvider>;
}
