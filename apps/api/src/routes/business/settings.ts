import { Hono } from 'hono';
import { z } from 'zod';
import { beginWhatsappConnection, botAccess, diagnoseWhatsapp, ensureWhatsappWebhook, whatsappStatus } from './adapters';
import { resolveBusinessAccess } from '../../db/businesses';
import { db, ok, parseBody, unwrap, type Ctx } from './http';
import { ApiError, type BusinessEnv, type Row } from './types';
import { optionalPhone, optionalText } from './validators';

/** Accessible avec un simple compte connecté : requireAuth. */
export const accountRoutes = new Hono<BusinessEnv>();
/** Réservé à l'équipe : requireBusiness. */
export const settingsRoutes = new Hono<BusinessEnv>();

const CONNECTED = ['connected', 'active', 'open'];
const isConnected = (wa: Row | null) => !!wa && CONNECTED.includes(String(wa.connection_status));

const businessOut = (m: Row) => ({ id: m.id, business_name: m.business_name, phone: m.phone ?? null, city: m.city ?? null, address: m.address ?? null });
const botOut = (b: Row) => ({ id: b.id, welcome_message: b.welcome_message ?? null, is_enabled: !!b.is_enabled, status: b.status ?? 'draft' });
const waOut = (wa: Row | null) => (wa ? { phone_number: wa.phone_number ?? null, connected: isConnected(wa) } : null);

/** L'agence, si l'utilisateur en est membre (business_users), et rien d'autre que BUSINESS_ID. */
async function loadAccount(c: Ctx, userId: string) {
  const none = { business: null, bot: null, wa: null, role: null as string | null };
  const access = await resolveBusinessAccess(db(c), userId, { deploymentBusinessId: c.env.BUSINESS_ID || null });
  if (!access.ok) return none;
  const business = unwrap(await db(c).from('businesses').select('*').eq('id', access.access.id).is('deleted_at', null).maybeSingle(), 'me:business') as Row | null;
  if (!business) return none;
  const bot = unwrap(await db(c).from('bots').select('*').eq('business_id', business.id).maybeSingle(), 'me:bot') as Row | null;
  const waRows = unwrap(await db(c).from('whatsapp_accounts').select('*').eq('business_id', business.id).order('created_at', { ascending: false }).limit(1), 'me:wa') as Row[];
  return { business, bot, wa: waRows[0] ?? null, role: access.access.role as string };
}

accountRoutes.get('/me', async (c) => {
  const { business, bot, wa, role } = await loadAccount(c, c.var.userId);
  return ok(c, { user_id: c.var.userId, business_role: role, business: business ? businessOut(business) : null, bot: bot ? botOut(bot) : null, whatsapp: waOut(wa) });
});

const settingsSchema = z.object({
  business: z.object({ business_name: z.string().trim().min(2).max(80), phone: optionalPhone, city: optionalText(60), address: optionalText(200) }).partial().strict().optional(),
  bot: z.object({ welcome_message: z.string().trim().min(1).max(500) }).partial().strict().optional()
}).strict().refine((v) => v.business || v.bot, 'Rien à modifier');

settingsRoutes.patch('/settings', async (c) => {
  const body = await parseBody(c, settingsSchema);
  const mid = c.var.businessId;
  if (body.business && Object.keys(body.business).length) unwrap(await db(c).from('businesses').update(body.business).eq('id', mid), 'settings:business');
  if (body.bot && Object.keys(body.bot).length) unwrap(await db(c).from('bots').update(body.bot).eq('business_id', mid), 'settings:bot');
  const { business, bot } = await loadAccount(c, c.var.userId);
  return ok(c, { business: businessOut(business!), bot: bot ? botOut(bot) : null });
});

// ---------- Interrupteur du bot ----------
// Raisons de pause que l'agence peut lever lui-même en réessayant (le contrôle d'accès du bot tranche ensuite).
const SELF_RESUMABLE = [null, '', 'business', 'not_connected'];
const ACCESS_MESSAGE: Record<string, string> = {
  paused: 'Votre assistant est en pause. Contactez votre prestataire.',
  not_connected: "Connectez d'abord votre numéro WhatsApp pour activer votre assistant."
};

