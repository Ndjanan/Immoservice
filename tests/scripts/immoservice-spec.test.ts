/** Tests obligatoires du cahier des charges qui ne relèvent pas du moteur ni de la base. */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { waLink, visitMessage, serviceMessage } from '../../apps/site/src/lib/utils';
import { extractReference } from '../../apps/api/src/engine/immo/assistant';

const root = join(import.meta.dirname, '..', '..');

describe('cahier des charges', () => {
  it('le clic sur un bien ouvre WhatsApp avec la bonne référence, que l’assistant relit', () => {
    for (const [msg, ref] of [[visitMessage('IMMO-012'), 'IMMO-012'], [serviceMessage('SERV-003'), 'SERV-003']]) {
      const url = new URL(waLink(msg));
      expect(url.hostname).toBe('wa.me');
      expect(extractReference(url.searchParams.get('text')!)).toBe(ref);
    }
  });
  it('le tableau de bord remplit les conditions d’installation', () => {
    const pub = join(root, 'apps/dashboard/public');
    const m = JSON.parse(readFileSync(join(pub, 'manifest.webmanifest'), 'utf8'));
    expect(m.display).toBe('standalone');
    expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    for (const i of m.icons) expect(existsSync(join(pub, i.src))).toBe(true);
    expect(readFileSync(join(pub, 'sw.js'), 'utf8')).toContain('addEventListener("fetch"');
  });
  it('aucune donnée de l’ancienne boutique ne reste', () => {
    const word = ['wo', 'koh'].join('');
    const files = execSync('git ls-files', { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && !f.endsWith('.png') && f !== 'package-lock.json' && existsSync(join(root, f)));
    expect(files.filter((f) => readFileSync(join(root, f), 'utf8').toLowerCase().includes(word))).toEqual([]);
  });
});
