/** Données de démonstration Immoservice, sur un vrai PostgreSQL (TEST_DATABASE_URL). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const URL_ = process.env.TEST_DATABASE_URL;
const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
let db: pg.Client, admin: pg.Client, name = '';
const rows = async (sql: string) => (await db.query(sql)).rows;

describe.skipIf(!URL_)('Démo Immoservice', () => {
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ }); await admin.connect();
    name = `tpl_demo_${process.pid}_${Date.now()}`;
    await admin.query(`create database ${name}`);
    const u = new URL(URL_!); u.pathname = `/${name}`;
    db = new pg.Client({ connectionString: u.toString() }); await db.connect();
    await db.query(read('tests/db/supabase_stub.sql'));
    for (const f of readdirSync(join(ROOT, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort()) await db.query(read(`supabase/migrations/${f}`));
    await db.query(`insert into public.businesses (business_name, slug) values ('Immoservice', 'immoservice')`);
    await db.query(read('clients/immoservice/demo.sql'));
    await db.query(read('clients/immoservice/demo.sql')); // rejouable
  });
  afterAll(async () => { await db?.end(); await admin?.query(`drop database if exists ${name} with (force)`); await admin?.end(); });

  it('3 biens à Logpom, 2 à Logbessou, 3 services, sans doublon', async () => {
    const r = await rows(`select coalesce(attributes->>'quartier', 'service') k, count(*)::int n from public.catalog_items group by 1 order by 1`);
    expect(Object.fromEntries(r.map((x) => [x.k, x.n]))).toEqual({ Logbessou: 2, Logpom: 3, service: 3 });
    expect((await rows('select count(*)::int n from public.services'))[0].n).toBe(3);
  });
  it('références automatiques et immuables', async () => {
    const r = await rows('select reference from public.catalog_items order by reference');
    expect(r.map((x) => x.reference)).toEqual(['IMMO-001', 'IMMO-002', 'IMMO-003', 'IMMO-004', 'IMMO-005', 'SERV-001', 'SERV-002', 'SERV-003']);
    await db.query(`update public.catalog_items set reference = 'X' where reference = 'IMMO-001'`);
    expect((await rows(`select count(*)::int n from public.catalog_items where reference = 'IMMO-001'`))[0].n).toBe(1);
  });
  it('l’image principale suit la première photo', async () => {
    const [i] = await rows(`select id, business_id from public.catalog_items where reference = 'IMMO-001'`);
    const img = (await db.query(`insert into public.catalog_item_images (business_id, item_id, storage_path, position) values ($1,$2,$3,0) returning id`, [i.business_id, i.id, `${i.business_id}/${i.id}/a.webp`])).rows[0];
    expect((await rows(`select main_image_url u from public.catalog_items where reference = 'IMMO-001'`))[0].u).toBe(`/public/images/${img.id}`);
    await db.query('delete from public.catalog_item_images where id = $1', [img.id]);
    expect((await rows(`select main_image_url u from public.catalog_items where reference = 'IMMO-001'`))[0].u).toBeNull();
  });
});
