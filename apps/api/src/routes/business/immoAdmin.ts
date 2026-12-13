/** Tableau de bord Immoservice : agenda, ressources, prospects, notifications, statistiques. Toujours filtré par business_id. */
import { Hono } from 'hono';
import { z } from 'zod';
import { isPushEndpoint } from '../../push/webpush';
import { audit, db, getOwned, idParam, ok, parseBody, parseQuery, startOfTodayWat, unwrap, unwrapCount, type Ctx } from './http';
import { ApiError, type BusinessEnv, type Row } from './types';

export const immoAdminRoutes = new Hono<BusinessEnv>();
const iso = z.string().datetime({ offset: true });
const uuid = z.string().uuid();
const head = { count: 'exact', head: true } as const;
const uniq = (xs: unknown[]) => [...new Set(xs.filter(Boolean))] as string[];

async function byId(c: Ctx, table: string, columns: string, ids: string[]) {
  if (!ids.length) return new Map<string, Row>();
  const rows = unwrap(await db(c).from(table).select(columns).eq('business_id', c.var.businessId).in('id', ids), `immo:${table}`) as unknown as Row[];
  return new Map(rows.map((r) => [r.id as string, r]));
}

async function serializeAppointments(c: Ctx, rows: Row[]) {
  const contacts = await byId(c, 'contacts', 'id, display_name, whatsapp_id', uniq(rows.map((r) => r.contact_id)));
  const resources = await byId(c, 'resources', 'id, full_name', uniq(rows.map((r) => r.resource_id)));
  const services = await byId(c, 'services', 'id, catalog_item_id', uniq(rows.map((r) => r.service_id)));
  const items = await byId(c, 'catalog_items', 'id, name, reference', uniq([...rows.map((r) => r.property_id), ...[...services.values()].map((s) => s.catalog_item_id)]));
  return rows.map((r) => {
    const item = items.get(r.property_id ?? services.get(r.service_id)?.catalog_item_id);
    const contact = contacts.get(r.contact_id);
    const details = (r.details ?? {}) as Record<string, string>;
    return {
      id: r.id, kind: r.kind, status: r.status, starts_at: r.starts_at, ends_at: r.ends_at, hold_expires_at: r.hold_expires_at ?? null,
      address: r.address ?? null, notes: r.notes ?? null, has_photo: !!details.photo,
      client: { name: details.nom ?? contact?.display_name ?? null, phone: details.telephone ?? contact?.whatsapp_id ?? null },
      resource: resources.has(r.resource_id) ? { id: r.resource_id, name: resources.get(r.resource_id)!.full_name } : null,
      item: item ? { name: item.name, reference: item.reference } : null
    };
  });
}

const agendaQuery = z.object({ from: iso, to: iso, resource_id: uuid.optional(), kind: z.enum(['visit', 'intervention']).optional() });

immoAdminRoutes.get('/immo/appointments', async (c) => {
  const q = parseQuery(c, agendaQuery);
  if (Date.parse(q.to) - Date.parse(q.from) > 62 * 86_400_000) throw new ApiError(422, 'periode_trop_longue', 'Choisissez une période de deux mois maximum.');
  let base = db(c).from('appointments').select('*').eq('business_id', c.var.businessId).in('kind', q.kind ? [q.kind] : ['visit', 'intervention']).gte('starts_at', q.from).lt('starts_at', q.to);
  if (q.resource_id) base = base.eq('resource_id', q.resource_id);
  const rows = unwrap(await base.order('starts_at', { ascending: true }).limit(500), 'immo:agenda') as Row[];
  // À traiter quelle que soit la semaine affichée : demandes non confirmées et demandes sans créneau.
  const pending = unwrap(await db(c).from('appointments').select('*').eq('business_id', c.var.businessId).eq('status', 'requested').in('kind', ['visit', 'intervention']).order('starts_at', { ascending: true }).limit(50), 'immo:pending') as Row[];
  return ok(c, { appointments: await serializeAppointments(c, rows), pending: await serializeAppointments(c, pending) });
});

immoAdminRoutes.get('/immo/appointments/:id/photo', async (c) => {
  const row = await getOwned(c, 'appointments', idParam(c, 'id', 'Rendez-vous'), 'Rendez-vous introuvable.');
  const path = (row.details as Record<string, string> | null)?.photo;
  if (!path || !path.startsWith(`${c.var.businessId}/`)) throw new ApiError(404, 'introuvable', 'Aucune photo.');
  const signed = await db(c).storage.from('catalog-images').createSignedUrl(path, 300);
  if (signed.error || !signed.data) throw new ApiError(500, 'erreur_base', 'Photo indisponible.');
  return ok(c, { url: signed.data.signedUrl });
});

