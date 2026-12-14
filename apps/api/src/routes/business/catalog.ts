import { Hono } from 'hono';
import { z } from 'zod';
import { background, db, getOwned, idParam, ok, pageSchema, paginate, parseBody, parseQuery, rangeOf, unwrap, type Ctx } from './http';
import { assertOwnPath, BUCKET, IMAGE_TYPES, imagePrefix, MAX_IMAGES_PER_ITEM, signPaths } from './storage';
import { ApiError, type BusinessEnv, type Row } from './types';
import { optionalText } from './validators';
import { attributesSchemaFor, bumpCatalogVersion, listingType, publicUrl, slugify } from './immo';

export const catalogRoutes = new Hono<BusinessEnv>();

// ---------- Schémas ----------
const itemBase = z.object({
  listing_type: listingType,
  name: z.string().trim().min(1).max(120),
  description: optionalText(2000).optional(),
  price_xaf: z.number().int().min(0).max(2_000_000_000),   // FCFA entiers (limite int4)
  attributes: z.record(z.unknown()),                        // validé selon listing_type
  is_available: z.boolean().default(true),
  is_published: z.boolean().default(true)
}).strict();
const updateSchema = z.object({
  name: itemBase.shape.name, description: optionalText(2000), price_xaf: itemBase.shape.price_xaf, attributes: itemBase.shape.attributes,
  is_available: z.boolean(), is_published: z.boolean()
}).partial().strict();

const listQuery = pageSchema.extend({
  q: z.string().trim().max(60).optional(),
  listing_type: listingType.optional(),
  quartier: z.string().trim().max(40).optional(),
  published: z.enum(['1', '0']).optional()
});
/** Durée par défaut d'une intervention. */
const SERVICE_MINUTES = 90;

function parseAttributes(type: z.infer<typeof listingType>, value: unknown) {
  const r = attributesSchemaFor(type).safeParse(value);
  if (!r.success) throw new ApiError(422, 'donnees_invalides', `Données invalides : ${r.error.issues.map((i) => i.path.join('.') || i.message).join(', ')}.`);
  return r.data;
}

// ---------- Sérialisation ----------
async function loadImages(c: Ctx, itemIds: string[]): Promise<Map<string, Row[]>> {
  const out = new Map<string, Row[]>();
  if (itemIds.length === 0) return out;
  const rows = unwrap(
    await db(c).from('catalog_item_images').select('*').eq('business_id', c.var.businessId).in('item_id', itemIds).order('position', { ascending: true }),
    'images:list'
  ) as Row[];
  const urls = await signPaths(db(c), rows.map((r) => r.storage_path));
  for (const r of rows) {
    const list = out.get(r.item_id) ?? [];
    list.push({
      id: r.id, position: r.position,
      url: urls.get(r.storage_path) ?? null
    });
    out.set(r.item_id, list);
  }
  return out;
}

async function serialize(c: Ctx, items: Row[]) {
  const images = await loadImages(c, items.map((i) => i.id as string));
  return items.map((i) => ({
    id: i.id, name: i.name, description: i.description ?? null, price_xaf: i.price_xaf, is_available: i.is_available, created_at: i.created_at,
    images: images.get(i.id) ?? [], listing_type: i.listing_type, attributes: i.attributes ?? {}, reference: i.reference ?? null, slug: i.slug ?? null,
    is_published: i.is_published ?? true, public_url: publicUrl(c.env?.PUBLIC_SITE_URL, i.listing_type, i.slug)
  }));
}

const getItem = (c: Ctx, id: string) => getOwned(c, 'catalog_items', id, 'Article introuvable.', { softDelete: true });

// ---------- Articles ----------
catalogRoutes.get('/catalog', async (c) => {
  const { page, limit, q, listing_type, quartier, published } = parseQuery(c, listQuery);
  const [from, to] = rangeOf(page, limit);
  let query = db(c).from('catalog_items').select('*').eq('business_id', c.var.businessId).is('deleted_at', null);
  if (listing_type) query = query.eq('listing_type', listing_type);
  if (quartier) query = query.eq('attributes->>quartier', quartier);
  if (published) query = query.eq('is_published', published === '1');
  if (q) query = query.ilike('name', `%${q.replace(/[%_,()\\]/g, ' ')}%`);
  const rows = unwrap(await query.order('created_at', { ascending: false }).range(from, to), 'catalog:list') as Row[];
  const { items, meta } = paginate(rows, page, limit);
  return ok(c, await serialize(c, items), meta);
});

catalogRoutes.get('/catalog/:id', async (c) => {
  const item = await getItem(c, idParam(c, 'id', 'Article'));
  return ok(c, (await serialize(c, [item]))[0]);
});

catalogRoutes.post('/catalog', async (c) => {
  const body = await parseBody(c, itemBase);
  const isService = body.listing_type === 'service';
  const attributes = parseAttributes(body.listing_type, body.attributes);
  // Slug stable (jamais recalculé au renommage) ; suffixe si déjà pris.
  const base = slugify(`${body.name} ${isService ? '' : 'immoservice'}`) || 'article';
  const taken = unwrap(await db(c).from('catalog_items').select('slug').eq('business_id', c.var.businessId).ilike('slug', `${base}%`), 'catalog:slugs') as Row[];
  const used = new Set(taken.map((r) => r.slug));
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
  const inserted = unwrap(
    await db(c).from('catalog_items').insert({
      ...body, attributes, slug, public_url: publicUrl(c.env?.PUBLIC_SITE_URL, body.listing_type, slug),
      kind: isService ? 'service' : 'product', business_id: c.var.businessId
    }).select('*').single(), 'catalog:insert'
  ) as Row;
  if (isService) unwrap(await db(c).from('services').insert({ catalog_item_id: inserted.id, business_id: c.var.businessId, duration_minutes: SERVICE_MINUTES, buffer_minutes: 15 }), 'services:insert');
  bumpCatalogVersion(c);
  return ok(c, (await serialize(c, [inserted]))[0], undefined, 201);
});

