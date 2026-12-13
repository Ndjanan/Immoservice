import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import LoginPage from "./auth/LoginPage";
import Layout from "./components/Layout";
import { ToastProvider } from "./components/toast";
import { ErrorBox, Spinner } from "./components/ui";
import { isSupabaseConfigured } from "./lib/supabase";
import { COMMERCE, IMMO } from "./lib/features";
import ImmoCatalogPage from "./pages/ImmoCatalogPage";
import ImmoFormPage from "./pages/ImmoFormPage";
import AppointmentsPage from "./pages/AppointmentsPage";
import CatalogFormPage from "./pages/CatalogFormPage";
import CatalogPage from "./pages/CatalogPage";
import ConversationThreadPage from "./pages/ConversationThreadPage";
import ConversationsPage from "./pages/ConversationsPage";
import FaqPage from "./pages/FaqPage";
import HomePage from "./pages/HomePage";
import MorePage from "./pages/MorePage";
import OnboardingPage from "./pages/OnboardingPage";
import OrderDetailPage from "./pages/OrderDetailPage";
import OrdersPage from "./pages/OrdersPage";
import SettingsPage from "./pages/SettingsPage";
import ImmoHomePage from "./pages/immo/ImmoHomePage";
import AgendaPage from "./pages/immo/AgendaPage";
import LeadsPage from "./pages/immo/LeadsPage";
import NotificationsPage from "./pages/immo/NotificationsPage";
import ResourcesPage from "./pages/immo/ResourcesPage";
import StatsPage from "./pages/immo/StatsPage";


function ConfigMissing() {
  return (
    <main className="mx-auto max-w-lg p-6">
      <h1 className="text-2xl font-extrabold">Configuration manquante</h1>
      <p className="mt-2">Renseignez <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code> dans <code>apps/dashboard/.env</code> (voir <code>.env.example</code>), puis relancez.</p>
    </main>
  );
}

/** Barrière : connexion obligatoire ; sans commerce -> parcours de démarrage. */
function RequireAuth() {
  const { session, loading, me, meError, refreshMe } = useAuth();
  if (loading) return <Spinner />;
  if (!session) return <Navigate to="/connexion" replace />;
  if (meError && !me) return <div className="mx-auto max-w-md p-5"><ErrorBox message={meError} onRetry={() => void refreshMe()} /></div>;
  if (!me) return <Spinner label="Ouverture de votre espace…" />;
  return <Outlet />;
}

function RequireBusiness() {
  const { me } = useAuth();
  return me?.business ? <Outlet /> : <Navigate to="/demarrage" replace />;
}

export default function App() {
  if (!isSupabaseConfigured) return <ConfigMissing />;
  return (
    <AuthProvider>
      <ToastProvider>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/connexion" element={<LoginPage />} />
            <Route element={<RequireAuth />}>
              <Route path="/demarrage" element={<OnboardingPage />} />
              <Route element={<RequireBusiness />}>
                <Route element={<Layout />}>
                  <Route index element={IMMO ? <ImmoHomePage /> : <HomePage />} />
                  {IMMO && <><Route path="prospects" element={<LeadsPage />} /><Route path="notifications" element={<NotificationsPage />} /><Route path="equipe" element={<ResourcesPage />} /><Route path="statistiques" element={<StatsPage />} /></>}
                  <Route path="catalogue" element={IMMO ? <ImmoCatalogPage /> : <CatalogPage />} />
                  <Route path="catalogue/nouveau" element={IMMO ? <ImmoFormPage /> : <CatalogFormPage />} />
                  <Route path="catalogue/:id" element={IMMO ? <ImmoFormPage /> : <CatalogFormPage />} />
                  <Route path="faq" element={<FaqPage />} />
                  {COMMERCE && <Route path="commandes" element={<OrdersPage />} />}
                  {COMMERCE && <Route path="commandes/:id" element={<OrderDetailPage />} />}
                  <Route path="rendez-vous" element={IMMO ? <AgendaPage /> : <AppointmentsPage />} />
                  <Route path="conversations" element={<ConversationsPage />} />
                  <Route path="conversations/:id" element={<ConversationThreadPage />} />
                  <Route path="parametres" element={<SettingsPage />} />
                  <Route path="plus" element={<MorePage />} />
                </Route>
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </ToastProvider>
    </AuthProvider>
  );
}
