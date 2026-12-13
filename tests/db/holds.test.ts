/** Expiration des demandes Immoservice, sur un vrai PostgreSQL (TEST_DATABASE_URL). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const URL_ = process.env.TEST_DATABASE_URL;
const ROOT = join(import.meta.dirname, '..', '..');
const B = 'b0000000-0000-4000-8000-000000000001';
const AGENT = 'b0000000-0000-4000-8000-0000000000a1';
const ITEM = 'b0000000-0000-4000-8000-0000000000c1';
const CONTACT = 'b0000000-0000-4000-8000-0000000000d1';

let db: pg.Client, admin: pg.Client, name = '';
const one = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];
/** 30 minutes ouvrées à partir d'une heure de Douala ; rend l'heure de Douala. */
const deadline = async (from: string) =>
  (await one(`select to_char(public.add_working_minutes($1, ($2::timestamp at time zone 'Africa/Douala'), 30)
     at time zone 'Africa/Douala', 'YYYY-MM-DD HH24:MI') as d`, [AGENT, from])).d;
const request = () => one(
  `insert into public.appointments (business_id, contact_id, kind, property_id, resource_id, starts_at, ends_at, status)
   values ($1,$2,'visit',$3,$4,'2099-01-05 10:00+01','2099-01-05 10:45+01','requested') returning id, hold_expires_at`,
  [B, CONTACT, ITEM, AGENT]);

describe.skipIf(!URL_)('Demandes de rendez-vous : expiration', () => {
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ }); await admin.connect();
    name = `tpl_hold_${process.pid}_${Date.now()}`;
    await admin.query(`create database ${name}`);
    const u = new URL(URL_!); u.pathname = `/${name}`;
    db = new pg.Client({ connectionString: u.toString() }); await db.connect();
    await db.query(readFileSync(join(ROOT, 'tests/db/supabase_stub.sql'), 'utf8'));
    for (const f of readdirSync(join(ROOT, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort())
      await db.query(readFileSync(join(ROOT, 'supabase/migrations', f), 'utf8'));
    await db.query(`insert into public.businesses (id, business_name) values ($1, 'Immo')`, [B]);
    await db.query(`insert into public.catalog_items (id, business_id, kind, name, listing_type, price_xaf) values ($1,$2,'product','Studio','location',80000)`, [ITEM, B]);
    await db.query(`insert into public.contacts (id, business_id, whatsapp_id) values ($1,$2,'+237600000000')`, [CONTACT, B]);
    // Lundi à vendredi, 8h-12h et 13h-17h
    const day = [['08:00', '12:00'], ['13:00', '17:00']];
    await db.query(`insert into public.resources (id, business_id, full_name, role, weekly_hours) values ($1,$2,'Agent','agent',$3)`,
      [AGENT, B, JSON.stringify({ 1: day, 2: day, 3: day, 4: day, 5: day })]);
  });
  afterAll(async () => { await db?.end(); await admin?.query(`drop database if exists ${name} with (force)`); await admin?.end(); });

  it('en journée : 30 minutes plus tard', async () => { expect(await deadline('2027-01-04 09:00')).toBe('2027-01-04 09:30'); });
  it('à 23 h : le délai court à partir de l’ouverture', async () => { expect(await deadline('2027-01-04 23:00')).toBe('2027-01-05 08:30'); });
  it('la pause de midi ne compte pas', async () => { expect(await deadline('2027-01-04 11:45')).toBe('2027-01-04 13:15'); });
  it('le week-end ne compte pas', async () => { expect(await deadline('2027-01-08 16:50')).toBe('2027-01-11 08:20'); });
  it('une absence ne compte pas', async () => {
    await db.query(`insert into public.resource_absences (business_id, resource_id, starts_at, ends_at) values ($1,$2,'2027-02-01 00:00+01','2027-02-02 00:00+01')`, [B, AGENT]);
    expect(await deadline('2027-02-01 09:00')).toBe('2027-02-02 08:30');
  });
  it('une demande expirée libère le créneau et prévient l’agent', async () => {
    const first = await request();
    expect(first.hold_expires_at).not.toBeNull();
    await expect(request()).rejects.toMatchObject({ code: '23P01' });
    await db.query(`update public.appointments set hold_expires_at = now() - interval '1 minute' where id = $1`, [first.id]);
    const second = await request();
    expect((await one('select status from public.appointments where id = $1', [first.id])).status).toBe('cancelled');
    expect((await one('select count(*)::int as n from public.business_notifications where appointment_id = $1', [first.id])).n).toBe(1);
    await db.query(`update public.appointments set status = 'confirmed' where id = $1`, [second.id]);
    expect((await one('select hold_expires_at from public.appointments where id = $1', [second.id])).hold_expires_at).toBeNull();
    expect((await one('select public.release_expired_holds() as n')).n).toBe(0);
  });
  it('confirmer une demande déjà expirée ne provoque pas d’erreur Postgres', async () => {
    await db.query('delete from public.business_notifications'); await db.query('delete from public.appointments');
    const a = await request();
    await db.query(`update public.appointments set hold_expires_at = now() - interval '1 minute' where id = $1`, [a.id]);
    await expect(db.query(`update public.appointments set status = 'confirmed' where id = $1`, [a.id])).resolves.toBeTruthy();
  });
});