catalogRoutes.patch('/catalog/:id', async (c) => {
  const id = idParam(c, 'id', 'Article');
  const body = await parseBody(c, updateSchema);
  let current = await getItem(c, id);
  if (body.attributes !== undefined) body.attributes = parseAttributes(current.listing_type, body.attributes);
  if (Object.keys(body).length > 0) {
    current = unwrap(
      await db(c).from('catalog_items').update(body).eq('id', id).eq('business_id', c.var.businessId).is('deleted_at', null).select('*').single(), 'catalog:update'
    ) as Row;
  }
  bumpCatalogVersion(c);
  return ok(c, (await serialize(c, [current]))[0]);
});

/** Suppression « douce » : les rendez-vous passés gardent la référence. */
catalogRoutes.delete('/catalog/:id', async (c) => {
  const id = idParam(c, 'id', 'Article');
  const item = await getItem(c, id);
  unwrap(await db(c).from('catalog_items').update({ deleted_at: new Date().toISOString(), is_available: false }).eq('id', id).eq('business_id', c.var.businessId), 'catalog:delete');
  if (item.listing_type === 'service') unwrap(await db(c).from('services').update({ is_active: false }).eq('catalog_item_id', id).eq('business_id', c.var.businessId), 'services:deactivate');
  bumpCatalogVersion(c);
  return ok(c, { id });
});

// ---------- Images (upload direct vers Supabase Storage par URL signée : le Worker ne transporte pas les fichiers) ----------
catalogRoutes.post('/catalog/:id/images/upload-url', async (c) => {
  const id = idParam(c, 'id', 'Article');
  const { content_type } = await parseBody(c, z.object({ content_type: z.enum(['image/jpeg', 'image/png']) }).strict());
  await getItem(c, id);
  const count = unwrap(await db(c).from('catalog_item_images').select('id').eq('business_id', c.var.businessId).eq('item_id', id), 'images:count') as Row[];
  if (count.length >= MAX_IMAGES_PER_ITEM) {
    throw new ApiError(409, 'trop_de_photos', `Vous pouvez ajouter ${MAX_IMAGES_PER_ITEM} photos au maximum par article.`);
  }
  const path = `${imagePrefix(c.var.businessId, id)}${crypto.randomUUID()}.${IMAGE_TYPES[content_type]}`;
  const { data, error } = await db(c).storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error(JSON.stringify({ level: 'error', scope: 'business-api', action: 'signed-upload', message: error?.message }));
    throw new ApiError(502, 'stockage_indisponible', "Impossible d'envoyer la photo pour le moment. Réessayez.");
  }
  return ok(c, { bucket: BUCKET, path, token: data.token });
});

catalogRoutes.post('/catalog/:id/images', async (c) => {
  const id = idParam(c, 'id', 'Article');
  const { storage_path } = await parseBody(c, z.object({ storage_path: z.string().min(10).max(300) }).strict());
  await getItem(c, id);
  assertOwnPath(storage_path, c.var.businessId, id);
  // la photo doit réellement avoir été envoyée
  const probe = await db(c).storage.from(BUCKET).createSignedUrl(storage_path, 60);
  if (probe.error || !probe.data) throw new ApiError(422, 'photo_absente', "La photo n'a pas été envoyée. Réessayez.");
  const existing = unwrap(await db(c).from('catalog_item_images').select('id').eq('business_id', c.var.businessId).eq('item_id', id), 'images:count') as Row[];
  if (existing.length >= MAX_IMAGES_PER_ITEM) throw new ApiError(409, 'trop_de_photos', `Vous pouvez ajouter ${MAX_IMAGES_PER_ITEM} photos au maximum par article.`);
  const row = unwrap(
    await db(c).from('catalog_item_images').insert({ business_id: c.var.businessId, item_id: id, storage_path, position: existing.length }).select('*').single(),
    'images:insert'
  ) as Row;
  bumpCatalogVersion(c);
  return ok(c, (await loadImages(c, [id])).get(id)?.find((i) => i.id === row.id), undefined, 201);
});

async function getImage(c: Ctx, itemId: string, imageId: string): Promise<Row> {
  await getItem(c, itemId);
  const row = unwrap(
    await db(c).from('catalog_item_images').select('*').eq('id', imageId).eq('item_id', itemId).eq('business_id', c.var.businessId).maybeSingle(), 'images:get'
  ) as Row | null;
  if (!row) throw new ApiError(404, 'introuvable', 'Photo introuvable.');
  return row;
}

catalogRoutes.delete('/catalog/:id/images/:imageId', async (c) => {
  const itemId = idParam(c, 'id', 'Article');
  const imageId = idParam(c, 'imageId', 'Photo');
  const img = await getImage(c, itemId, imageId);
  unwrap(await db(c).from('catalog_item_images').delete().eq('id', imageId).eq('business_id', c.var.businessId), 'images:delete');
  const paths = [img.storage_path as string];
  background(c, db(c).storage.from(BUCKET).remove(paths));
  bumpCatalogVersion(c);
  return ok(c, { id: imageId });
});

