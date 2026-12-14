#!/usr/bin/env node
/**
 * Construit ce que sert le Worker : le site (Astro SSR) et le tableau de bord sous /admin/, dans .build/.
 * Lit uniquement des valeurs publiques dans wrangler.toml. Aucun secret.
 */
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const tomlVar = (toml, k) => (toml.match(new RegExp(`^${k}\\s*=\\s*"([^"]*)"`, 'm')) ?? [])[1];

/** Refuse une configuration non remplie ; renvoie les valeurs utiles au build. */
export function readConfig(toml) {
  if (/REPLACE/.test(toml)) throw new Error(`wrangler.toml : à renseigner : ${[...new Set(toml.match(/REPLACE\w*/g))].join(', ')}.`);
  const siteUrl = (tomlVar(toml, 'PUBLIC_SITE_URL') ?? '').replace(/\/+$/, '');
  const supabaseUrl = tomlVar(toml, 'SUPABASE_URL'), anonKey = tomlVar(toml, 'SUPABASE_ANON_KEY');
  if (!siteUrl || !supabaseUrl || !anonKey) throw new Error('wrangler.toml : PUBLIC_SITE_URL, SUPABASE_URL et SUPABASE_ANON_KEY sont obligatoires.');
  return { siteUrl, supabaseUrl, anonKey };
}

function run(dir, env) {
  const r = spawnSync('npm', ['run', 'build'], { cwd: join(ROOT, dir), env: { ...process.env, ...env }, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Error(`Échec du build : ${dir}`);
}

function main() {
  const cfg = readConfig(readFileSync(join(ROOT, 'wrangler.toml'), 'utf8'));
  const out = join(ROOT, '.build', 'public');
  rmSync(join(ROOT, '.build'), { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  run('apps/site', { SITE_URL: cfg.siteUrl });
  const dist = join(ROOT, 'apps/site/dist');
  cpSync(dist, out, { recursive: true, filter: (p) => !/[\\/](_worker\.js|_routes\.json)$/.test(p) });
  cpSync(join(dist, '_worker.js'), join(ROOT, '.build', 'site'), { recursive: true });

  run('apps/dashboard', { DASHBOARD_BASE: '/admin/', VITE_API_URL: '', VITE_SUPABASE_URL: cfg.supabaseUrl, VITE_SUPABASE_ANON_KEY: cfg.anonKey });
  cpSync(join(ROOT, 'apps/dashboard/dist'), join(out, 'admin'), { recursive: true });
  const headers = join(out, '_headers');
  appendFileSync(headers, `${existsSync(headers) ? '\n' : ''}/admin/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n/admin/sw.js\n  Cache-Control: no-cache\n/admin/*\n  X-Frame-Options: DENY\n`);
  console.log('✔ Prêt dans .build/');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(); } catch (e) { console.error(`✘ ${e.message}`); process.exit(1); }
}
