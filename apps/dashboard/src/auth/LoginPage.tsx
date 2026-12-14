import { KeyRound, MessageCircle, ShieldCheck, Smartphone } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { Button, Field } from "../components/ui";
import { authPhoneEnabled, supabase } from "../lib/supabase";
import { useAuth } from "./AuthProvider";
import { BRAND, BRAND_INITIAL } from "../lib/brand";
import Facade from "../components/Facade";

/** « code » = code à usage unique par e-mail · « password » = e-mail + mot de passe (secours admin) · « phone » = code par SMS. */
type Mode = "code" | "password" | "phone";

/** Convertit un numéro saisi à la camerounaise en +237… (même règle que l'API). */
export function normalizePhone(input: string): string | null {
  const s = input.replace(/[\s.\-()]/g, "");
  if (/^6\d{8}$/.test(s)) return `+237${s}`;
  if (/^237\d{9}$/.test(s)) return `+${s}`;
  return /^\+\d{8,15}$/.test(s) ? s : null;
}

const friendly = (m: string) =>
  /rate limit|too many|security purposes/i.test(m) ? "Trop de tentatives. Patientez une minute puis réessayez."
  : /invalid login|invalid credentials/i.test(m) ? "E-mail ou mot de passe incorrect."
  : /email not confirmed/i.test(m) ? "Cette adresse n'est pas encore confirmée. Utilisez le code reçu par e-mail."
  : /expired|invalid|token/i.test(m) ? "Ce code est incorrect ou a expiré. Demandez-en un nouveau."
  : "Connexion impossible pour le moment. Réessayez dans un instant.";

/** Quand on clique sur un LIEN de connexion périmé, Supabase renvoie l'erreur dans l'adresse (#error_description=…). */
function linkErrorFromUrl(): string | null {
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const q = new URLSearchParams(window.location.search);
  const code = h.get("error_code") || q.get("error_code");
  const desc = h.get("error_description") || q.get("error_description");
  if (!code && !desc) return null;
  return code === "otp_expired" ? "Ce lien a expiré ou a déjà été utilisé. Demandez un nouveau code ci-dessous." : "Le lien de connexion n'est plus valable. Demandez un nouveau code ci-dessous.";
}

/** Adresse où ramener la personne si elle clique sur le lien plutôt que de saisir le code (doit figurer dans Supabase > URL Configuration). */
const redirectTo = () => `${window.location.origin}${import.meta.env.BASE_URL}`;

const tabLabel: Record<Mode, string> = { code: "Code par e-mail", password: "Mot de passe", phone: "Téléphone" };