immoAdminRoutes.get('/immo/home', async (c) => {
  const mid = c.var.businessId, start = startOfTodayWat(), end = new Date(start.getTime() + 86_400_000);
  const [today, pending, leads, waiting] = await Promise.all([
    db(c).from('appointments').select('*').eq('business_id', mid).in('kind', ['visit', 'intervention']).neq('status', 'cancelled').gte('starts_at', start.toISOString()).lt('starts_at', end.toISOString()).order('starts_at', { ascending: true }),
    db(c).from('appointments').select('id', head).eq('business_id', mid).eq('status', 'requested'),
    db(c).from('leads').select('id', head).eq('business_id', mid).eq('status', 'new'),
    db(c).from('conversations').select('id', head).eq('business_id', mid).eq('status', 'human_handover')
  ]);
  return ok(c, {
    today: await serializeAppointments(c, unwrap(today, 'immo:today') as Row[]),
    to_confirm: unwrapCount(pending, 'immo:to_confirm'), new_leads: unwrapCount(leads, 'immo:new_leads'), waiting_messages: unwrapCount(waiting, 'immo:waiting')
  });
});

// ---------- Ressources (agents, techniciens) ----------
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const ranges = z.array(z.tuple([hhmm, hhmm]).refine(([a, b]) => a < b, 'La fin doit suivre le début')).max(3)
  .refine((r) => r.every(([a], i) => i === 0 || a >= r[i - 1][1]), 'Les plages se chevauchent');
const words = z.array(z.string().trim().min(1).max(40)).max(20);
const resourceSchema = z.object({
  full_name: z.string().trim().min(1).max(80), role: z.enum(['agent', 'technician']), phone: z.string().trim().max(20).nullable().optional(),
  zones: words, skills: z.array(z.enum(['electricite', 'photovoltaique', 'maintenance'])).max(3),
  weekly_hours: z.record(z.enum(['0', '1', '2', '3', '4', '5', '6']), ranges), is_active: z.boolean()
}).strict();
const RESOURCE_COLS = 'id, full_name, role, phone, zones, skills, weekly_hours, is_active';

immoAdminRoutes.get('/resources', async (c) => {
  const rows = unwrap(await db(c).from('resources').select(RESOURCE_COLS).eq('business_id', c.var.businessId).order('full_name', { ascending: true }), 'resources:list') as Row[];
  const absences = unwrap(await db(c).from('resource_absences').select('id, resource_id, starts_at, ends_at, reason').eq('business_id', c.var.businessId).gt('ends_at', new Date().toISOString()).order('starts_at', { ascending: true }), 'resources:absences') as Row[];
  return ok(c, rows.map((r) => ({ ...r, absences: absences.filter((a) => a.resource_id === r.id) })));
});
immoAdminRoutes.post('/resources', async (c) => {
  const body = await parseBody(c, resourceSchema);
  const row = unwrap(await db(c).from('resources').insert({ ...body, business_id: c.var.businessId }).select(RESOURCE_COLS).single(), 'resources:insert') as Row;
  await audit(c, 'resource.created', 'resource', row.id as string, {});
  return ok(c, row, undefined, 201);
});
immoAdminRoutes.patch('/resources/:id', async (c) => {
  const id = idParam(c, 'id', 'Personne');
  const body = await parseBody(c, resourceSchema.partial());
  await getOwned(c, 'resources', id, 'Personne introuvable.');
  const row = unwrap(await db(c).from('resources').update(body).eq('id', id).eq('business_id', c.var.businessId).select(RESOURCE_COLS).single(), 'resources:update') as Row;
  await audit(c, 'resource.updated', 'resource', id, {});
  return ok(c, row);
});
immoAdminRoutes.post('/resources/:id/absences', async (c) => {
  const id = idParam(c, 'id', 'Personne');
  const body = await parseBody(c, z.object({ starts_at: iso, ends_at: iso, reason: z.string().trim().max(120).optional() }).strict().refine((v) => v.ends_at > v.starts_at || Date.parse(v.ends_at) > Date.parse(v.starts_at), 'Période invalide'));
  await getOwned(c, 'resources', id, 'Personne introuvable.');
  const row = unwrap(await db(c).from('resource_absences').insert({ ...body, resource_id: id, business_id: c.var.businessId }).select('id, starts_at, ends_at, reason').single(), 'absences:insert') as Row;
  return ok(c, row, undefined, 201);
});
immoAdminRoutes.delete('/absences/:id', async (c) => {
  const id = idParam(c, 'id', 'Absence');
  await getOwned(c, 'resource_absences', id, 'Absence introuvable.');
  unwrap(await db(c).from('resource_absences').delete().eq('id', id).eq('business_id', c.var.businessId), 'absences:delete');
  return ok(c, { id });
});

