export interface Business { id: string; business_name: string; phone: string | null; city: string | null; address: string | null }
export interface Bot { id: string; welcome_message: string | null; is_enabled: boolean; status: "draft" | "pending_connection" | "active" | "paused" }
export interface WhatsappInfo { phone_number: string | null; connected: boolean }
export interface Me { user_id: string; business_role: string | null; business: Business | null; bot: Bot | null; whatsapp: WhatsappInfo | null }
export interface CatalogItem {
  id: string; name: string; description: string | null; price_xaf: number; is_available: boolean; images: ItemImage[];
  listing_type: "location" | "vente" | "service"; attributes?: ImmoAttributes;
  reference: string | null; slug: string | null; is_published: boolean; public_url: string | null;
}
export interface Summary { handover_waiting: number; bot: { is_enabled: boolean; status: string } | null }
export interface ItemImage { id: string; position: number; url: string | null }
export interface Faq { id: string; question: string; answer: string; keywords: string[]; is_active: boolean }
export interface HoursDay { weekday: number; is_closed: boolean; opens_at: string | null; closes_at: string | null }
export interface ConversationSummary {
  id: string; status: "open" | "human_handover" | "closed"; needs_human: boolean; last_message_at: string | null;
  contact: { id: string; display_name: string | null; whatsapp_id: string | null; anonymized: boolean } | null; preview: string | null; last_sender: string | null;
}
export interface ConversationDetail { id: string; status: string; needs_human: boolean; window_open: boolean; contact: ConversationSummary["contact"] }
export interface ChatMessage {
  id: string; direction: "inbound" | "outbound"; sender: "customer" | "bot" | "business"; content_type: string; body: string | null;
  transcription: string | null; delivery_status: string | null; created_at: string;
}
export interface PageMeta { page: number; limit: number; has_more: boolean }
export interface ImmoAttributes {
  type?: "studio" | "appartement"; quartier?: string; pieces?: number; surface_m2?: number | null; disponible_le?: string | null; options?: string[];
  categorie?: "electricite" | "photovoltaique" | "maintenance"; zone?: string; delai?: string; sur_devis?: boolean;
}