export default function LoginPage() {
  const { session, loading } = useAuth();
  const [mode, setMode] = useState<Mode>("code");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { const e = linkErrorFromUrl(); if (e) { setError(e); window.history.replaceState(null, "", window.location.pathname); } }, []);

  if (!loading && session) return <Navigate to="/" replace />;

  const isEmail = mode !== "phone";
  const target = isEmail ? identifier.trim().toLowerCase() : normalizePhone(identifier);
  const modes: Mode[] = authPhoneEnabled ? ["code", "password", "phone"] : ["code", "password"];

  function switchMode(m: Mode) { setMode(m); setIdentifier(""); setPassword(""); setCode(""); setError(null); setSent(false); }

  function validTarget(): boolean {
    if (!target || (isEmail && !/^\S+@\S+\.\S+$/.test(target))) { setError(isEmail ? "Entrez une adresse e-mail valide." : "Entrez un numéro valide, par exemple 6 77 12 34 56."); return false; }
    return true;
  }

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!validTarget()) return;
    setBusy(true);
    const { error: err } = await supabase.auth.signInWithOtp(isEmail ? { email: target!, options: { emailRedirectTo: redirectTo() } } : { phone: target! });
    setBusy(false);
    if (err) setError(friendly(err.message)); else setSent(true);
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^\d{6,8}$/.test(code.trim())) { setError("Entrez le code reçu (des chiffres uniquement)."); return; }
    setBusy(true);
    const { error: err } = await supabase.auth.verifyOtp(isEmail ? { email: target!, token: code.trim(), type: "email" } : { phone: target!, token: code.trim(), type: "sms" });
    setBusy(false);
    if (err) setError(friendly(err.message)); // en cas de succès, onAuthStateChange redirige tout seul
  }

  async function signInWithPassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!validTarget()) return;
    if (!password) { setError("Entrez votre mot de passe."); return; }
    setBusy(true);
    const { error: err } = await supabase.auth.signInWithPassword({ email: target!, password });
    setBusy(false);
    if (err) setError(friendly(err.message));
  }

  const formCls = "card space-y-4 !rounded-[20px] !p-6 shadow-soft";

  return (
    <main className="min-h-screen bg-slate-50 md:grid md:grid-cols-[1.05fr_.95fr]">
      {/* Panneau sombre : l'immeuble s'allume fenêtre après fenêtre */}
      <section className="hero-grad relative flex flex-col overflow-hidden px-7 pb-0 pt-8 text-white md:min-h-screen md:px-12 md:pt-12">
        <div className="flex items-center gap-3"><span className="relative grid h-11 w-11 place-items-center rounded-[13px] bg-brand-700 text-xl font-extrabold">{BRAND_INITIAL}<i className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-navy bg-sun" /></span><span className="text-2xl font-extrabold tracking-tight">{BRAND}</span></div>
        <h1 className="mt-10 max-w-md text-4xl font-extrabold leading-[1.02] tracking-[-.045em] md:text-6xl">Connexion à votre espace</h1>
        <p className="mt-4 max-w-sm text-lg text-[#B9D3CA]">Rendez-vous, biens et demandes au même endroit.</p>
        <ul className="mt-6 hidden gap-3 text-sm font-semibold md:grid">
          <li className="flex items-center gap-3"><i className="grid h-9 w-9 place-items-center rounded-full bg-sun text-navy"><MessageCircle size={18} /></i>Messages WhatsApp, rendez-vous et prospects réunis</li>
          <li className="flex items-center gap-3"><i className="grid h-9 w-9 place-items-center rounded-full border-[1.5px] border-white/30 text-white"><ShieldCheck size={18} /></i>Accès réservé à l’équipe</li>
        </ul>
        <Facade className="mt-auto max-h-[300px] w-full md:max-h-[420px]" />
      </section>

      <div className="mx-auto flex w-full max-w-md items-center px-5 py-10 md:min-h-screen md:py-12">
        <section className="w-full">
          {!sent && (
            <div className="mb-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))` }} role="tablist">
              {modes.map((m) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => switchMode(m)}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] border-[1.5px] px-2 text-sm font-bold transition ${mode === m ? "border-brand-700 bg-brand-700 text-white" : "border-slate-200 bg-white text-slate-900 hover:border-brand-700 hover:text-brand-700"}`}>
                  {m === "password" ? <KeyRound size={16} /> : m === "phone" ? <Smartphone size={16} /> : null}{tabLabel[m]}
                </button>
              ))}
            </div>
          )}

          {!sent && mode === "password" ? (
            <form onSubmit={signInWithPassword} className={formCls} noValidate>
              <Field label="Votre adresse e-mail" error={error}>
                {(id, d) => <input id={id} aria-describedby={d} className="input" type="email" autoComplete="email" inputMode="email" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="vous@exemple.com" />}
              </Field>
              <Field label="Mot de passe">
                {(id) => <input id={id} className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
              </Field>
              <Button type="submit" loading={busy} className="btn-primary w-full">Me connecter</Button>
            </form>
          ) : !sent ? (
            <form onSubmit={sendCode} className={formCls} noValidate>
              <Field label={isEmail ? "Votre adresse e-mail" : "Votre numéro de téléphone"} hint="Nous vous envoyons un code à usage unique : pas de mot de passe à retenir." error={error}>
                {(id, d) => <input id={id} aria-describedby={d} className="input" autoComplete={isEmail ? "email" : "tel"} inputMode={isEmail ? "email" : "tel"} value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder={isEmail ? "vous@exemple.com" : "6 77 12 34 56"} />}
              </Field>
              <Button type="submit" loading={busy} className="btn-primary w-full">Recevoir mon code</Button>
            </form>
          ) : (
            <form onSubmit={verify} className={formCls} noValidate>
              <p className="text-slate-700">Un code a été envoyé à <b>{identifier}</b>. Saisissez-le ci-dessous.</p>
              <Field label="Code reçu" hint={isEmail ? "Un lien au lieu d'un code ? Cliquez simplement dessus : il vous connecte aussi." : undefined} error={error}>
                {(id, d) => <input id={id} aria-describedby={d} className="input text-center text-2xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} />}
              </Field>
              <Button type="submit" loading={busy} className="btn-primary w-full">Me connecter</Button>
              <button type="button" className="btn-ghost w-full" onClick={() => { setSent(false); setCode(""); setError(null); }}>Changer d'adresse ou de numéro</button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
