import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error module .mjs sans types
import { deployPlan } from '../../scripts/deploy-immoservice.mjs';

const raw = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8');

describe('deploy:immoservice', () => {
  it('construit, déploie un seul Worker puis invalide le cache', () => {
    const cmds = deployPlan(raw.replace(/REPLACE_\w+/g, 'valeur'), '42').map((s: { cmd: string[] }) => s.cmd.join(' '));
    expect(cmds).toEqual(['node scripts/build.mjs', 'npx wrangler deploy', 'npx wrangler kv key put catalog_version 42 --binding=CACHE --remote']);
  });
  it('refuse une configuration non remplie', () => { expect(() => deployPlan(raw)).toThrow(/à renseigner/); });
});
