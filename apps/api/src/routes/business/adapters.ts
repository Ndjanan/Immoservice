/**
 * COUTURE avec les autres zones. Tout appel à un module d'une autre zone passe par CE fichier :
 * si une signature change, c'est le seul endroit à corriger.
 */
import type { Bindings } from '../../env';
import { getSupabaseAdmin } from '../../auth/index';
import { getBotAccess } from '../../bot/access';
import { sendBusinessReply, resumeBot } from '../../engine/index';
import { startConnection, getConnectionStatus } from '../../whatsapp/index';
import { ensureWebhook } from '../../whatsapp/connect';
import { whatsappDiagnostic } from '../../whatsapp/diagnostic';
import { createZernioClient } from '../../whatsapp/zernio-client';
import type { BotAccess } from '@immoservice/shared';

export const botAccess = (env: Bindings, botId: string): Promise<BotAccess> => getBotAccess(env, botId);

type Who = { businessId: string; userId?: string };

export const businessReply = (env: Bindings, a: Who & { conversationId: string; text: string }) =>
  sendBusinessReply(env, a.conversationId, a.text, { businessId: a.businessId, userId: a.userId });
export const resumeBotFor = (env: Bindings, a: Who & { conversationId: string }) =>
  resumeBot(env, a.conversationId, { businessId: a.businessId, userId: a.userId });

/** Le moteur raisonne par bot : on retrouve le bot de l'entreprise (1 bot par entreprise), filtré par business_id. */
async function botIdOf(env: Bindings, businessId: string): Promise<string> {
  const { data, error } = await getSupabaseAdmin(env).from('bots').select('id').eq('business_id', businessId).limit(1).maybeSingle();
  if (error) throw new Error(`Lecture du bot impossible : ${error.message}`);
  if (!data) throw new Error('Aucun bot pour cette entreprise');
  return (data as { id: string }).id;
}

export const beginWhatsappConnection = async (env: Bindings, a: Who): Promise<{ url: string | null; connected: boolean }> => {
  const r = await startConnection(env, await botIdOf(env, a.businessId));
  return r.alreadyConnected ? { url: null, connected: true } : { url: r.authUrl, connected: false };
};
export const whatsappStatus = async (env: Bindings, a: Who): Promise<{ connected: boolean; status: string; phoneNumber?: string }> => {
  const s = await getConnectionStatus(env, await botIdOf(env, a.businessId));
  return { connected: s.status === 'connected', status: s.status, phoneNumber: s.phoneNumber };
};

/**
 * Vérifie/répare le webhook Zernio de ce Worker. Sans `force`, au plus une fois par heure (marqueur KV) : appelé en douce par le tableau de bord.
 * Renvoie null si rien n'a été fait (déjà vérifié récemment).
 */
export async function ensureWhatsappWebhook(env: Bindings, publicApiUrl: string, force: boolean) {
  const key = 'wa:webhook:checked';
  if (!force && env.CACHE) {
    try { if (await env.CACHE.get(key)) return null; } catch { /* KV indisponible : on vérifie */ }
  }
  const r = await ensureWebhook(env, publicApiUrl);
  if (env.CACHE) await env.CACHE.put(key, '1', { expirationTtl: 3600 }).catch(() => undefined);
  return r;
}

export const diagnoseWhatsapp = (env: Bindings, businessId: string, publicApiUrl: string) =>
  whatsappDiagnostic(businessId, { db: getSupabaseAdmin(env), client: createZernioClient(env), publicApiUrl });
