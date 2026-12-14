/** Tâches planifiées : rendez-vous à chaque passage, purge une fois par jour. Journalisées dans `cron_runs`. */
import { getSupabaseAdmin } from "../auth/index";
import { runImmoJobs } from "../engine/immo/jobs";
import { defaultDeps } from "../engine/wiring";
import type { Bindings } from "../env";

export async function handleScheduled(event: { scheduledTime?: number }, env: Bindings, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void> {
  const work = (async () => {
    const now = new Date(event?.scheduledTime ?? Date.now());
    const db = getSupabaseAdmin(env);
    const run = async (job: string, fn: () => Promise<unknown>) => {
      try {
        const details = await fn();
        await db.from("cron_runs").insert({ job, ok: true, details, started_at: now.toISOString(), finished_at: new Date().toISOString() });
      } catch (e) {
        const error = String((e as Error)?.message ?? e).slice(0, 500);
        console.error(JSON.stringify({ level: "error", msg: "cron.job_failed", job, error }));
        try { await db.from("cron_runs").insert({ job, ok: false, error, started_at: now.toISOString(), finished_at: new Date().toISOString() }); } catch { /* journal facultatif */ }
      }
    };
    await run("appointments", () => runImmoJobs(defaultDeps(env)));
    const since = new Date(now.getTime() - 20 * 3_600_000).toISOString();
    const { data } = await db.from("cron_runs").select("id").eq("job", "purge").eq("ok", true).gte("started_at", since).limit(1);
    if (!(data ?? []).length) {
      await run("purge", async () => {
        const r = await db.rpc("purge_old_data");
        if (r.error) throw r.error;
        await db.from("cron_runs").delete().lt("started_at", new Date(now.getTime() - 30 * 86_400_000).toISOString());
        return r.data;
      });
    }
  })().catch((e) => console.error(JSON.stringify({ level: "error", msg: "cron.crashed", error: String((e as Error)?.message ?? e) })));
  ctx.waitUntil(work);
  await work;
}
