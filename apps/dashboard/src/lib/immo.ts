import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "./api";

export interface Appt {
  id: string; kind: "visit" | "intervention"; status: "requested" | "confirmed" | "rescheduled" | "cancelled" | "done" | "no_show";
  starts_at: string | null; ends_at: string | null; hold_expires_at: string | null; address: string | null; notes: string | null; has_photo: boolean;
  client: { name: string | null; phone: string | null }; resource: { id: string; name: string } | null; item: { name: string; reference: string | null } | null;
}
export interface Resource {
  id: string; full_name: string; role: "agent" | "technician"; phone: string | null; zones: string[]; skills: string[];
  weekly_hours: Record<string, [string, string][]>; is_active: boolean; absences?: { id: string; starts_at: string; ends_at: string; reason: string | null }[];
}
export const POLL_MS = 30_000;

/** Charge puis rafraîchit toutes les 30 s tant que l'écran est visible. */
export function usePoll<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => { api.get<T>(path).then((d) => { setData(d); setError(null); }, (e) => setError(errorMessage(e))); }, [path]);
  useEffect(() => {
    setData(null); reload();
    const t = setInterval(() => { if (document.visibilityState === "visible") reload(); }, POLL_MS);
    return () => clearInterval(t);
  }, [reload]);
  return { data, error, reload };
}
