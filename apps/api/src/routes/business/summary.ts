import { Hono } from 'hono';
import { db, ok, unwrap, unwrapCount } from './http';
import type { BusinessEnv, Row } from './types';

export const summaryRoutes = new Hono<BusinessEnv>();

/** Pastilles de navigation et état de l'assistant. */
summaryRoutes.get('/summary', async (c) => {
  const mid = c.var.businessId;
  const [waiting, bot] = await Promise.all([
    db(c).from('conversations').select('id', { count: 'exact', head: true }).eq('business_id', mid).eq('status', 'human_handover'),
    db(c).from('bots').select('is_enabled, status').eq('business_id', mid).maybeSingle()
  ]);
  const b = unwrap(bot, 'summary:bot') as Row | null;
  return ok(c, { handover_waiting: unwrapCount(waiting, 'summary:handover'), bot: b ? { is_enabled: !!b.is_enabled, status: b.status } : null });
});