settingsRoutes.patch('/bot/enabled', async (c) => {
  const { enabled } = await parseBody(c, z.object({ enabled: z.boolean() }).strict());
  const mid = c.var.businessId;
  const bot = unwrap(await db(c).from('bots').select('*').eq('business_id', mid).maybeSingle(), 'bot:get') as Row | null;
  if (!bot) throw new ApiError(404, 'introuvable', 'Assistant introuvable.');

  if (!enabled) {
    const patch: Row = { is_enabled: false };
    if (bot.status === 'active') { patch.status = 'paused'; patch.paused_reason = 'business'; }
    const row = unwrap(await db(c).from('bots').update(patch).eq('id', bot.id).eq('business_id', mid).select('*').single(), 'bot:disable') as Row;
    return ok(c, botOut(row));
  }

  if (bot.status === 'paused' && !SELF_RESUMABLE.includes(bot.paused_reason ?? null)) {
    throw new ApiError(409, 'bot_suspendu', ACCESS_MESSAGE.paused);
  }
  const { wa } = await loadAccount(c, c.var.userId);
  if (!isConnected(wa)) throw new ApiError(409, 'whatsapp_non_connecte', ACCESS_MESSAGE.not_connected);

  // On active d'abord, puis on interroge le contrôle d'accès ; s'il refuse, on revient en arrière.
  const row = unwrap(await db(c).from('bots').update({ is_enabled: true, status: 'active', paused_reason: null }).eq('id', bot.id).eq('business_id', mid).select('*').single(), 'bot:enable') as Row;
  const access = await botAccess(c.env, bot.id);
  if (!access.allowed) {
    unwrap(await db(c).from('bots').update({ is_enabled: bot.is_enabled, status: bot.status, paused_reason: bot.paused_reason ?? null }).eq('id', bot.id).eq('business_id', mid), 'bot:rollback');
    throw new ApiError(409, `acces_${access.reason ?? 'refuse'}`, ACCESS_MESSAGE[access.reason ?? 'paused'] ?? ACCESS_MESSAGE.paused);
  }
  return ok(c, botOut(row));
});

// ---------- Connexion WhatsApp ----------
settingsRoutes.post('/whatsapp/connect', async (c) => {
  try {
    const { url, connected } = await beginWhatsappConnection(c.env, { businessId: c.var.businessId });
    // Numéro relié : on s'assure aussi que Zernio nous envoie les messages (sinon l'assistant resterait muet).
    if (connected) await ensureWhatsappWebhook(c.env, new URL(c.req.url).origin, true).catch((e) => console.error(JSON.stringify({ level: 'error', scope: 'business-api', action: 'wa-webhook', message: String(e) })));
    return ok(c, { url, connected });
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', scope: 'business-api', action: 'wa-connect', message: String(e) }));
    throw new ApiError(502, 'connexion_impossible', 'Impossible de lancer la connexion WhatsApp pour le moment. Réessayez dans un instant.');
  }
});

settingsRoutes.get('/whatsapp/status', async (c) => {
  try {
    const s = await whatsappStatus(c.env, { businessId: c.var.businessId });
    return ok(c, { connected: s.connected, status: s.status, phone_number: s.phoneNumber ?? null });
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', scope: 'business-api', action: 'wa-status', message: String(e) }));
    throw new ApiError(502, 'statut_indisponible', "Impossible de vérifier la connexion WhatsApp pour le moment.");
  }
});

/** Répare la réception des messages : crée / réactive le webhook Zernio vers ce Worker. `{ force: true }` = vérification immédiate. */
settingsRoutes.post('/whatsapp/webhook', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { force?: boolean };
  try {
    const r = await ensureWhatsappWebhook(c.env, new URL(c.req.url).origin, body?.force === true);
    return ok(c, r ? { checked: true, action: r.action } : { checked: false });
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', scope: 'business-api', action: 'wa-webhook', message: String(e) }));
    throw new ApiError(502, 'webhook_impossible', "Impossible de configurer la réception des messages pour le moment. Vérifiez la clé Zernio et le secret du webhook dans Cloudflare.");
  }
});

/** Diagnostic de la chaîne WhatsApp → assistant (lecture seule) : dit quel maillon est en panne et quoi faire. */
settingsRoutes.get('/whatsapp/diagnostic', async (c) => {
  try {
    return ok(c, { steps: await diagnoseWhatsapp(c.env, c.var.businessId, new URL(c.req.url).origin) });
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', scope: 'business-api', action: 'wa-diagnostic', message: String(e) }));
    throw new ApiError(502, 'diagnostic_impossible', 'Diagnostic indisponible pour le moment. Réessayez dans un instant.');
  }
});
