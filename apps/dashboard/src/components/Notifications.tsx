import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { IMMO } from "../lib/features";
import { POLL_MS } from "../lib/immo";
import { useToast } from "./toast";

export interface Notice { id: string; kind: string; title: string; body: string | null; read_at: string | null; created_at: string; conversation_id: string | null; appointment_id: string | null; lead_id: string | null }
interface Value { items: Notice[] | null; unread: number; markRead: (ids?: string[]) => Promise<void> }
const Ctx = createContext<Value>({ items: null, unread: 0, markRead: async () => {} });
export const useNotifications = () => useContext(Ctx);

/** Interroge toutes les 30 s ; affiche une alerte quand une nouvelle notification arrive. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Notice[] | null>(null);
  const [unread, setUnread] = useState(0);
  const latest = useRef<string | null>(null);
  const toast = useToast();
  const load = useCallback(async () => {
    if (!IMMO) return;
    try {
      const res = await api.getPage<Notice[]>("/notifications");
      const first = res.data[0];
      if (first && latest.current && first.created_at > latest.current) toast(first.title);
      latest.current = first?.created_at ?? latest.current ?? "";
      setItems(res.data); setUnread(Number(res.meta?.unread ?? 0));
    } catch { /* réseau coupé : prochain passage */ }
  }, [toast]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);
  const markRead = useCallback(async (ids?: string[]) => { try { await api.post("/notifications/read", ids ? { ids } : {}); await load(); } catch { /* ignoré */ } }, [load]);
  return <Ctx.Provider value={{ items, unread, markRead }}>{children}</Ctx.Provider>;
}
