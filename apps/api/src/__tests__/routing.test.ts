// Un seul Worker : aucune route API ne doit tomber sur les fichiers statiques, et inversement.
import { describe, expect, it, vi } from 'vitest';
import worker from '../index';

const assets = { fetch: vi.fn(async (u: URL) => new Response(`asset:${new URL(u).pathname}`)) };
const env = { ASSETS: assets, SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'a', ZERNIO_WEBHOOK_SECRET: 's', SUPABASE_SERVICE_ROLE_KEY: 'k', BUSINESS_ID: '00000000-0000-4000-8000-000000000001', COMMERCE_ENABLED: 'false' } as never;
const get = (p: string, init?: RequestInit) => worker.fetch(new Request(`https://immo.test${p}`, init), env, {} as never);

describe('routage du Worker unique', () => {
  it('/admin et ses sous-routes renvoient le tableau de bord', async () => {
    for (const p of ['/admin', '/admin/rendez-vous']) expect(await (await get(p)).text()).toBe('asset:/admin/');
  });
  it('/api/business/* répond par l’API (401 sans jeton)', async () => {
    expect((await get('/api/business/me')).status).toBe(401);
  });
  it('/webhooks/zernio est traité par le webhook (requête non signée refusée)', async () => {
    const r = await get('/webhooks/zernio', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
    expect([400, 401, 403]).toContain(r.status);
  });
  it('une route API inconnue reste en JSON 404', async () => {
    for (const p of ['/api/inconnu', '/public/inconnu', '/webhooks/inconnu']) {
      const r = await get(p);
      expect(r.status).toBe(404);
      expect(r.headers.get('content-type')).toContain('json');
    }
  });
});
