#!/usr/bin/env node
/** npm run deploy:immoservice [-- --dry-run] : build, déploiement du Worker, puis invalidation du cache du site. */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig } from './build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function deployPlan(toml, version = String(Date.now())) {
  readConfig(toml);
  return [
    { label: 'Construire le site et le tableau de bord', cmd: ['node', 'scripts/build.mjs'] },
    { label: 'Déployer le Worker', cmd: ['npx', 'wrangler', 'deploy'] },
    { label: 'Invalider le cache du catalogue', cmd: ['npx', 'wrangler', 'kv', 'key', 'put', 'catalog_version', version, '--binding=CACHE', '--remote'] }
  ];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const dry = process.argv.includes('--dry-run');
    for (const s of deployPlan(readFileSync(join(ROOT, 'wrangler.toml'), 'utf8'))) {
      console.log(`\n▶ ${s.label}\n  ${s.cmd.join(' ')}`);
      if (dry) continue;
      const r = spawnSync(s.cmd[0], s.cmd.slice(1), { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
      if (r.status !== 0) throw new Error(`Échec : ${s.cmd.join(' ')}`);
    }
  } catch (e) { console.error(`✘ ${e.message}`); process.exit(1); }
}
