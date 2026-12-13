#!/usr/bin/env node
/**
 * npm run deploy:immoservice [-- --dry-run]
 * Construit le site et le tableau de bord, déploie LE Worker unique, puis change la version du catalogue dans KV.
 * Aucun secret n'est lu ni écrit ici.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plan } from './deploy-client.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SLUG = 'immoservice';
const CONFIG = `clients/${SLUG}/wrangler.toml`;

export function immoPlan(toml, version = String(Date.now())) {
  return [
    ...plan(SLUG, toml).steps,
    { label: 'Invalider le cache du catalogue', env: {}, cmd: ['npx', 'wrangler', 'kv', 'key', 'put', 'catalog_version', version, '--binding=CACHE', '--remote', '-c', CONFIG] }
  ];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const dry = process.argv.includes('--dry-run');
    for (const s of immoPlan(readFileSync(join(ROOT, CONFIG), 'utf8'))) {
      console.log(`\n▶ ${s.label}\n  ${s.cmd.join(' ')}`);
      if (dry) continue;
      const r = spawnSync(s.cmd[0], s.cmd.slice(1), { cwd: ROOT, env: { ...process.env, ...s.env }, stdio: 'inherit', shell: process.platform === 'win32' });
      if (r.status !== 0) throw new Error(`Échec : ${s.cmd.join(' ')}`);
    }
  } catch (e) { console.error(`✘ ${e.message}`); process.exit(1); }
}
