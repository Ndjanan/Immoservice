/** Routes du tableau de bord : accès, isolation entre entreprises, réglages, conversations, photos, données personnelles. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adaptersMock, buildApp, call, fake, M_A, M_B, seedTwoBusinesses } from './harness';

vi.mock('../../../auth/index', async () => (await import('./harness')).authMock);
vi.mock('../adapters', async () => (await import('./harness')).adaptersMock);

let app: Awaited<ReturnType<typeof buildApp>>;
beforeEach(async () => { seedTwoBusinesses(); app = await buildApp(); });

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const seedItem = (business_id: string) => {
  fake.seed('catalog_items', [{ business_id, name: 'Studio', price_xaf: 80000, listing_type: 'location', attributes: {}, deleted_at: null }]);
  return fake.rows('catalog_items').at(-1)!;
};

describe('accès', () => {
  it.each(['/me', '/summary', '/catalog', '/faqs', '/conversations', '/notifications', '/leads', '/resources'])('GET %s sans jeton → 401', async (p) => {
    expect((await call(app, 'GET', p)).status).toBe(401);
  });
  it('compte non membre : /me répond sans entreprise, le reste est refusé', async () => {
    const me = await call(app, 'GET', '/me', 'tok-new');
    expect(me.json.data.business).toBeNull();
    expect((await call(app, 'GET', '/catalog', 'tok-new')).status).toBe(403);
  });
});

describe('réglages et assistant', () => {
  it('modifie l’agence et le message d’accueil ; refuse les champs inconnus', async () => {
    const r = await call(app, 'PATCH', '/settings', 'tok-a', { business: { business_name: 'Immoservice', phone: '677000000' }, bot: { welcome_message: 'Bienvenue' } });
    expect(r.json.data.business).toMatchObject({ business_name: 'Immoservice', phone: '+237677000000' });
    expect(fake.rows('businesses')[1].business_name).toBe('Agence B');
    expect((await call(app, 'PATCH', '/settings', 'tok-a', { business: { owner_user_id: 'x' } })).status).toBe(422);
  });
  it('active l’assistant seulement si WhatsApp est connecté', async () => {
    expect((await call(app, 'PATCH', '/bot/enabled', 'tok-b', { enabled: true })).status).toBe(409);
    expect((await call(app, 'PATCH', '/bot/enabled', 'tok-a', { enabled: true })).json.data.is_enabled).toBe(true);
  });
  it('FAQ isolée par entreprise', async () => {
    await call(app, 'POST', '/faqs', 'tok-a', { question: 'Caution ?', answer: 'Deux mois.' });
    expect((await call(app, 'GET', '/faqs', 'tok-a')).json.data).toHaveLength(1);
    expect((await call(app, 'GET', '/faqs', 'tok-b')).json.data).toHaveLength(0);
  });
  it('pastilles : conversations en attente de l’entreprise seulement', async () => {
    fake.seed('conversations', [{ business_id: M_A, status: 'human_handover' }, { business_id: M_B, status: 'human_handover' }]);
    expect((await call(app, 'GET', '/summary', 'tok-a')).json.data.handover_waiting).toBe(1);
  });
});

describe("suppression des données d'un client", () => {
  it('efface messages, rendez-vous et prospect — jamais chez un autre', async () => {
    fake.seed('contacts', [{ business_id: M_A, whatsapp_id: '+237677111111', display_name: 'Awa' }, { business_id: M_B, whatsapp_id: '+237699222222', display_name: 'B' }]);
    const [a, b] = fake.rows('contacts');
    fake.seed('appointments', [{ business_id: M_A, contact_id: a.id, address: 'Logpom', notes: 'x', details: { nom: 'Awa' } }]);
    fake.seed('leads', [{ business_id: M_A, contact_id: a.id, phone: '+237677111111' }]);
    expect((await call(app, 'POST', `/contacts/${b.id}/erase`, 'tok-a', { confirm: true })).status).toBe(404);
    expect((await call(app, 'POST', `/contacts/${a.id}/erase`, 'tok-a', {})).status).toBe(422);
    expect((await call(app, 'POST', `/contacts/${a.id}/erase`, 'tok-a', { confirm: true })).status).toBe(200);
    expect(fake.rows('contacts')[0].display_name).toBeNull();
    expect(fake.rows('appointments')[0]).toMatchObject({ address: null, notes: null, details: {} });
    expect(fake.rows('leads')).toHaveLength(0);
  });
});

describe('Conversations', () => {
  function seedChats() {
    fake.seed('contacts', [{ business_id: M_A, whatsapp_id: '+237677111111', display_name: 'Awa' }, { business_id: M_B, whatsapp_id: '+237699222222', display_name: 'Client B' }]);
    const [cA, cB] = fake.rows('contacts');
    fake.seed('conversations', [
      { business_id: M_A, bot_id: 'bot-a', contact_id: cA.id, status: 'human_handover', last_message_at: inHours(-1), last_inbound_at: inHours(-1), state: { step: 'x' } },
      { business_id: M_B, bot_id: 'bot-b', contact_id: cB.id, status: 'open', last_message_at: inHours(-1), last_inbound_at: inHours(-1) }
    ]);
    const [vA, vB] = fake.rows('conversations');
    fake.seed('messages', [
      { business_id: M_A, conversation_id: vA.id, direction: 'inbound', sender: 'customer', content_type: 'text', body: 'Bonjour, vous avez du 42 ?', created_at: inHours(-2) },
      { business_id: M_A, conversation_id: vA.id, direction: 'inbound', sender: 'customer', content_type: 'audio', body: null, transcription: 'Je voudrais parler à quelqu’un', created_at: inHours(-1) },
      { business_id: M_B, conversation_id: vB.id, direction: 'inbound', sender: 'customer', content_type: 'text', body: 'Secret de B', created_at: inHours(-1) }
    ]);
    return { cA, cB, vA, vB };
  }

  it('liste uniquement les conversations de l’agence, avec aperçu et alerte « humain attendu »', async () => {
    seedChats();
    const r = await call(app, 'GET', '/conversations', 'tok-a');
    expect(r.json.data).toHaveLength(1);
    expect(r.json.data[0]).toMatchObject({ needs_human: true, contact: { display_name: 'Awa' }, preview: expect.stringContaining('quelqu’un') });
    expect(JSON.stringify(r.json)).not.toMatch(/Secret de B|Client B/);
    expect((await call(app, 'GET', '/conversations?status=open', 'tok-a')).json.data).toHaveLength(0);
  });

  it("messages : lecture de la sienne ; 404 pour celle d'un autre", async () => {
    const { vA, vB } = seedChats();
    const r = await call(app, 'GET', `/conversations/${vA.id}/messages`, 'tok-a');
    expect(r.json.data).toHaveLength(2);
    expect(r.json.data[0].created_at > r.json.data[1].created_at).toBe(true); // plus récent d'abord
    expect((await call(app, 'GET', `/conversations/${vB.id}/messages`, 'tok-a')).status).toBe(404);
    expect((await call(app, 'GET', `/conversations/${vB.id}`, 'tok-a')).status).toBe(404);
  });

  it('indique si la fenêtre WhatsApp de 24 h est ouverte', async () => {
    const { vA } = seedChats();
    expect((await call(app, 'GET', `/conversations/${vA.id}`, 'tok-a')).json.data.window_open).toBe(true);
    vA.last_inbound_at = inHours(-30);
    expect((await call(app, 'GET', `/conversations/${vA.id}`, 'tok-a')).json.data.window_open).toBe(false);
  });

  it('reprendre la main : envoie via IA-2 avec le business_id du JWT ; 404/422/502 gérés', async () => {
    const { vA, vB } = seedChats();
    expect((await call(app, 'POST', `/conversations/${vA.id}/reply`, 'tok-a', { text: 'Bonjour, oui nous avons du 42 !' })).json.data.sent).toBe(true);
    expect(adaptersMock.businessReply).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId: M_A, conversationId: vA.id, text: 'Bonjour, oui nous avons du 42 !' }));
    adaptersMock.businessReply.mockClear();
    expect((await call(app, 'POST', `/conversations/${vB.id}/reply`, 'tok-a', { text: 'Intrusion' })).status).toBe(404);
    expect(adaptersMock.businessReply).not.toHaveBeenCalled();
    expect((await call(app, 'POST', `/conversations/${vA.id}/reply`, 'tok-a', { text: '   ' })).status).toBe(422);
    adaptersMock.businessReply.mockRejectedValueOnce(new Error('fenêtre 24h fermée'));
    const fail = await call(app, 'POST', `/conversations/${vA.id}/reply`, 'tok-a', { text: 'Bonjour' });
    expect(fail.status).toBe(502);
    expect(fail.json.error.message).toMatch(/24 h/);
  });

  it('rendre la main au bot : sien seulement', async () => {
    const { vA, vB } = seedChats();
    expect((await call(app, 'POST', `/conversations/${vA.id}/resume-bot`, 'tok-a')).status).toBe(200);
    expect(adaptersMock.resumeBotFor).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ businessId: M_A, conversationId: vA.id }));
    expect((await call(app, 'POST', `/conversations/${vB.id}/resume-bot`, 'tok-a')).status).toBe(404);
    expect(adaptersMock.resumeBotFor).toHaveBeenCalledTimes(1);
  });
});

describe('catalogue — photos', () => {
  it("le chemin d'envoi est rangé sous <commerçant>/<article>/", async () => {
    const item = seedItem(M_A);
    const r = await call(app, 'POST', `/catalog/${item.id}/images/upload-url`, 'tok-a', { content_type: 'image/jpeg' });
    expect(r.status).toBe(200);
    expect(r.json.data.path.startsWith(`${M_A}/${item.id}/`)).toBe(true);
    expect(r.json.data.token).toBe('tok');
    expect((await call(app, 'POST', `/catalog/${item.id}/images/upload-url`, 'tok-a', { content_type: 'application/pdf' })).status).toBe(422);
  });

  it("enregistre une photo réellement envoyée, refuse celle d'un autre commerçant ou absente", async () => {
    const item = seedItem(M_A);
    const own = `${M_A}/${item.id}/abc.jpg`;
    fake.storage.put('catalog-images', own);
    expect((await call(app, 'POST', `/catalog/${item.id}/images`, 'tok-a', { storage_path: own })).status).toBe(201);
    expect(fake.rows('catalog_item_images')[0]).toMatchObject({ business_id: M_A, item_id: item.id, position: 0 });
    const foreign = `${M_B}/${item.id}/evil.jpg`;
    fake.storage.put('catalog-images', foreign);
    expect((await call(app, 'POST', `/catalog/${item.id}/images`, 'tok-a', { storage_path: foreign })).status).toBe(422);
    expect((await call(app, 'POST', `/catalog/${item.id}/images`, 'tok-a', { storage_path: `${M_A}/${item.id}/../x.jpg` })).status).toBe(422);
    expect((await call(app, 'POST', `/catalog/${item.id}/images`, 'tok-a', { storage_path: `${M_A}/${item.id}/jamais-envoyee.jpg` })).status).toBe(422);
  });

  it('limite à 8 photos par article', async () => {
    const item = seedItem(M_A);
    for (let i = 0; i < 8; i++) fake.seed('catalog_item_images', [{ business_id: M_A, item_id: item.id, storage_path: `${M_A}/${item.id}/${i}.jpg`, position: i }]);
    const r = await call(app, 'POST', `/catalog/${item.id}/images/upload-url`, 'tok-a', { content_type: 'image/png' });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('trop_de_photos');
  });

  it("supprime une photo ; celle d'un autre commerçant reste inaccessible", async () => {
    const a = seedItem(M_A); const b = seedItem(M_B);
    fake.seed('catalog_item_images', [
      { business_id: M_A, item_id: a.id, storage_path: `${M_A}/${a.id}/1.jpg`, position: 0 },
      { business_id: M_B, item_id: b.id, storage_path: `${M_B}/${b.id}/1.jpg`, position: 0 }
    ]);
    const [imgA, imgB] = fake.rows('catalog_item_images');
    expect((await call(app, 'DELETE', `/catalog/${b.id}/images/${imgB.id}`, 'tok-a')).status).toBe(404);
    expect((await call(app, 'DELETE', `/catalog/${a.id}/images/${imgB.id}`, 'tok-a')).status).toBe(404); // bon article, mauvaise photo
    expect((await call(app, 'DELETE', `/catalog/${a.id}/images/${imgA.id}`, 'tok-a')).status).toBe(200);
    expect(fake.rows('catalog_item_images')).toHaveLength(1);
  });
});
