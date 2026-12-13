import { Download } from "lucide-react";
import { useEffect, useState } from "react";

interface InstallEvent extends Event { prompt: () => Promise<void> }
let deferred: InstallEvent | null = null;
// Capturé dès le chargement : l'événement peut arriver avant l'ouverture de l'écran « Plus ».
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as InstallEvent; window.dispatchEvent(new Event("pwa-ready")); });

export default function InstallButton() {
  const [ready, setReady] = useState(!!deferred);
  useEffect(() => { const on = () => setReady(true); window.addEventListener("pwa-ready", on); return () => window.removeEventListener("pwa-ready", on); }, []);
  if (window.matchMedia?.("(display-mode: standalone)").matches) return null;
  if (ready) return <button className="btn-primary w-full" onClick={() => { void deferred?.prompt(); deferred = null; setReady(false); }}><Download size={18} /> Installer l'application</button>;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return <p className="card text-sm">{ios ? "Pour installer l'application sur iPhone : bouton Partager de Safari, puis « Sur l'écran d'accueil »." : "Pour installer l'application : menu du navigateur, puis « Installer l'application »."}</p>;
}
