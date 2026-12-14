import { Hono } from 'hono';
import { z } from 'zod';
import { db, getOwned, idParam, ok, pageSchema, paginate, parseBody, parseQuery, rangeOf, unwrap } from './http';
import type { BusinessEnv, Row } from './types';

export const faqRoutes = new Hono<BusinessEnv>();

const keywords = z.array(z.string().trim().min(1).max(40)).max(10);
const faqBase = z.object({
  question: z.string().trim().min(3).max(300),
  answer: z.string().trim().min(1).max(1500),
  keywords: keywords.default([]),
  is_active: z.boolean().default(true)
}).strict();
const updateSchema = faqBase.partial().strict();

const out = (r: Row) => ({
  id: r.id, question: r.question, answer: r.answer, keywords: r.keywords ?? [], is_active: r.is_active, created_at: r.created_at, updated_at: r.updated_at
});

faqRoutes.get('/faqs', async (c) => {
  const { page, limit } = parseQuery(c, pageSchema.extend({ limit: z.coerce.number().int().min(1).max(200).default(100) }));
  const [from, to] = rangeOf(page, limit);
  const rows = unwrap(
    await db(c).from('faqs').select('*').eq('business_id', c.var.businessId).order('created_at', { ascending: false }).range(from, to), 'faq:list'
  ) as Row[];
  const { items, meta } = paginate(rows, page, limit);
  return ok(c, items.map(out), meta);
});

faqRoutes.post('/faqs', async (c) => {
  const body = await parseBody(c, faqBase);
  const row = unwrap(await db(c).from('faqs').insert({ ...body, business_id: c.var.businessId }).select('*').single(), 'faq:insert') as Row;
  return ok(c, out(row), undefined, 201);
});

faqRoutes.patch('/faqs/:id', async (c) => {
  const id = idParam(c, 'id', 'Question');
  const body = await parseBody(c, updateSchema);
  await getOwned(c, 'faqs', id, 'Question introuvable.');
  const row = unwrap(await db(c).from('faqs').update(body).eq('id', id).eq('business_id', c.var.businessId).select('*').single(), 'faq:update') as Row;
  return ok(c, out(row));
});

faqRoutes.delete('/faqs/:id', async (c) => {
  const id = idParam(c, 'id', 'Question');
  await getOwned(c, 'faqs', id, 'Question introuvable.');
  unwrap(await db(c).from('faqs').delete().eq('id', id).eq('business_id', c.var.businessId), 'faq:delete');
  return ok(c, { id });
});

