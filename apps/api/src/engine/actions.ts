/** Actions du tableau de bord sur les conversations, et envoi hors conversation (rappels). `businessId` vient du JWT. */
import type { EngineDeps } from "./deps";
import { inWindow, sendTemplate, sendText, type Ctx } from "./outbox";
import { emptyState, type BotContext, type ContactRow, type ConversationRow } from "./types";

export class EngineActionError extends Error {
  constructor(public readonly code: "not_found" | "forbidden" | "invalid_state" | "window_closed" | "opted_out", message: string) { super(message); }
}
export interface ActionOpts { businessId?: string; userId?: string }

export function ctxFor(deps: EngineDeps, bot: BotContext, contact: ContactRow, conv: ConversationRow, key: string): Ctx {
  return {
    deps, bot, contact, conv, state: conv.state ?? emptyState(), now: deps.now(), seq: 0,
    job: { eventId: key, botId: bot.bot.id, businessId: bot.business.id, from: contact.whatsappId, providerMessageId: key, type: "text", receivedAt: deps.now().toISOString() },
    data: { catalog: async () => [], faqs: async () => [], hours: async () => [], services: async () => [] }
  };
}

/** Texte dans la fenêtre de 24 h, sinon modèle approuvé, sinon rien. */
export async function notify(c: Ctx, text: string, template?: { name: string; variables: string[] }): Promise<"sent" | "template" | "skipped"> {
  if (c.contact.optedOutAt) return "skipped";
  if (inWindow(c.conv.lastInboundAt, c.now)) return (await sendText(c, text)) ? "sent" : "skipped";
  if (template) return (await sendTemplate(c, template.name, template.variables)) ? "template" : "skipped";
  return "skipped";
}

async function loadConv(deps: EngineDeps, conversationId: string, opts: ActionOpts) {
  const conv = await deps.store.getConversation(conversationId);
  if (!conv || (opts.businessId && conv.businessId !== opts.businessId)) throw new EngineActionError("not_found", "Conversation introuvable.");
  const [contact, bot] = await Promise.all([deps.store.getContact(conv.contactId), deps.store.getBotContext(conv.botId)]);
  if (!contact || !bot) throw new EngineActionError("not_found", "Conversation introuvable.");
  return { conv, contact, bot };
}

/** Réponse manuelle d'un agent : le bot se met en pause. Hors fenêtre de 24 h : refusée. */
export async function sendBusinessReply(deps: EngineDeps, conversationId: string, text: string, opts: ActionOpts = {}) {
  const clean = text.trim();
  if (!clean) throw new EngineActionError("invalid_state", "Le message est vide.");
  const { conv, contact, bot } = await loadConv(deps, conversationId, opts);
  if (contact.optedOutAt) throw new EngineActionError("opted_out", "Ce client s'est désinscrit (STOP) : aucun message ne peut lui être envoyé.");
  if (!inWindow(conv.lastInboundAt, deps.now())) throw new EngineActionError("window_closed", "La fenêtre de 24 h est fermée. Attendez un nouveau message du client, ou appelez-le.");
  const r = await deps.messenger.sendText({ botId: bot.bot.id, to: contact.whatsappId, text: clean, idempotencyKey: `business:${conv.id}:${deps.now().getTime()}` });
  await deps.store.insertMessage({ conversationId: conv.id, businessId: bot.business.id, providerMessageId: r.providerMessageId, direction: "outbound", sender: "business", contentType: "text", body: clean, deliveryStatus: "sent" });
  const patch: Parameters<typeof deps.store.updateConversation>[1] = { lastMessageAt: deps.now().toISOString() };
  if (conv.status !== "human_handover") { patch.status = "human_handover"; patch.humanHandoverAt = deps.now().toISOString(); }
  await deps.store.updateConversation(conv.id, patch);
  return { providerMessageId: r.providerMessageId };
}

/** L'agent rend la main au bot. */
export async function resumeBot(deps: EngineDeps, conversationId: string, opts: ActionOpts = {}) {
  const { conv } = await loadConv(deps, conversationId, opts);
  await deps.store.updateConversation(conv.id, { status: "open", humanHandoverAt: null, state: { ...emptyState(), lastProcessedProviderId: conv.state?.lastProcessedProviderId } });
  return { status: "open" as const };
}
