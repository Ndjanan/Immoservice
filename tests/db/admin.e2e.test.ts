/** Routes du tableau de bord Immoservice contre un vrai PostgREST (l'authentification seule est simulée). */
import { describe, expect, it, vi } from 'vitest';

const url = process.env.TEST_SUPABASE_URL, key = process.env.TEST_SERVICE_KEY;
const B = '00000000-0000-4000-8000-000000000001';
const who = { role: 'owner' };

vi.mock('../../apps/api/src/auth/index', async (orig) => ({
  ...(await orig<object>()),
  requireAuth: async (_c: unknown, next: () => Promise<void>) => next(),
  requireBusiness: async (c: { set: (k: string, v: unknown) => void }, next: () => Promise<void>) => { c.set('businessId', B); c.set('businessRole', who.role); c.set('userId', B); await next(); }
}));

describe.skipIf(!url || !key)('API tableau de bord sur PostgREST', () => {
  it('agenda, accueil, équipe, prospects, notifications, statistiques', async () => {
    const { businessRoutes } = await import('../../apps/api/src/routes/business');
    const env = { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, SUPABASE_ANON_KEY: 'x' } as never;
    const call = async (method: string, path: string, body?: unknown) => {
      const r = await businessRoutes.request(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }, env);
      return { status: r.status, json: (await r.json()) as any };
    };
    for (const p of ['/immo/home', '/immo/appointments?from=2099-01-01T00:00:00Z&to=2099-01-31T00:00:00Z', '/resources', '/leads', '/leads?status=new', '/notifications', '/immo/stats?days=7']) {
      const r = await call('GET', p);
      expect([p, r.status]).toEqual([p, 200]);
    }
    const person = { full_name: 'Test', role: 'technician', zones: ['Logpom'], skills: ['maintenance'], weekly_hours: { '1': [['08:00', '12:00']] }, is_active: true };
    const created = await call('POST', '/resources', person);
    expect(created.status).toBe(201);
    const id = created.json.data.id;
    expect((await call('PATCH', `/resources/${id}`, { is_active: false })).status).toBe(200);
    expect((await call('PATCH', `/resources/${id}`, { weekly_hours: { '1': [['12:00', '08:00']] } })).status).toBe(422);
    const absence = await call('POST', `/resources/${id}/absences`, { starts_at: '2099-01-01T00:00:00+01:00', ends_at: '2099-01-02T00:00:00+01:00' });
    expect(absence.status).toBe(201);
    expect((await call('DELETE', `/absences/${absence.json.data.id}`)).status).toBe(200);
    expect((await call('POST', '/notifications/read', {})).status).toBe(200);
    expect((await call('GET', '/notifications')).json.meta.unread).toBe(0);
    who.role = 'support';
    expect((await call('POST', '/resources', person)).status).toBe(403);
    expect((await call('POST', '/notifications/read', {})).status).toBe(200);
  });
});
