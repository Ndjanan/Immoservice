/** Pousse les notifications récentes vers les appareils des membres. Ne lève jamais d'erreur. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "../auth/index";
import type { Bindings } from "../env";
import { isPushEndpoint, sendPush } from "./webpush";

export async function dispatchPush(env: Bindings, client?: SupabaseClient, fetcher: typeof fetch = fetch): Promise<number> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.BUSINESS_ID) return 0;
  let sent = 0;
  try {
    const db = client ?? (getSupabaseAdmin(env) as unknown as SupabaseClient);
    const businessId = env.BUSINESS_ID, since = new Date(Date.now() - 3_600_000).toISOString();
    // Réservation atomique : deux exécutions simultanées n'envoient pas deux fois.
    const { data: notes } = await db.from("business_notifications").update({ pushed_at: new Date().toISOString() })
      .eq("business_id", businessId).is("pushed_at", null).gt("created_at", since).select("id, title, body");
    if (!notes?.length) return 0;
    const [{ data: subs }, { data: members }] = await Promise.all([
      db.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").eq("business_id", businessId),
      db.from("business_users").select("user_id").eq("business_id", businessId)
    ]);
    const allowed = new Set((members ?? []).map((m: { user_id: string }) => m.user_id));
    const vapid = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || "mailto:contact@example.com" };
    const gone = new Set<string>();
    for (const n of notes.slice(0, 20) as { title: string; body: string | null }[]) {
      await Promise.all((subs ?? []).filter((s: { id: string; user_id: string; endpoint: string }) => allowed.has(s.user_id) && !gone.has(s.id) && isPushEndpoint(s.endpoint)).map(async (s: any) => {
        try {
          const status = await sendPush(s, JSON.stringify({ title: n.title, body: (n.body ?? "").slice(0, 200) }), vapid, fetcher);
          if (status === 404 || status === 410) { gone.add(s.id); await db.from("push_subscriptions").delete().eq("id", s.id); }
          else if (status < 300) sent++;
          else console.error(JSON.stringify({ level: "warn", scope: "push", status }));
        } catch (e) { console.error(JSON.stringify({ level: "warn", scope: "push", error: String((e as Error).message) })); }
      }));
    }
  } catch (e) { console.error(JSON.stringify({ level: "error", scope: "push", error: String((e as Error).message) })); }
  return sent;
}
