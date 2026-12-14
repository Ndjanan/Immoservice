/** Types du moteur de l'assistant Immoservice. */
export type ConversationStatus = "open" | "human_handover" | "closed";

export interface BusinessRow { id: string; businessName: string; city?: string | null; address?: string | null; siteUrl?: string }
export interface BotRow { id: string; businessId: string; welcomeMessage?: string | null; isEnabled: boolean; status: string }
export interface BotContext { bot: BotRow; business: BusinessRow; botPhone: string | null }
export interface ContactRow { id: string; businessId: string; whatsappId: string; displayName?: string | null; optedOutAt?: string | null }

export interface ImmoDraft {
  step: "menu" | "quartier" | "budget" | "type" | "pieces" | "choose" | "visit" | "service" | "intervention"
    | "building" | "install" | "address" | "urgency" | "photo" | "slots" | "name" | "phone" | "confirm" | "pick";
  kind?: "visit" | "intervention";
  details?: Record<string, string>;
  slots?: { startsAt: string; endsAt: string; resourceId: string }[];
  slot?: { startsAt: string; endsAt: string; resourceId: string };
  name?: string;
  phone?: string;
  rescheduleId?: string;
  command?: "cancel" | "modify" | "confirm";
  quartier?: string | null;
  budget?: number | null;
  type?: "studio" | "appartement" | null;
  pieces?: number | null;
  listing?: "vente";
  direct?: boolean;
  options?: string[];
  selected?: string;
}

export interface ConversationState {
  v: 1;
  immo?: ImmoDraft;
  /** « Je n'ai pas compris » d'affilée : au 3e, un agent prend la main. */
  misses: number;
  lastProcessedProviderId?: string;
  neutralSentAt?: string;
  handoverNotifiedAt?: string;
}
export const emptyState = (): ConversationState => ({ v: 1, misses: 0 });

export interface ConversationRow {
  id: string; botId: string; businessId: string; contactId: string; status: ConversationStatus;
  humanHandoverAt?: string | null; lastInboundAt?: string | null; lastMessageAt?: string | null;
  state: ConversationState;
}

export interface StoredMessage {
  conversationId: string; businessId?: string; providerMessageId: string;
  direction: "inbound" | "outbound"; sender: "customer" | "bot" | "business";
  contentType: string; body?: string | null; mediaPath?: string | null; transcription?: string | null;
  templateName?: string | null; deliveryStatus?: string | null; createdAt?: string;
}

export interface CatalogItem {
  id: string; businessId: string; kind: "product" | "service";
  name: string; description?: string | null; priceXaf: number; isAvailable: boolean; imagePath?: string | null;
  listingType?: "location" | "vente" | "service" | null;
  reference?: string | null;
  slug?: string | null;
  attributes?: { type?: string; quartier?: string; pieces?: number; surface_m2?: number | null; disponible_le?: string | null; categorie?: string; zone?: string; delai?: string };
}

export interface ServiceRow { id: string; catalogItemId: string; durationMinutes: number }
export interface FaqRow { id: string; question: string; answer: string; keywords: string[]; isActive: boolean }
export interface OpeningHour { weekday: number; opensAt: string | null; closesAt: string | null; isClosed: boolean }

export interface NotificationRow { businessId: string; kind: "handover" | "customer_message"; title: string; body: string; conversationId?: string | null }

export interface EngineStore {
  getBotContext(botId: string): Promise<BotContext | null>;
  upsertContact(businessId: string, whatsappId: string): Promise<ContactRow>;
  getContact(id: string): Promise<ContactRow | null>;
  updateContact(id: string, patch: { optedOutAt: string | null }): Promise<void>;
  getOrCreateConversation(botId: string, businessId: string, contactId: string): Promise<ConversationRow>;
  getConversation(id: string): Promise<ConversationRow | null>;
  getLatestConversationForContact(contactId: string): Promise<ConversationRow | null>;
  updateConversation(id: string, patch: Partial<Pick<ConversationRow, "status" | "humanHandoverAt" | "lastInboundAt" | "state" | "lastMessageAt">>): Promise<void>;
  insertMessage(m: StoredMessage): Promise<{ inserted: boolean }>;
  recentMessages(conversationId: string, limit: number): Promise<StoredMessage[]>;
  setTranscription(providerMessageId: string, transcription: string): Promise<void>;
  listFaqs(businessId: string): Promise<FaqRow[]>;
  /** Articles PUBLIÉS uniquement. */
  listCatalog(businessId: string): Promise<CatalogItem[]>;
  listServices(businessId: string): Promise<ServiceRow[]>;
  listOpeningHours(businessId: string): Promise<OpeningHour[]>;
  insertNotification(n: NotificationRow): Promise<void>;
  signedImageUrl(path: string): Promise<string | null>;
  markWebhookProcessed(eventId: string): Promise<void>;
  /** Raison du traitement, lue par le diagnostic WhatsApp. */
  recordProcessing?(eventId: string, info: { status: string; detail?: string; attempt?: number }): Promise<void>;
}

/** Données lues au plus une fois par message. */
export interface BusinessData {
  catalog(): Promise<CatalogItem[]>;
  faqs(): Promise<FaqRow[]>;
  hours(): Promise<OpeningHour[]>;
  services(): Promise<ServiceRow[]>;
}

/** Levée quand le créneau vient d'être pris (contrainte d'exclusion en base). */
export class SlotTakenError extends Error {}
