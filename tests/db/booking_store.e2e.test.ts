/** Le stockage des rendez-vous contre un vrai PostgREST. Lancé si TEST_SUPABASE_URL et TEST_SERVICE_KEY sont définis. */
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createSupabaseBookingStore } from '../../apps/api/src/engine/immo/store.supabase';
import { createSupabaseEngineStore } from '../../apps/api/src/engine/store.supabase';

const url = process.env.TEST_SUPABASE_URL, key = process.env.TEST_SERVICE_KEY;
const B = '00000000-0000-4000-8000-000000000001';

describe.skipIf(!url || !key)('BookingStore sur PostgREST', () => {
  it('réserve, refuse le chevauchement, déplace, annule, liste et prévient', async () => {
    const db = createClient(url!, key!, { auth: { persistSession: false } });
    const s = createSupabaseBookingStore(db);
    const contact = (await db.from('contacts').insert({ business_id: B, whatsapp_id: '+237677000000' }).select('id').single()).data!.id;
    const item = (await db.from('catalog_items').select('id').eq('reference', 'IMMO-001').single()).data!.id;
    const agent = (await s.listResources(B)).find((r) => r.role === 'agent')!;
    const now = new Date().toISOString();
    expect(Date.parse(await s.holdDeadline(agent.id, now))).toBeGreaterThan(Date.parse(now));
    const base = { businessId: B, contactId: contact, kind: 'visit' as const, status: 'requested' as const, resourceId: agent.id, propertyId: item, serviceId: null,
      startsAt: '2099-01-05T09:00:00Z', endsAt: '2099-01-05T09:45:00Z', details: {}, bufferMinutes: 15 };
    const a = await s.create(base);
    await expect(s.create(base)).rejects.toThrow('slot_taken');
    expect(await s.listBusy(B, now)).toHaveLength(1);
    await s.update(a.id, { status: 'confirmed', confirmedAt: now });
    await s.update(a.id, { status: 'rescheduled', startsAt: '2099-01-06T09:00:00Z', endsAt: '2099-01-06T09:45:00Z' });
    expect(await s.listUpcoming(contact, now)).toHaveLength(1);
    expect(await s.listDue('24h', '2099-01-06T00:00:00Z', '2099-01-07T00:00:00Z')).toHaveLength(1);
    await s.update(a.id, { sent: '24h' });
    expect(await s.listDue('24h', '2099-01-06T00:00:00Z', '2099-01-07T00:00:00Z')).toHaveLength(0);
    await s.releaseExpired();
    expect(await s.listExpiring(now)).toHaveLength(0);
    await s.notify({ businessId: B, kind: 'appointment_requested', title: 't', body: 'b', resourceId: agent.id, appointmentId: a.id });
    await s.upsertLead({ businessId: B, contactId: contact, phone: '+237677000000', name: 'J', need: 'Visite', itemId: item });
    await s.upsertLead({ businessId: B, contactId: contact, phone: '+237677000000', need: 'Visite 2' });
    await s.update(a.id, { status: 'cancelled' });
    expect(await s.listBusy(B, now)).toHaveLength(0);
  });
  it('l’assistant ne voit jamais un bien masqué', async () => {
    const db = createClient(url!, key!, { auth: { persistSession: false } });
    const engine = createSupabaseEngineStore(db, { immo: true });
    const before = await engine.listCatalog(B);
    const target = before.find((i) => i.reference === 'IMMO-002')!;
    await db.from('catalog_items').update({ is_published: false }).eq('id', target.id);
    expect((await engine.listCatalog(B)).map((i) => i.reference)).not.toContain('IMMO-002');
    expect(await engine.getCatalogItems([target.id])).toHaveLength(0);
    await db.from('catalog_items').update({ is_published: true }).eq('id', target.id);
  });
});
