/** Champs immobiliers / services du catalogue (spécification Immoservice §4). */
import { z } from 'zod';
import type { Ctx } from './http';
import { background } from './http';

export const listingType = z.enum(['location', 'vente', 'service']);

export const propertyAttributes = z.object({
  type: z.enum(['studio', 'appartement']),
  quartier: z.enum(['Logpom', 'Logbessou', 'autre']),
  pieces: z.number().int().min(1).max(20),
  surface_m2: z.number().positive().max(10_000).nullable().default(null),
  disponible_le: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  options: z.array(z.enum(['parking', 'eau', 'electricite', 'securite'])).max(4).default([])
}).strict();

export const serviceAttributes = z.object({
  categorie: z.enum(['electricite', 'photovoltaique', 'maintenance']),
  zone: z.string().trim().max(120).default(''),
  delai: z.string().trim().max(120).default(''),
  sur_devis: z.boolean().default(true)
}).strict();

export const attributesSchemaFor = (t: z.infer<typeof listingType>) => (t === 'service' ? serviceAttributes : propertyAttributes);

export const slugify = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

/** URL publique, calculée à la lecture : elle suit le domaine si celui-ci change. */
export function publicUrl(base: string | undefined, type: string | null | undefined, slug: string | null | undefined): string | null {
  if (!slug || !type || !base?.startsWith('http') || base.includes('REPLACE')) return null;
  const root = base.replace(/\/+$/, '');
  return type === 'service' ? `${root}/services-techniques#${slug}` : `${root}/biens/${slug}`;
}

/** Change la version du catalogue : le site (lot 3) l'inclut dans sa clé de cache. Un échec ne bloque jamais. */
export function bumpCatalogVersion(c: Ctx) {
  const kv = c.env?.CACHE;
  if (kv) background(c, kv.put('catalog_version', String(Date.now())));
}
