import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import LoginPage from "./auth/LoginPage";
import Layout from "./components/Layout";
import { ToastProvider } from "./components/toast";
import { ErrorBox, Spinner } from "./components/ui";
import { isSupabaseConfigured } from "./lib/supabase";
import AgendaPage from "./pages/AgendaPage";
import CatalogFormPage from "./pages/CatalogFormPage";
import CatalogPage from "./pages/CatalogPage";
import ConversationThreadPage from "./pages/ConversationThreadPage";
import ConversationsPage from "./pages/ConversationsPage";
import FaqPage from "./pages/FaqPage";
import HomePage from "./pages/HomePage";
import LeadsPage from "./pages/LeadsPage";
import MorePage from "./pages/MorePage";
import NotificationsPage from "./pages/NotificationsPage";
import ResourcesPage from "./pages/ResourcesPage";
import SettingsPage from "./pages/SettingsPage";
import StatsPage from "./pages/StatsPage";

function ConfigMissing() {
  return (
    <main className="mx-auto max-w-lg p-6">
      <h1 className="text-2xl font-extrabold">Configuration manquante</h1>
      <p className="mt-2">Renseignez <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code> dans <code>apps/dashboard/.env</code>, puis relancez.</p>
    </main>
  );
}

/** Connexion obligatoire, et compte membre de l'agence. */
function RequireTeam() {
  const { session, loading, me, meError, refreshMe, signOut } = useAuth();
  if (loading) return <Spinner />;
  if (!session) return <Navigate to="/connexion" replace />;
  if (meError && !me) return <div className="mx-auto max-w-md p-5"><ErrorBox message={meError} onRetry={() => void refreshMe()} /></div>;
  if (!me) return <Spinner label="Ouverture…" />;
  if (!me.business) return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <h1 className="text-2xl font-extrabold">Accès non autorisé</h1>
      <p>Ce compte ne fait pas partie de l'équipe. Demandez au responsable de vous ajouter.</p>
      <button className="btn-secondary w-full" onClick={signOut}>Me déconnecter</button>
    </main>
  );
  return <Outlet />;
}

export default function App() {
  if (!isSupabaseConfigured) return <ConfigMissing />;
  return (
    <AuthProvider>
      <ToastProvider>
        <Routes>
          <Route path="/connexion" element={<LoginPage />} />
          <Route element={<RequireTeam />}>
            <Route element={<Layout />}>
              <Route index element={<HomePage />} />
              <Route path="rendez-vous" element={<AgendaPage />} />
              <Route path="conversations" element={<ConversationsPage />} />
              <Route path="conversations/:id" element={<ConversationThreadPage />} />
              <Route path="catalogue" element={<CatalogPage />} />
              <Route path="catalogue/nouveau" element={<CatalogFormPage />} />
              <Route path="catalogue/:id" element={<CatalogFormPage />} />
              <Route path="prospects" element={<LeadsPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="equipe" element={<ResourcesPage />} />
              <Route path="statistiques" element={<StatsPage />} />
              <Route path="faq" element={<FaqPage />} />
              <Route path="parametres" element={<SettingsPage />} />
              <Route path="plus" element={<MorePage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ToastProvider>
    </AuthProvider>
  );
}
