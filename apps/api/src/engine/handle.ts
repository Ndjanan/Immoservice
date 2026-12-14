/**
 * Traite UN message entrant : contact et conversation → STOP → accès → transfert à un agent → vocal/photo → assistant.
 * L'état est enregistré une seule fois à la fin ; `lastProcessedProviderId` évite les doubles réponses au rejeu de la Queue.
 */
import type { IncomingJob } from "../../../../packages/shared/src/contracts";
import type { EngineDeps } from "./deps";
import { handleImmo, immoMenu } from "./immo/assistant";
import { handleImmoHandover, handlePhotoStep } from "./immo/flows";
import { matchIntent } from "./lexicon";
import { sendText, type Ctx } from "./outbox";
import { detectBotLoop } from "./ratelimit";
import { normalize, sharesSecretCode } from "./text";
import { emptyState, type BusinessData, type ConversationState } from "./types";
import { handleVoice } from "./voice";

export type HandleResult = { status: "processed" } | { status: "duplicate" } | { status: "ignored"; reason: string };

const lazy = <T>(f: () => Promise<T>) => { let p: Promise<T> | undefined; return () => (p ??= f()); };
const makeData = (deps: EngineDeps, businessId: string): BusinessData => ({
  catalog: lazy(() => deps.store.listCatalog(businessId)),
  faqs: lazy(() => deps.store.listFaqs(businessId)),
  hours: lazy(() => deps.store.listOpeningHours(businessId)),
  services: lazy(() => deps.store.listServices(businessId))
});

export async function handleIncomingWith(deps: EngineDeps, job: IncomingJob): Promise<HandleResult> {
  const now = deps.now();
  const bot = await deps.store.getBotContext(job.botId);
  if (!bot || bot.bot.businessId !== job.businessId) {
    deps.log("error", "bot_context_missing_or_mismatch", { botId: job.botId });
    return { status: "ignored", reason: "unknown_bot" };
  }
  const from = deps.normalizePhone(job.from);
  if (bot.botPhone && deps.normalizePhone(bot.botPhone) === from) return { status: "ignored", reason: "self_message" };

  const contact = await deps.store.upsertContact(bot.business.id, from);
  const conv = await deps.store.getOrCreateConversation(bot.bot.id, bot.business.id, contact.id);
  const state: ConversationState = { ...emptyState(), ...conv.state };
  if (state.lastProcessedProviderId === job.providerMessageId) return { status: "duplicate" };

  await deps.store.insertMessage({
    conversationId: conv.id, businessId: bot.business.id, providerMessageId: job.providerMessageId, direction: "inbound",
    sender: "customer", contentType: job.type === "other" ? "unsupported" : job.type, body: job.text ?? null
  });
  conv.lastInboundAt = job.receivedAt && !Number.isNaN(Date.parse(job.receivedAt)) ? job.receivedAt : now.toISOString();
  conv.lastMessageAt = conv.lastInboundAt;
  const ctx: Ctx = { deps, job, bot, contact, conv, state, now, seq: 0, data: makeData(deps, bot.business.id) };

  // Répondeur automatique ou écho : on n'entretient pas la conversation.
  const loop = detectBotLoop(job.type === "text" ? job.text : undefined, await deps.store.recentMessages(conv.id, 8));
  if (loop.loop) {
    state.lastProcessedProviderId = job.providerMessageId;
    await deps.store.updateConversation(conv.id, { lastInboundAt: conv.lastInboundAt, lastMessageAt: conv.lastMessageAt, state });
    return { status: "ignored", reason: `bot_loop:${loop.reason}` };
  }

  await process(ctx); // en cas d'erreur, l'état n'est pas enregistré : la Queue rejouera le message
  state.lastProcessedProviderId = job.providerMessageId;
  await deps.store.updateConversation(conv.id, { status: conv.status, humanHandoverAt: conv.humanHandoverAt ?? null, lastInboundAt: conv.lastInboundAt, lastMessageAt: conv.lastMessageAt, state });
  return { status: "processed" };
}

async function process(c: Ctx) {
  const { deps, job, contact, conv, state } = c;
  const raw = (job.text ?? "").trim();
  const name = c.bot.business.businessName;

  if (job.type === "text" && raw) {
    const intent = matchIntent(normalize(raw));
    const optOut = intent === "stop";
    if (optOut || (intent === "optin" && contact.optedOutAt)) {
      const at = optOut ? c.now.toISOString() : null;
      await deps.store.updateContact(contact.id, { optedOutAt: at });
      contact.optedOutAt = at;
      if (optOut) state.immo = undefined;
      if ((await deps.getBotAccess(c.bot.bot.id)).allowed) {
        await sendText(c, optOut ? `C'est noté : vous ne recevrez plus de messages de ${name}. Écrivez « reprendre » pour revenir.` : `Heureux de vous revoir chez ${name}. Écrivez « menu ».`, { allowOptedOut: true });
      }
      return;
    }
  }
  if (contact.optedOutAt) return; // plus aucun envoi après STOP

  const access = await deps.getBotAccess(c.bot.bot.id);
  if (!access.allowed) {
    const last = state.neutralSentAt ? Date.parse(state.neutralSentAt) : 0;
    if (access.neutralMessage && c.now.getTime() - last > 24 * 3600_000) {
      await sendText(c, access.neutralMessage);
      state.neutralSentAt = c.now.toISOString();
    }
    return;
  }

  if (conv.status === "human_handover") {
    // « annuler », « modifier », « confirmer » et « agent » restent actifs pendant le transfert.
    if (job.type === "text" && raw && (await handleImmoHandover(c, raw))) return;
    const last = state.handoverNotifiedAt ? Date.parse(state.handoverNotifiedAt) : 0;
    if (c.now.getTime() - last > 15 * 60_000) {
      await deps.store.insertNotification({ businessId: c.bot.business.id, kind: "customer_message", conversationId: conv.id, title: `Nouveau message de ${contact.displayName ?? contact.whatsappId}`, body: (job.text ?? `[${job.type}]`).slice(0, 200) });
      state.handoverNotifiedAt = c.now.toISOString();
    }
    return;
  }

  let text = raw;
  if (job.type === "audio") {
    const heard = await handleVoice(c);
    if (heard === null) return;
    text = heard;
  } else if (job.type === "image") {
    if (await handlePhotoStep(c)) return;
    // Photo spontanée (panne, installation…) : transmise à un agent.
    conv.status = "human_handover"; conv.humanHandoverAt = c.now.toISOString(); state.immo = undefined;
    await deps.store.insertNotification({ businessId: c.bot.business.id, kind: "handover", conversationId: conv.id, title: `Photo de ${contact.displayName ?? contact.whatsappId}`, body: raw.slice(0, 200) || "[photo]" });
    await sendText(c, "Merci pour la photo. Un agent va la regarder et vous répondre ici.");
    return;
  }
  if (!text) return immoMenu(c);
  if (sharesSecretCode(text)) { await sendText(c, "Ne partagez jamais un code secret ou un code PIN, à personne."); return; }
  await handleImmo(c, text);
}
