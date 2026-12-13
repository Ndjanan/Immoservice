// npm run vapid — génère une paire de clés VAPID. La clé privée ne va QUE dans `wrangler secret put VAPID_PRIVATE_KEY`.
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const pub = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
console.log(`VAPID_PUBLIC_KEY  (wrangler.toml) : ${pub}\nVAPID_PRIVATE_KEY (secret)        : ${d}`);
