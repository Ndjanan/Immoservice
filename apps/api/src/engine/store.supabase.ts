/** Accès Supabase du moteur (clé service role, serveur uniquement : tout est filtré explicitement). */
import type { SupabaseClient } from "@supabase/supabase-js";
import { emptyState, type CatalogItem, type ConversationRow, type EngineStore, type StoredMessage } from "./types";

export const CATALOG_BUCKET = "catalog-images";
const IMAGE_COLS = "catalog_item_images!catalog_item_images_item_cfk(storage_path, position)";

function ok(r: { data: any; error: { message: string; code?: string } | null }): any {
  if (r.error) throw Object.assign(new Error(`Supabase: ${r.error.message}`), { code: r.error.code });
  return r.data;
}

function mapItem(r: any): CatalogItem {
  const first = [...(r.catalog_item_images ?? [])].sort((a: any, b: any) => (a.position ?? 0) - (b.position ?? 0))[0];
  return {
    id: r.id, businessId: r.business_id, kind: r.kind ?? "product", name: r.name, description: r.description,
    priceXaf: Number(r.price_xaf ?? 0), isAvailable: r.is_available !== false,
    imagePath: first?.storage_path ?? null,
    listingType: r.listing_type ?? null, reference: r.reference ?? null, slug: r.slug ?? null, attributes: r.attributes ?? {}
  };
}
const mapConv = (r: any): ConversationRow => ({
  id: r.id, botId: r.bot_id, businessId: r.business_id, contactId: r.contact_id, status: r.status,
  humanHandoverAt: r.human_handover_at, lastInboundAt: r.last_inbound_at, lastMessageAt: r.last_message_at,
  state: r.state && typeof r.state === "object" && r.state.v === 1 ? r.state : emptyState()
});
const mapContact = (r: any) => ({ id: r.id, businessId: r.business_id, whatsappId: r.whatsapp_id, displayName: r.display_name, optedOutAt: r.opted_out_at });

