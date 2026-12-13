/** Toutes les 5 minutes : demandes expirées, rappels 24 h et 2 h, suivi. Et actions de l'agent. */
import { ctxFor, EngineActionError, notify } from "../actions";
import type { EngineDeps } from "../deps";
import { formatDateTimeFr } from "../text";
import { SlotTakenError } from "../types";
import type { Booking } from "./booking";

export const IMMO_TEMPLATES = { update: "rdv_mise_a_jour", reminder: "rappel_rdv_immo", followUp: "suivi_rdv" } as const;

async function clientCtx(deps: EngineDeps, b: Booking, key: string) {
  const contact = await deps.store.getContact(b.contactId);
  const conv = contact ? await deps.store.getLatestConversationForContact(contact.id) : null;
  const bot = conv ? await deps.store.getBotContext(conv.botId) : null;
  if (!contact || !conv || !bot || bot.business.id !== b.businessId || !(await deps.getBotAccess(bot.bot.id)).allowed) return null;
  return { c: ctxFor(deps, bot, contact, conv, key), conv, contact, bot };
}

export async function runImmoJobs(deps: EngineDeps) {
  const store = deps.booking!;
  const now = deps.now(), at = (h: number) => new Date(now.getTime() + h * 3600_000).toISOString();
  const stats = { expired: 0, sent: 0, failed: 0 };
  const guard = async (b: Booking, f: () => Promise<void>) => {
    try { await f(); } catch (e) { stats.failed++; deps.log("error", "immo_job_failed", { appointmentId: b.id, error: String((e as Error).message) }); }
  };

  const expiring = await store.listExpiring(now.toISOString());
  await store.releaseExpired();
  for (const b of expiring) await guard(b, async () => {
    if ((await store.get(b.id))?.status !== "cancelled") return;
    stats.expired++;
    const x = await clientCtx(deps, b, `expired:${b.id}`);
    if (!x) return;
    // La demande n'existe plus : le bot reprend la main pour que le client puisse choisir à nouveau.
    await deps.store.updateConversation(x.conv.id, { status: "open", humanHandoverAt: null });
    await notify(x.c, `Votre demande du ${formatDateTimeFr(b.startsAt!)} n'a pas été confirmée à temps et le créneau est libéré. Écrivez « menu » pour en choisir un autre.`, { name: IMMO_TEMPLATES.update, variables: [formatDateTimeFr(b.startsAt!), x.bot.business.businessName] });
  });

  const jobs = [
    ["24h", at(2), at(24), (d: string, biz: string) => `⏰ Rappel : votre rendez-vous ${d} chez ${biz}. Écrivez « modifier » ou « annuler » au besoin.`, IMMO_TEMPLATES.reminder],
    ["2h", at(0), at(2), (d: string, biz: string) => `⏰ À tout à l'heure : rendez-vous ${d} chez ${biz}.`, IMMO_TEMPLATES.reminder],
    ["followup", at(-48), at(-1), (_d: string, biz: string) => `Merci d'avoir fait confiance à ${biz}. Tout s'est bien passé ? Répondez ici.`, IMMO_TEMPLATES.followUp]
  ] as const;
  for (const [kind, from, to, text, template] of jobs) {
    for (const b of await store.listDue(kind, from, to)) await guard(b, async () => {
      const x = await clientCtx(deps, b, `${kind}:${b.id}:${b.startsAt}`);
      if (!x) return;
      const date = formatDateTimeFr(b.startsAt!);
      const r = await notify(x.c, text(date, x.bot.business.businessName), { name: template, variables: [date, x.bot.business.businessName] });
      if (r === "skipped") return;
      await store.update(b.id, { sent: kind });
      stats.sent++;
    });
  }
  return stats;
}

export type AgentAction = "confirm" | "move" | "cancel" | "done" | "no_show";

/** Action de l'agent depuis le tableau de bord ; le client est prévenu avec le nom de l'agent. */
export async function agentAction(deps: EngineDeps, id: string, action: AgentAction, opts: { businessId: string; startsAt?: string; resourceId?: string }) {
  const store = deps.booking!;
  await store.releaseExpired();
  const b = await store.get(id);
  if (!b || b.businessId !== opts.businessId || (b.kind !== "visit" && b.kind !== "intervention")) throw new EngineActionError("not_found", "Rendez-vous introuvable.");
  if (b.status === "cancelled" || b.status === "done") throw new EngineActionError("invalid_state", "Ce rendez-vous est annulé, expiré ou terminé.");
  if (action === "done" || action === "no_show") { await store.update(id, { status: action }); return { status: action, notified: "skipped" as const }; }

  const resourceId = opts.resourceId ?? b.resourceId;
  const resource = (await store.listResources(b.businessId)).find((r) => r.id === resourceId);
  let startsAt = b.startsAt;
  let status: Booking["status"] = b.status;
  if (action === "cancel") { status = "cancelled"; await store.update(id, { status }); }
  else {
    if (!resource) throw new EngineActionError("invalid_state", "Choisissez un agent ou un technicien.");
    const moveTo = opts.startsAt ?? (action === "move" ? undefined : b.startsAt ?? undefined);
    if (!moveTo) throw new EngineActionError("invalid_state", "Indiquez la date et l'heure.");
    if (Date.parse(moveTo) < deps.now().getTime()) throw new EngineActionError("invalid_state", "Cette heure est déjà passée.");
    const duration = b.startsAt && b.endsAt ? Date.parse(b.endsAt) - Date.parse(b.startsAt) : (b.kind === "visit" ? 45 : 90) * 60_000;
    status = action === "confirm" ? "confirmed" : "rescheduled";
    startsAt = new Date(moveTo).toISOString();
    try {
      await store.update(id, { status, confirmedAt: deps.now().toISOString(), resourceId: resource.id,
        ...(startsAt !== b.startsAt ? { startsAt, endsAt: new Date(Date.parse(startsAt) + duration).toISOString() } : {}) });
    } catch (e) {
      if (e instanceof SlotTakenError) throw new EngineActionError("invalid_state", "Ce créneau chevauche un autre rendez-vous de cette personne.");
      throw e;
    }
  }
  const x = await clientCtx(deps, b, `agent:${id}:${action}:${startsAt}`);
  if (!x) return { status, notified: "skipped" as const };
  const date = startsAt ? formatDateTimeFr(startsAt) : "";
  const text = action === "cancel" ? `Votre rendez-vous ${date} chez ${x.bot.business.businessName} est annulé. Écrivez-nous pour en fixer un autre.`
    : `✅ Rendez-vous ${action === "move" ? "déplacé au" : "confirmé :"} ${date} avec ${resource!.fullName}.`;
  const notified = await notify(x.c, text, { name: IMMO_TEMPLATES.update, variables: [date, x.bot.business.businessName] });
  return { status, notified };
}
