/** Verrouillage du schéma, sur un vrai PostgreSQL (TEST_DATABASE_URL). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const URL_ = process.env.TEST_DATABASE_URL;
const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
let db: pg.Client, admin: pg.Client, name = '';
const rows = async (sql: string) => (await db.query(sql)).rows;

describe.skipIf(!URL_)('Schéma Immoservice', () => {
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ }); await admin.connect();
    name = `tpl_schema_${process.pid}_${Date.now()}`;
    await admin.query(`create database ${name}`);
    const u = new URL(URL_!); u.pathname = `/${name}`;
    db = new pg.Client({ connectionString: u.toString() }); await db.connect();
    await db.query(read('tests/db/supabase_stub.sql'));
    for (const f of readdirSync(join(ROOT, 'supabase/migrations')).sort()) await db.query(read(`supabase/migrations/${f}`));
    await db.query(read('supabase/setup.sql'));
    await db.query(read('supabase/setup.sql')); // rejouable
  });
  afterAll(async () => { await db?.end(); await admin?.query(`drop database if exists ${name} with (force)`); await admin?.end(); });

  it('une seule agence, avec son assistant', async () => {
    expect((await rows('select (select count(*) from businesses)::int a, (select count(*) from bots)::int b'))[0]).toEqual({ a: 1, b: 1 });
  });
  it('RLS partout, sans policy', async () => {
    expect(await rows("select tablename from pg_tables where schemaname = 'public' and not rowsecurity")).toEqual([]);
    expect(await rows("select policyname from pg_policies where schemaname = 'public'")).toEqual([]);
  });
  it.each(['anon', 'authenticated'])('le rôle %s ne lit rien et n’appelle aucune fonction', async (role) => {
    await db.query(`set role ${role}`);
    try {
      await expect(db.query('select * from public.contacts')).rejects.toThrow(/permission denied/);
      await expect(db.query('select public.purge_old_data()')).rejects.toThrow(/permission denied/);
    } finally { await db.query('reset role'); }
  });
  it('la purge s’exécute', async () => {
    expect((await rows('select public.purge_old_data() r'))[0].r).toMatchObject({ webhook_events: 0, messages: 0 });
  });
});
