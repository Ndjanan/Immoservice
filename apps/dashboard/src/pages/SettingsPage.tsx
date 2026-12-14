import { CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthProvider";
import OpeningHoursEditor from "../components/OpeningHoursEditor";
import { useSummary } from "../components/SummaryContext";
import { useToast } from "../components/toast";
import { Badge, Button, ErrorBox, Field, PageHeader, Spinner, Toggle } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { phoneDisplay } from "../lib/format";
import type { Bot, Business, WhatsappInfo } from "../lib/types";
import { useAsync } from "../lib/useAsync";

interface SettingsData { business: Business; bot: Bot | null; whatsapp: WhatsappInfo | null }

export default function SettingsPage() {
  const toast = useToast();
  const { refreshMe, signOut } = useAuth();
  const { reload: reloadSummary } = useSummary();
  const { data, error, loading, reload } = useAsync(() => api.get<SettingsData>("/me"), []);
  const [f, setF] = useState({ business_name: "", phone: "", city: "", address: "", welcome_message: "" });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toggling, setToggling] = useState(false);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    if (!data) return;
    const m = data.business;
    setF({ business_name: m.business_name, phone: phoneDisplay(m.phone), city: m.city ?? "", address: m.address ?? "", welcome_message: data.bot?.welcome_message ?? "" });
  }, [data]);
  // À l'ouverture (ou au retour de Zernio : ?connected=1) : si WhatsApp n'est pas marqué connecté, on vérifie chez Zernio.
  // Un numéro déjà connecté là-bas est alors relié automatiquement, sans rien faire.
  const waConnected = data?.whatsapp?.connected;
  useEffect(() => {
    if (!data || waConnected) return;
    let alive = true;
    api.get<{ connected: boolean }>("/whatsapp/status").then(async (st) => { if (alive && st.connected) { await refreshMe(); reload(); } }).catch(() => undefined);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!data, waConnected]);
  // Numéro connecté : on vérifie en douce (au plus 1 fois/heure côté serveur) que Zernio envoie bien les messages à l'assistant.
  useEffect(() => {
    if (waConnected) void api.post("/whatsapp/webhook", {}).catch(() => undefined);
  }, [waConnected]);
  const [repairing, setRepairing] = useState(false);
  async function repairWebhook() {
    setRepairing(true);
    try { await api.post("/whatsapp/webhook", { force: true }); toast("Réception des messages vérifiée et réparée."); }
    catch (err) { toast(errorMessage(err), "error"); } finally { setRepairing(false); }
  }
  type DiagStep = { id: string; label: string; ok: boolean | null; detail: string; fix?: string };
  const [diag, setDiag] = useState<DiagStep[] | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  async function runDiag() {
    setDiagLoading(true);
    try { setDiag((await api.get<{ steps: DiagStep[] }>("/whatsapp/diagnostic")).steps); }
    catch (err) { toast(errorMessage(err), "error"); } finally { setDiagLoading(false); }
  }
  const up = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  async function save(e: FormEvent) {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (f.business_name.trim().length < 2) er.business_name = "Entrez le nom de l'agence.";
    if (data?.bot && !f.welcome_message.trim()) er.welcome_message = "Écrivez un message d'accueil.";
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      await api.patch("/settings", {
        business: { business_name: f.business_name.trim(), phone: f.phone, city: f.city, address: f.address },
        ...(data?.bot ? { bot: { welcome_message: f.welcome_message.trim() } } : {})
      });
      toast("Paramètres enregistrés."); await refreshMe(); reload();
    } catch (err) { toast(errorMessage(err), "error"); } finally { setSaving(false); }
  }

  async function toggleBot(enabled: boolean) {
    setToggling(true);
    try { await api.patch("/bot/enabled", { enabled }); toast(enabled ? "Votre assistant est activé." : "Votre assistant est en pause."); await refreshMe(); reload(); reloadSummary(); }
    catch (err) { toast(errorMessage(err), "error"); } finally { setToggling(false); }
  }

  async function connect() {
    setConnecting(true);
    try {
      const r = await api.post<{ url: string | null; connected?: boolean }>("/whatsapp/connect");
      if (r.connected || !r.url) { toast("Votre numéro WhatsApp est relié."); await refreshMe(); reload(); setConnecting(false); return; }
      window.location.assign(r.url);
    } catch (err) { toast(errorMessage(err), "error"); setConnecting(false); }
  }

  if (loading) return <Spinner />;
  if (error || !data) return <ErrorBox message={error ?? "Impossible de charger vos paramètres."} onRetry={reload} />;
  const bot = data.bot; const wa = data.whatsapp;

  return (
    <>
      <PageHeader title="Paramètres" subtitle="L'agence et son assistant." />

      <section className="card mb-4 flex items-center gap-3">
        <div className="min-w-0 flex-1"><b className="block text-lg">Assistant WhatsApp</b><span className="text-slate-700">{bot?.is_enabled ? "Actif : il répond à vos clients." : "En pause : il ne répond pas."}</span></div>
        <Toggle checked={!!bot?.is_enabled} onChange={toggleBot} disabled={toggling || !bot} label="Activer mon assistant" />
      </section>

      <section className="card mb-4 space-y-2">
        <div className="flex items-center justify-between gap-2"><b className="text-lg">WhatsApp</b>{wa?.connected ? <Badge tone="green">Connecté</Badge> : <Badge tone="orange">Non connecté</Badge>}</div>
        {wa?.connected ? <p>Numéro connecté : <b>{phoneDisplay(wa.phone_number)}</b></p> : <p className="text-slate-700">Connectez le numéro WhatsApp Business de l'agence pour que l'assistant puisse répondre.</p>}
        <Button className={wa?.connected ? "btn-secondary w-full" : "btn-primary w-full"} loading={connecting} onClick={connect}>{wa?.connected ? "Reconnecter mon numéro" : "Connecter mon WhatsApp"}</Button>
        {wa?.connected && <Button className="btn-ghost btn-sm w-full" loading={repairing} onClick={repairWebhook}>L'assistant ne répond pas ? Réparer la réception des messages</Button>}
        {wa?.connected && <Button className="btn-secondary btn-sm w-full" loading={diagLoading} onClick={runDiag}>Faire le diagnostic de mon assistant</Button>}
        {diag && (
          <ul className="grid gap-2" aria-label="Résultat du diagnostic">
            {diag.map((st) => (
              <li key={st.id} className={`rounded-xl border p-3 ${st.ok === false ? "border-red-200 bg-red-50" : st.ok ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-slate-50"}`}>
                <div className="flex items-start gap-2">
                  {st.ok === false ? <XCircle className="mt-0.5 shrink-0 text-red-600" size={20} /> : st.ok ? <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={20} /> : <CircleDashed className="mt-0.5 shrink-0 text-slate-500" size={20} />}
                  <div className="min-w-0"><b className="block">{st.label}</b><span className="text-sm text-slate-700">{st.detail}</span>{st.fix && <span className="mt-1 block text-sm font-semibold text-slate-900">→ {st.fix}</span>}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form onSubmit={save} noValidate className="space-y-4">
        <section className="card space-y-4"><h2 className="text-lg font-bold">L'agence</h2>
          <Field label="Nom" error={errors.business_name}>{(id, d) => <input id={id} aria-describedby={d} className="input" value={f.business_name} onChange={(e) => up("business_name", e.target.value)} />}</Field>
          <Field label="Téléphone">{(id) => <input id={id} className="input" inputMode="tel" value={f.phone} onChange={(e) => up("phone", e.target.value)} placeholder="6 77 12 34 56" />}</Field>
          <Field label="Ville">{(id) => <input id={id} className="input" value={f.city} onChange={(e) => up("city", e.target.value)} />}</Field>
          <Field label="Adresse" hint="Quartier et repère. L'assistant la donne aux clients.">{(id, d) => <input id={id} aria-describedby={d} className="input" value={f.address} onChange={(e) => up("address", e.target.value)} />}</Field>
          {bot && <Field label="Message d'accueil de l'assistant" error={errors.welcome_message}>{(id, d) => <textarea id={id} aria-describedby={d} className="input min-h-[90px] py-2" maxLength={500} value={f.welcome_message} onChange={(e) => up("welcome_message", e.target.value)} />}</Field>}
        </section>
        <Button type="submit" loading={saving} className="btn-primary w-full">Enregistrer</Button>
      </form>

      <section className="mt-6"><h2 className="mb-2 text-lg font-bold">Horaires d'ouverture</h2><OpeningHoursEditor /></section>
      <section className="mt-6 grid gap-2"><button className="btn-secondary" onClick={signOut}>Me déconnecter</button></section>
    </>
  );
}
