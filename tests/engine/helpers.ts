/** Faux services en mémoire pour tester l'assistant sans réseau ni base. */
import type { BotAccess, IncomingJob, Messenger } from "../../packages/shared/src/contracts";
import type { EngineDeps } from "../../apps/api/src/engine/deps";
import { handleIncomingWith } from "../../apps/api/src/engine/handle";
import type { BookingStore } from "../../apps/api/src/engine/immo/booking";
import { emptyState } from "../../apps/api/src/engine/types";
import type { BotContext, CatalogItem, ContactRow, ConversationRow, EngineStore, FaqRow, NotificationRow, OpeningHour, ServiceRow, StoredMessage } from "../../apps/api/src/engine/types";

export const BUSINESS_ID = "m1", BOT_ID = "b1", PHONE = "+237670000001";
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export class FakeStore implements EngineStore {
  catalog: CatalogItem[] = [];
  faqs: FaqRow[] = [];
  hours: OpeningHour[] = [
    ...[1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensAt: "08:00:00", closesAt: "17:00:00", isClosed: false })),
    { weekday: 6, opensAt: "09:00:00", closesAt: "13:00:00", isClosed: false }, { weekday: 0, opensAt: null, closesAt: null, isClosed: true }
  ];
  services: ServiceRow[] = [];
  ctx: BotContext = {
    bot: { id: BOT_ID, businessId: BUSINESS_ID, welcomeMessage: null, isEnabled: true, status: "active" },
    business: { id: BUSINESS_ID, businessName: "Immoservice", city: "Douala", siteUrl: "https://immo.test" },
    botPhone: "+237699999999"
  };
  contacts: ContactRow[] = [];
  conversations: ConversationRow[] = [];
  messages: StoredMessage[] = [];
  notifications: NotificationRow[] = [];
  processed: string[] = [];
  private n = 0;
  private id(p: string) { return `${p}${++this.n}`; }

  async getBotContext(botId: string) { return botId === BOT_ID ? this.ctx : null; }
  async upsertContact(businessId: string, whatsappId: string) {
    let c = this.contacts.find((x) => x.whatsappId === whatsappId);
    if (!c) { c = { id: this.id("c"), businessId, whatsappId, displayName: null }; this.contacts.push(c); }
    return c;
  }
  async getContact(id: string) { return this.contacts.find((c) => c.id === id) ?? null; }
  async updateContact(id: string, p: { optedOutAt: string | null }) { Object.assign(this.contacts.find((c) => c.id === id)!, p); }
  async getOrCreateConversation(botId: string, businessId: string, contactId: string) {
    let c = this.conversations.find((x) => x.contactId === contactId && x.status !== "closed");
    if (!c) { c = { id: this.id("v"), botId, businessId, contactId, status: "open", state: emptyState() }; this.conversations.push(c); }
    return copy(c); // comme une vraie base : rien n'est écrit sans updateConversation
  }
  async getConversation(id: string) { const c = this.conversations.find((x) => x.id === id); return c ? copy(c) : null; }
  async getLatestConversationForContact(contactId: string) { const c = this.conversations.filter((x) => x.contactId === contactId).pop(); return c ? copy(c) : null; }
  async updateConversation(id: string, p: Partial<ConversationRow>) { Object.assign(this.conversations.find((c) => c.id === id)!, copy(p)); }
  async insertMessage(m: StoredMessage) {
    if (this.messages.some((x) => x.providerMessageId === m.providerMessageId)) return { inserted: false };
    this.messages.push({ ...m, createdAt: new Date().toISOString() }); return { inserted: true };
  }
  async recentMessages(conversationId: string, limit: number) { return this.messages.filter((m) => m.conversationId === conversationId).slice(-limit); }
  async setTranscription(id: string, t: string) { const m = this.messages.find((x) => x.providerMessageId === id); if (m) m.transcription = t; }
  async listFaqs() { return this.faqs; }
  async listCatalog() { return this.catalog; }
  async listServices() { return this.services; }
  async listOpeningHours() { return this.hours; }
  async insertNotification(n: NotificationRow) { this.notifications.push(n); }
  async signedImageUrl(path: string) { return `https://img.test/${path}`; }
  async markWebhookProcessed(eventId: string) { this.processed.push(eventId); }
}

