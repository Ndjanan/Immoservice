import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, call, fake, seedTwoBusinesses } from './harness';
import { publicUrl, slugify } from '../immo';

vi.mock('../../../auth/index', async () => (await import('./harness')).authMock);
vi.mock('../adapters', async () => (await import('./harness')).adaptersMock);

let app: Awaited<ReturnType<typeof buildApp>>;
beforeEach(async () => { seedTwoBusinesses(); app = await buildApp(); });

const studio = { name: 'Studio à Logpom', price_xaf: 80000, listing_type: 'location', attributes: { type: 'studio', quartier: 'Logpom', pieces: 1, surface_m2: 35 } };
const post = (body: unknown) => call(app, 'POST', '/catalog', 'tok-a', body);

describe('catalogue immobilier', () => {
  it('crée un bien avec un slug unique et des attributs complétés', async () => {
    const a = await post(studio), b = await post(studio);
    expect(a.status).toBe(201);
    expect(a.json.data.slug).toBe('studio-a-logpom-immoservice');
    expect(b.json.data.slug).toBe('studio-a-logpom-immoservice-2');
    expect(a.json.data.attributes).toMatchObject({ options: [], disponible_le: null });
  });
  it('accepte un prix de vente supérieur à 100 millions', async () => {
    expect((await post({ ...studio, listing_type: 'vente', price_xaf: 250_000_000 })).status).toBe(201);
    expect((await post({ ...studio, price_xaf: 2_000_000_001 })).status).toBe(422);
  });
  it('refuse des attributs invalides ou incohérents', async () => {
    expect((await post({ ...studio, attributes: { ...studio.attributes, quartier: 'Akwa' } })).status).toBe(422);
    expect((await post({ ...studio, listing_type: 'service' })).status).toBe(422);
  });
  it('publie et masque sans toucher au reste', async () => {
    const id = (await post(studio)).json.data.id;
    const r = await call(app, 'PATCH', `/catalog/${id}`, 'tok-a', { is_published: false });
    expect(r.json.data.is_published).toBe(false);
    expect(r.json.data.attributes.quartier).toBe('Logpom');
  });
  it('slug et URL publique', () => {
    expect(slugify('Électricité bâtiment')).toBe('electricite-batiment');
    expect(publicUrl('https://immo.cm/', 'location', 'x')).toBe('https://immo.cm/biens/x');
    expect(publicUrl('https://REPLACE_DOMAIN', 'location', 'x')).toBeNull();
  });
});
