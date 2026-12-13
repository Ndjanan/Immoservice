import { BellRing } from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../lib/api";
import { useToast } from "./toast";

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Demande l'autorisation puis enregistre cet appareil. Sur iPhone : application installée, iOS 16.4 minimum. */
export default function PushButton() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return <p className="card text-sm">Notifications sur cet appareil : installez d'abord l'application (iPhone : iOS 16.4 ou plus récent).</p>;

  async function enable() {
    setBusy(true);
    try {
      const { key } = await api.get<{ key: string | null }>("/push/key");
      if (!key) return toast("Les notifications ne sont pas encore configurées sur le serveur.", "error");
      if ((await Notification.requestPermission()) !== "granted") return toast("Autorisation refusée. Changez-la dans les réglages du navigateur.", "error");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
      const j = sub.toJSON();
      await api.post("/push/subscribe", { endpoint: sub.endpoint, keys: { p256dh: j.keys!.p256dh, auth: j.keys!.auth } });
      toast("Notifications activées sur cet appareil.");
    } catch (e) { toast(errorMessage(e), "error"); } finally { setBusy(false); }
  }
  return <button className="btn-secondary w-full" disabled={busy} onClick={() => void enable()}><BellRing size={18} /> Activer les notifications</button>;
}