/** Aucun agent ni rendez-vous : les tests de réservation fournissent leur propre faux. */
const noBooking: BookingStore = {
  listResources: async () => [], listAbsences: async () => [], listBusy: async () => [], releaseExpired: async () => {}, listExpiring: async () => [],
  holdDeadline: async (_r, from) => from, create: async (b) => ({ ...b, id: "a1" }), get: async () => null, update: async () => {},
  listUpcoming: async () => [], listDue: async () => [], upsertLead: async () => {}, notify: async () => {}, assign: async () => {}, savePhoto: async () => ""
};

export interface Sent { kind: "text" | "image" | "template"; to: string; text?: string; template?: string; vars?: string[]; key: string }

export class FakeMessenger implements Messenger {
  sent: Sent[] = [];
  media = new Map<string, { data: ArrayBuffer; mime: string }>();
  failNext = 0;
  private n = 0;
  private seen = new Map<string, string>();
  private rec(s: Sent) {
    if (this.failNext > 0) { this.failNext--; throw new Error("réseau coupé"); }
    const prev = this.seen.get(s.key); // idempotence comme Zernio : même clé = pas de second envoi
    if (prev) return { providerMessageId: prev };
    const id = `wamid.out${++this.n}`; this.seen.set(s.key, id); this.sent.push(s); return { providerMessageId: id };
  }
  async sendText(a: { to: string; text: string; idempotencyKey: string }) { return this.rec({ kind: "text", to: a.to, text: a.text, key: a.idempotencyKey }); }
  async sendImage(a: { to: string; imageUrl: string; caption?: string; idempotencyKey: string }) { return this.rec({ kind: "image", to: a.to, text: a.caption, key: a.idempotencyKey }); }
  async sendTemplate(a: { to: string; templateName: string; variables: string[]; idempotencyKey: string }) { return this.rec({ kind: "template", to: a.to, template: a.templateName, vars: a.variables, key: a.idempotencyKey }); }
  async downloadMedia(a: { mediaRef: string }) { const m = this.media.get(a.mediaRef); if (!m) throw new Error("média expiré"); return m; }
  texts() { return this.sent.map((s) => s.text ?? `[template:${s.template}]`); }
  last() { return this.sent[this.sent.length - 1]?.text ?? ""; }
  all() { return this.texts().join("\n---\n"); }
  clear() { this.sent = []; }
}

export interface World {
  store: FakeStore; messenger: FakeMessenger; deps: EngineDeps;
  clock: { now: Date }; access: { value: BotAccess };
  say(text: string, extra?: Partial<IncomingJob>): Promise<string>;
  job(text: string, extra?: Partial<IncomingJob>): IncomingJob;
}

export function makeWorld(): World {
  const store = new FakeStore(), messenger = new FakeMessenger();
  const clock = { now: new Date("2026-11-23T08:00:00Z") }; // lundi 23 nov. 2026, 09h00 à Douala
  const access = { value: { allowed: true } as BotAccess };
  let seq = 0;
  const deps: EngineDeps = {
    store, messenger, booking: noBooking,
    getBotAccess: async () => access.value,
    rateLimiter: { allow: async () => true },
    normalizePhone: (r) => `+${String(r).replace(/\D/g, "")}`,
    now: () => clock.now,
    log: () => undefined
  };
  const job = (text: string, extra: Partial<IncomingJob> = {}): IncomingJob => ({
    eventId: `e${++seq}`, botId: BOT_ID, businessId: BUSINESS_ID, from: PHONE, providerMessageId: `wamid.in${seq}`, type: "text", text,
    receivedAt: clock.now.toISOString(), ...extra
  });
  return {
    store, messenger, deps, clock, access, job,
    async say(text, extra) { messenger.clear(); await handleIncomingWith(deps, job(text, extra)); return messenger.all(); }
  };
}
