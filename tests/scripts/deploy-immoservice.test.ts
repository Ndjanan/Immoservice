import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error module .mjs sans types
import { immoPlan } from '../../scripts/deploy-immoservice.mjs';

const filled = readFileSync(new URL('../../clients/immoservice/wrangler.toml', import.meta.url), 'utf8').replace(/REPLACE_\w+/g, 'valeur');

describe('deploy:immoservice', () => {
  it('construit, déploie un seul Worker puis invalide le cache', () => {
    const cmds = immoPlan(filled, '42').map((s: { cmd: string[] }) => s.cmd.join(' '));
    expect(cmds).toHaveLength(3);
    expect(cmds[0]).toContain('build-all');
    expect(cmds[1]).toContain('wrangler deploy -c clients/immoservice/wrangler.toml');
    expect(cmds[2]).toContain('kv key put catalog_version 42');
  });
  it('refuse une configuration non remplie', () => {
    expect(() => immoPlan(readFileSync(new URL('../../clients/immoservice/wrangler.toml', import.meta.url), 'utf8'))).toThrow();
  });
});
