import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto';
// @ts-expect-error module sans types : implémentation de référence de la RFC 8188
import ece from 'http_ece';
import { describe, expect, it, vi } from 'vitest';
import { dispatchPush } from '../push/dispatch';
import { b64u, encryptPayload, isPushEndpoint, vapidHeader } from '../push/webpush';

const device = () => { const e = createECDH('prime256v1'); e.generateKeys(); return { e, p256dh: e.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') }; };
const server = () => { const e = createECDH('prime256v1'); e.generateKeys(); return { publicKey: e.getPublicKey().toString('base64url'), privateKey: e.getPrivateKey().toString('base64url'), subject: 'mailto:a@b.cm' }; };

describe('Web Push', () => {
  it('le navigateur peut déchiffrer la charge (RFC 8291)', async () => {
    const d = device();
    const body = await encryptPayload('Nouvelle demande é', d.p256dh, d.auth);
    const clear = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: d.e, authSecret: d.auth });
    expect(clear.toString('utf8')).toBe('Nouvelle demande é');
  });
  it('signature VAPID valide et audience correcte', async () => {
    const v = server();
    const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', v);
    const [, head, claims, sig] = /t=([^.]+)\.([^.]+)\.([^,]+),/.exec(h)!;
    const pub = Buffer.from(v.publicKey, 'base64url');
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) } });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString()).aud).toBe('https://fcm.googleapis.com');
  });
  it('refuse toute adresse hors des services de push', () => {
    expect(isPushEndpoint('https://web.push.apple.com/x')).toBe(true);
    expect(isPushEndpoint('https://exemple.com/x')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com.pirate.net/x')).toBe(false);
  });
  it('envoie aux membres seulement et supprime les abonnements morts', async () => {
    const d = device(), v = server(), removed: string[] = [];
    const sub = (id: string, user: string, path: string) => ({ id, user_id: user, endpoint: `https://fcm.googleapis.com/${path}`, p256dh: d.p256dh, auth: d.auth });
    const tables: Record<string, unknown[]> = { business_notifications: [{ title: 't', body: 'b' }], push_subscriptions: [sub('1', 'u1', 'ok'), sub('2', 'u1', 'mort'), sub('3', 'parti', 'ok2')], business_users: [{ user_id: 'u1' }] };
    const client = { from: (t: string) => { const q: any = { then: (f: any) => f({ data: tables[t] }) }; for (const m of ['update', 'eq', 'is', 'gt', 'select']) q[m] = () => q; q.delete = () => ({ eq: async (_c: string, id: string) => void removed.push(id) }); return q; } } as never;
    const fetcher = vi.fn(async (url: string) => ({ status: url.endsWith('mort') ? 410 : 201 }));
    const env = { BUSINESS_ID: 'b', VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_KEY: v.privateKey } as never;
    expect(await dispatchPush(env, client, fetcher as never)).toBe(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(removed).toEqual(['2']);
  });
});
