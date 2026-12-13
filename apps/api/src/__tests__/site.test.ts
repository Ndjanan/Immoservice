// Site SSR dans le Worker unique : routage et cache versionné.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorker } from '../index';

const BUSINESS = '00000000-0000-4000-8000-000000000001';
const ctx = { waitUntil: (p: Promise<unknown>) => void p, passThroughOnException() {} } as never;

function setup(status = 200) {
  let version = '1', renders = 0;
  const saved = new Map<string, Response>();
  vi.stubGlobal('caches', { default: { match: async (r: Request) => saved.get(r.url)?.clone(), put: async (r: Request, res: Response) => void saved.set(r.url, res) } });
  const worker = createWorker({ fetch: (req) => new Response(`site:${new URL(req.url).pathname}:${++renders}`, { status }) });
  const env = { BUSINESS_ID: BUSINESS, SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 'k', ZERNIO_WEBHOOK_SECRET: 's',
    CACHE: { get: async () => version }, ASSETS: { fetch: async (u: URL) => new Response(`asset:${new URL(u).pathname}`) } } as never;
  const get = async (p: string) => (await worker.fetch(new Request(`https://immo.test${p}`), env, ctx)).text();
  return { get, bump: () => { version = '2'; } };
}
afterEach(() => vi.unstubAllGlobals());

describe('site SSR', () => {
  it('répond sur /, /biens/:slug et /services-techniques', async () => {
    const { get } = setup();
    for (const p of ['/', '/biens/studio-logpom-immoservice', '/services-techniques']) expect(await get(p)).toContain(`site:${p}`);
  });
  it('n’intercepte ni l’API, ni /admin, ni les webhooks', async () => {
    const { get } = setup();
    for (const p of ['/api', '/api/business/me', '/public/inconnu', '/webhooks', '/admin', '/admin/x']) expect(await get(p)).not.toContain('site:');
  });
  it('met en cache, ignore les paramètres inutiles, puis invalide quand le catalogue change', async () => {
    const { get, bump } = setup();
    const first = await get('/biens?quartier=Logpom');
    expect(await get('/biens?quartier=Logpom&utm_source=x')).toBe(first);
    expect(await get('/biens?quartier=Logbessou')).not.toBe(first);
    bump();
    expect(await get('/biens?quartier=Logpom')).not.toBe(first);
  });
  it('ne met jamais une erreur en cache', async () => {
    const { get } = setup(503);
    expect(await get('/biens')).not.toBe(await get('/biens'));
  });
});
