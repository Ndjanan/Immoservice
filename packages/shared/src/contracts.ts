/** Contrats partagés : messagerie WhatsApp, file d'attente, réponses d'API. */
// ---------- WhatsApp / Zernio ----------
export interface Messenger {
  sendText(a: { botId: string; to: string; text: string; idempotencyKey: string }): Promise<{ providerMessageId: string }>;
  sendTemplate(a: { botId: string; to: string; templateName: string; variables: string[]; idempotencyKey: string }): Promise<{ providerMessageId: string }>;
  sendImage(a: { botId: string; to: string; imageUrl: string; caption?: string; idempotencyKey: string }): Promise<{ providerMessageId: string }>;
  downloadMedia(a: { botId: string; mediaRef: string }): Promise<{ data: ArrayBuffer; mime: string }>;
}
export interface IncomingJob {          // message déposé dans la Queue par le webhook
  eventId: string; botId: string; businessId: string; from: string; providerMessageId: string;
  type: 'text' | 'audio' | 'image' | 'other'; text?: string; mediaRef?: string; receivedAt: string;
  referral?: { source: 'click_to_whatsapp'; adId?: string };
}

// ---------- Accès du bot ----------
export interface BotAccess { allowed: boolean; reason?: 'paused' | 'not_connected'; neutralMessage?: string }

// ---------- Réponses d'API ----------
export type ApiErrorCode =
  | 'unauthorized'
  | 'invalid_token'
  | 'token_expired'
  | 'forbidden'
  | 'business_not_found'
  | 'admin_required'
  | 'rate_limited'
  | 'not_found'
  | 'validation_error'
  | 'server_error'
  | (string & {});

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string };
}
export interface ApiOkBody<T> {
  data: T;
}
