import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { fake, M_A, M_B } from '../../business/__tests__/harness';

vi.mock('../../../auth/index', async () => {
  const h = await import('../../business/__tests__/harness');
  return { ...h.authMock, getSupabaseAdmin: () => h.fake, rateLimit: () => async (_c: any, next: any) => next(), byIp: () => () => 'ip' };
});

const item = (business_id: string, over: Record<string, any> = {}) => {
  fake.seed('catalog_items', [{ business_id, name: 'Studio', price_xaf: 80000, listing_type: 'location', attributes: {}, slug: 'studio', is_available: true, is_published: true, deleted_at: null, ...over }]);
  return fake.rows('catalog_items').at(-1)!;
};
async function appFor(businessId: string | undefined) {
  const { publicRoutes } = await import('../index');
  const app = new Hono<any>();
  app.route('/public', publicRoutes);
  return (path: string, init?: RequestInit) => app.request(`/public${path}`, init, { BUSINESS_ID: businessId } as any);
}

beforeEach(() => fake.reset());

describe('API publique du site (confinée au BUSINESS_ID du déploiement)', () => {
  it('sans BUSINESS_ID (ou invalide) : 503, aucune donnée servie', async () => {
    item(M_A);
    expect((await (await appFor(undefined))('/catalog')).status).toBe(503);
    expect((await (await appFor('pas-un-uuid'))('/catalog')).status).toBe(503);
  });

  it("ne renvoie QUE les articles publiés de l'entreprise du déploiement", async () => {
    const mine = item(M_A, { name: 'Studio A' });
    item(M_A, { name: 'Brouillon', is_published: false });
    item(M_A, { name: 'Supprimé', deleted_at: new Date().toISOString() });
    item(M_B, { name: 'Studio B' });
    const r = await (await appFor(M_A))('/catalog');
    const j: any = await r.json();
    expect(j.data.map((i: any) => i.name)).toEqual(['Studio A']);
    expect(j.data[0].id).toBe(mine.id);
    expect(JSON.stringify(j)).not.toContain('business_id');
    expect(r.headers.get('cache-control')).toContain('public');
  });

  it("une fiche d'une autre entreprise est introuvable, même avec son adresse", async () => {
    item(M_B, { slug: 'secret-b' });
    expect((await (await appFor(M_A))('/catalog/by-slug/secret-b')).status).toBe(404);
    expect((await (await appFor(M_B))('/catalog/by-slug/secret-b')).status).toBe(200);
  });

  it('recherche et pagination ; limite bornée', async () => {
    item(M_A, { name: 'Studio Logpom' }); item(M_A, { name: 'Studio Logbessou' }); item(M_A, { name: 'Appartement' });
    const get = await appFor(M_A);
    expect(((await (await get('/catalog?q=studio')).json()) as any).data).toHaveLength(2);
    const p: any = await (await get('/catalog?limit=2&page=2')).json();
    expect(p.data).toHaveLength(1);
    expect(p.meta.total).toBe(3);
    expect((await get('/catalog?limit=9999')).status).toBe(400);
  });

  it("images : servies depuis le bucket privé uniquement pour un article publié de l'entreprise", async () => {
    const it1 = item(M_A); const draft = item(M_A, { is_published: false }); const itB = item(M_B);
    const mk = (biz: string, item_id: string, name: string) => {
      fake.seed('catalog_item_images', [{ business_id: biz, item_id, storage_path: `${biz}/${name}`, position: 0 }]);
      fake.storage.put('catalog-images', `${biz}/${name}`);
      return fake.rows('catalog_item_images').at(-1)!.id as string;
    };
    const ok = mk(M_A, it1.id, 'a.jpg'); const hidden = mk(M_A, draft.id, 'd.jpg'); const foreign = mk(M_B, itB.id, 'b.jpg');
    const get = await appFor(M_A);
    expect((await get(`/images/${ok}`)).status).toBe(200);
    expect((await get(`/images/${hidden}`)).status).toBe(404);
    expect((await get(`/images/${foreign}`)).status).toBe(404);
    const j: any = await (await get('/catalog')).json();
    expect(j.data[0].images).toEqual([`/public/images/${ok}`]);
  });
});
