/**
 * Passage du Worker unique au site Astro (SSR), avec cache de 10 minutes.
 * La clé de cache contient la version du catalogue (KV) : toute modification l'invalide partout,
 * avec au plus ~1 minute de propagation. L'API Cache n'agit que sur un domaine personnalisé.
 */
import { publicRoutes } from './routes/public';
import type { Bindings } from './env';

export interface SiteHandler { fetch(req: Request, env: unknown, ctx: ExecutionContext): Response | Promise<Response> }
export const SITE_CACHE_SECONDS = 600;
const CACHED_PATHS = /^\/($|biens($|\/)|services-techniques$|contact$|confidentialite$|sitemap\.xml$)/;

export async function serveSite(site: SiteHandler, req: Request, env: Bindings, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const render = () => site.fetch(req, { ...env, PUBLIC_API: { get: async (path: string) => publicRoutes.request(path, {}, env, ctx) } }, ctx);
  const store = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (req.method !== 'GET' || !store || !CACHED_PATHS.test(url.pathname)) return render();

  const version = (await env.CACHE?.get('catalog_version')) ?? env.CACHE_VERSION ?? '1';
  // Seuls les paramètres utiles entrent dans la clé (sinon ?utm=… contournerait le cache).
  const key = new URL(url.origin + url.pathname);
  for (const p of ['quartier', 'type', 'budget', 'page']) { const v = url.searchParams.get(p); if (v) key.searchParams.set(p, v); }
  key.searchParams.set('__v', `${env.CACHE_VERSION ?? '1'}.${version}`);
  const cacheKey = new Request(key.toString());
  const hit = await store.match(cacheKey);
  if (hit) return hit;

  const res = await render();
  if (res.status !== 200) return res;
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', `public, max-age=0, s-maxage=${SITE_CACHE_SECONDS}`);
  const out = new Response(res.body, { status: 200, headers });
  ctx.waitUntil(store.put(cacheKey, out.clone()));
  return out;
}