// ---------- Prospects ----------
const leadStatus = z.enum(['new', 'demo_sent', 'appointment_set', 'quote_sent', 'client', 'lost']);
immoAdminRoutes.get('/leads', async (c) => {
  const { status, page } = parseQuery(c, z.object({ status: leadStatus.optional(), page: z.coerce.number().int().min(1).max(500).default(1) }));
  let q = db(c).from('leads').select('id, full_name, phone, need, item_id, source, status, created_at').eq('business_id', c.var.businessId);
  if (status) q = q.eq('status', status);
  const rows = unwrap(await q.order('created_at', { ascending: false }).range((page - 1) * 30, page * 30), 'leads:list') as Row[];
  const items = await byId(c, 'catalog_items', 'id, name, reference', uniq(rows.map((r) => r.item_id)));
  return ok(c, rows.slice(0, 30).map((r) => ({ ...r, item: items.get(r.item_id) ?? null })), { has_more: rows.length > 30 });
});
immoAdminRoutes.patch('/leads/:id', async (c) => {
  const id = idParam(c, 'id', 'Prospect');
  const { status } = await parseBody(c, z.object({ status: leadStatus }).strict());
  await getOwned(c, 'leads', id, 'Prospect introuvable.');
  unwrap(await db(c).from('leads').update({ status }).eq('id', id).eq('business_id', c.var.businessId), 'leads:update');
  return ok(c, { id, status });
});

// ---------- Notifications ----------
immoAdminRoutes.get('/notifications', async (c) => {
  const mid = c.var.businessId;
  const rows = unwrap(await db(c).from('business_notifications').select('id, kind, title, body, read_at, created_at, conversation_id, appointment_id, lead_id').eq('business_id', mid).order('created_at', { ascending: false }).limit(50), 'notifications:list') as Row[];
  const unread = unwrapCount(await db(c).from('business_notifications').select('id', head).eq('business_id', mid).is('read_at', null), 'notifications:unread');
  return ok(c, rows, { unread });
});
immoAdminRoutes.post('/notifications/read', async (c) => {
  const { ids } = await parseBody(c, z.object({ ids: z.array(uuid).max(200).optional() }).strict());
  let q = db(c).from('business_notifications').update({ read_at: new Date().toISOString() }).eq('business_id', c.var.businessId).is('read_at', null);
  if (ids) q = q.in('id', ids);
  unwrap(await q, 'notifications:read');
  return ok(c, { ok: true });
});

// ---------- Statistiques ----------
immoAdminRoutes.get('/immo/stats', async (c) => {
  const { days } = parseQuery(c, z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }));
  const mid = c.var.businessId, since = new Date(Date.now() - days * 86_400_000).toISOString();
  const appts = () => db(c).from('appointments').select('id', head).eq('business_id', mid).gte('created_at', since);
  const [conversations, visits, interventions, confirmed] = await Promise.all([
    db(c).from('conversations').select('id', head).eq('business_id', mid).gte('last_message_at', since),
    appts().eq('kind', 'visit'), appts().eq('kind', 'intervention'),
    appts().in('kind', ['visit', 'intervention']).not('confirmed_at', 'is', null).neq('status', 'cancelled')
  ]);
  return ok(c, { days, conversations: unwrapCount(conversations, 'stats:conv'), visit_requests: unwrapCount(visits, 'stats:visits'), interventions: unwrapCount(interventions, 'stats:interventions'), confirmed: unwrapCount(confirmed, 'stats:confirmed') });
});

// ---------- Notifications push ----------
immoAdminRoutes.get('/push/key', (c) => ok(c, { key: c.env.VAPID_PRIVATE_KEY ? c.env.VAPID_PUBLIC_KEY ?? null : null }));
immoAdminRoutes.post('/push/subscribe', async (c) => {
  const body = await parseBody(c, z.object({
    endpoint: z.string().max(1000).refine(isPushEndpoint, 'Service de notification non reconnu'),
    keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{16,44}$/) }).strict()
  }).strict());
  // Un appareil = un abonnement : il suit la dernière personne qui s'y est connectée.
  unwrap(await db(c).from('push_subscriptions').upsert({ business_id: c.var.businessId, user_id: c.var.userId, endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth }, { onConflict: 'endpoint' }), 'push:subscribe');
  return ok(c, { ok: true }, undefined, 201);
});