export function createSupabaseEngineStore(db: SupabaseClient, opts: { siteUrl?: string } = {}): EngineStore {
  return {
    async getBotContext(botId) {
      const bot = ok(await db.from("bots").select("*").eq("id", botId).maybeSingle());
      if (!bot) return null;
      const m = ok(await db.from("businesses").select("*").eq("id", bot.business_id).maybeSingle());
      if (!m) return null;
      const acc = ok(await db.from("whatsapp_accounts").select("phone_number").eq("bot_id", botId).limit(1).maybeSingle());
      return {
        bot: { id: bot.id, businessId: bot.business_id, welcomeMessage: bot.welcome_message, isEnabled: !!bot.is_enabled, status: bot.status },
        business: { id: m.id, businessName: m.business_name, city: m.city, address: m.address, siteUrl: opts.siteUrl },
        botPhone: acc?.phone_number ?? null
      };
    },
    async upsertContact(businessId, whatsappId) {
      const found = ok(await db.from("contacts").select("*").eq("business_id", businessId).eq("whatsapp_id", whatsappId).limit(1).maybeSingle());
      if (found) return mapContact(found);
      return mapContact(ok(await db.from("contacts").upsert({ business_id: businessId, whatsapp_id: whatsappId }, { onConflict: "business_id,whatsapp_id" }).select("*").single()));
    },
    async getContact(id) { const r = ok(await db.from("contacts").select("*").eq("id", id).maybeSingle()); return r ? mapContact(r) : null; },
    async updateContact(id, p) { ok(await db.from("contacts").update({ opted_out_at: p.optedOutAt }).eq("id", id)); },
    async getOrCreateConversation(botId, businessId, contactId) {
      const r = ok(await db.from("conversations").select("*").eq("bot_id", botId).eq("contact_id", contactId).in("status", ["open", "human_handover"]).order("created_at", { ascending: false }).limit(1).maybeSingle());
      if (r) return mapConv(r);
      return mapConv(ok(await db.from("conversations").insert({ bot_id: botId, business_id: businessId, contact_id: contactId, status: "open", state: emptyState() }).select("*").single()));
    },
    async getConversation(id) { const r = ok(await db.from("conversations").select("*").eq("id", id).maybeSingle()); return r ? mapConv(r) : null; },
    async getLatestConversationForContact(contactId) {
      const r = ok(await db.from("conversations").select("*").eq("contact_id", contactId).order("last_inbound_at", { ascending: false, nullsFirst: false }).limit(1).maybeSingle());
      return r ? mapConv(r) : null;
    },
    async updateConversation(id, p) {
      const patch: Record<string, unknown> = {};
      if (p.status !== undefined) patch.status = p.status;
      if (p.humanHandoverAt !== undefined) patch.human_handover_at = p.humanHandoverAt;
      if (p.lastInboundAt !== undefined) patch.last_inbound_at = p.lastInboundAt;
      if (p.lastMessageAt !== undefined) patch.last_message_at = p.lastMessageAt;
      if (p.state !== undefined) patch.state = p.state;
      ok(await db.from("conversations").update(patch).eq("id", id));
    },
    async insertMessage(m: StoredMessage) {
      const rows = ok(await db.from("messages").upsert({
        conversation_id: m.conversationId, business_id: m.businessId, provider_message_id: m.providerMessageId, direction: m.direction, sender: m.sender,
        content_type: m.contentType, body: m.body ?? null, media_path: m.mediaPath ?? null, transcription: m.transcription ?? null,
        template_name: m.templateName ?? null, delivery_status: m.deliveryStatus ?? null
      }, { onConflict: "provider_message_id", ignoreDuplicates: true }).select("id"));
      return { inserted: (rows?.length ?? 0) > 0 };
    },
    async recentMessages(conversationId, limit) {
      const rows = ok(await db.from("messages").select("*").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(limit)) ?? [];
      return rows.reverse().map((r: any): StoredMessage => ({
        conversationId: r.conversation_id, businessId: r.business_id, providerMessageId: r.provider_message_id, direction: r.direction, sender: r.sender,
        contentType: r.content_type, body: r.body, mediaPath: r.media_path, transcription: r.transcription, templateName: r.template_name, deliveryStatus: r.delivery_status, createdAt: r.created_at
      }));
    },
    async setTranscription(providerMessageId, transcription) { ok(await db.from("messages").update({ transcription }).eq("provider_message_id", providerMessageId)); },
    async listFaqs(businessId) {
      const rows = ok(await db.from("faqs").select("*").eq("business_id", businessId).eq("is_active", true)) ?? [];
      return rows.map((r: any) => ({ id: r.id, question: r.question, answer: r.answer, keywords: r.keywords ?? [], isActive: r.is_active !== false }));
    },
    async listCatalog(businessId) {
      const rows = ok(await db.from("catalog_items").select(`*, ${IMAGE_COLS}`).eq("business_id", businessId).eq("is_published", true).is("deleted_at", null).order("created_at", { ascending: true }).limit(500)) ?? [];
      return rows.map(mapItem);
    },
    async listServices(businessId) {
      const rows = ok(await db.from("services").select("id, catalog_item_id, duration_minutes").eq("business_id", businessId).eq("is_active", true)) ?? [];
      return rows.map((r: any) => ({ id: r.id, catalogItemId: r.catalog_item_id, durationMinutes: r.duration_minutes }));
    },
    async listOpeningHours(businessId) {
      const rows = ok(await db.from("opening_hours").select("*").eq("business_id", businessId)) ?? [];
      return rows.map((r: any) => ({ weekday: r.weekday, opensAt: r.opens_at, closesAt: r.closes_at, isClosed: !!r.is_closed }));
    },
    async insertNotification(n) {
      ok(await db.from("business_notifications").insert({ business_id: n.businessId, kind: n.kind, title: n.title, body: n.body, conversation_id: n.conversationId ?? null }));
    },
    async signedImageUrl(path) {
      const { data, error } = await db.storage.from(CATALOG_BUCKET).createSignedUrl(path, 3600);
      return error ? null : data?.signedUrl ?? null;
    },
    async recordProcessing(eventId, info) {
      const cur = ok(await db.from("webhook_events").select("payload").eq("provider", "zernio").eq("event_id", eventId).maybeSingle());
      if (!cur) return;
      const payload = { ...(cur.payload ?? {}), _processing: { ...info, detail: info.detail?.slice(0, 400), at: new Date().toISOString() } };
      ok(await db.from("webhook_events").update({ payload }).eq("provider", "zernio").eq("event_id", eventId));
    },
    async markWebhookProcessed(eventId) {
      ok(await db.from("webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", "zernio").eq("event_id", eventId));
    }
  };
}
