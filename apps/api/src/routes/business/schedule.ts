import { Hono } from 'hono';
import { z } from 'zod';
import { audit, db, getOwned, idParam, ok, parseBody, unwrap } from './http';
import { ApiError, type BusinessEnv, type Row } from './types';
import { hhmm, timeSchema } from './validators';
import { agentAction } from '../../engine/immo/jobs';
import { EngineActionError } from '../../engine/actions';
import { defaultDeps } from '../../engine/wiring';

export const scheduleRoutes = new Hono<BusinessEnv>();

// ---------- Horaires d'ouverture ----------
// weekday : 0 = dimanche … 6 = samedi (même convention que Date.getDay() et Postgres EXTRACT(DOW)).
const DEFAULT_HOURS = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday, is_closed: weekday === 0, opens_at: '08:00', closes_at: '18:00'
}));

const hoursSchema = z.object({
  hours: z.array(z.object({
    weekday: z.number().int().min(0).max(6),
    is_closed: z.boolean(),
    opens_at: timeSchema.nullable().default(null),
    closes_at: timeSchema.nullable().default(null)
  }).strict()).min(1).max(7)
}).strict().superRefine((v, ctx) => {
  const seen = new Set<number>();
  v.hours.forEach((h, i) => {
    if (seen.has(h.weekday)) ctx.addIssue({ code: 'custom', path: ['hours', i, 'weekday'], message: 'Jour en double' });
    seen.add(h.weekday);
    if (!h.is_closed) {
      if (!h.opens_at || !h.closes_at) ctx.addIssue({ code: 'custom', path: ['hours', i], message: 'Heures manquantes' });
      else if (h.opens_at >= h.closes_at) ctx.addIssue({ code: 'custom', path: ['hours', i], message: "L'ouverture doit être avant la fermeture" });
    }
  });
});

const hoursOut = (r: Row) => ({ weekday: r.weekday, is_closed: !!r.is_closed, opens_at: hhmm(r.opens_at), closes_at: hhmm(r.closes_at) });

scheduleRoutes.get('/opening-hours', async (c) => {
  const rows = unwrap(await db(c).from('opening_hours').select('*').eq('business_id', c.var.businessId).order('weekday', { ascending: true }), 'hours:list') as Row[];
  if (rows.length === 0) return ok(c, DEFAULT_HOURS, { is_default: true });
  const byDay = new Map(rows.map((r) => [r.weekday, hoursOut(r)]));
  return ok(c, DEFAULT_HOURS.map((d) => byDay.get(d.weekday) ?? { weekday: d.weekday, is_closed: true, opens_at: null, closes_at: null }), { is_default: false });
});

scheduleRoutes.put('/opening-hours', async (c) => {
  const { hours } = await parseBody(c, hoursSchema);
  const existing = unwrap(await db(c).from('opening_hours').select('id, weekday').eq('business_id', c.var.businessId), 'hours:existing') as Row[];
  const idByDay = new Map(existing.map((r) => [r.weekday, r.id]));
  for (const h of hours) {
    const values = { weekday: h.weekday, is_closed: h.is_closed, opens_at: h.is_closed ? null : h.opens_at, closes_at: h.is_closed ? null : h.closes_at };
    const id = idByDay.get(h.weekday);
    if (id) unwrap(await db(c).from('opening_hours').update(values).eq('id', id).eq('business_id', c.var.businessId), 'hours:update');
    else unwrap(await db(c).from('opening_hours').insert({ ...values, business_id: c.var.businessId }), 'hours:insert');
  }
  const rows = unwrap(await db(c).from('opening_hours').select('*').eq('business_id', c.var.businessId).order('weekday', { ascending: true }), 'hours:list') as Row[];
  return ok(c, rows.map(hoursOut), { is_default: false });
});

/** Immoservice : l'agent confirme, déplace ou annule ; le client est prévenu. */
scheduleRoutes.post('/appointments/:id/action', async (c) => {
  const id = idParam(c, 'id', 'Rendez-vous');
  const body = await parseBody(c, z.object({
    action: z.enum(['confirm', 'move', 'cancel', 'done', 'no_show']),
    starts_at: z.string().datetime({ offset: true }).optional(),
    resource_id: z.string().uuid().optional()
  }).strict());
  await getOwned(c, 'appointments', id, 'Rendez-vous introuvable.');
  try {
    const out = await agentAction(defaultDeps(c.env), id, body.action, { businessId: c.var.businessId, startsAt: body.starts_at, resourceId: body.resource_id });
    await audit(c, 'appointment.agent_action', 'appointment', id, { action: body.action });
    return ok(c, { id, ...out });
  } catch (e) {
    if (e instanceof EngineActionError) throw new ApiError(e.code === 'not_found' ? 404 : 409, e.code === 'not_found' ? 'introuvable' : 'transition_interdite', e.message);
    throw e;
  }
});
