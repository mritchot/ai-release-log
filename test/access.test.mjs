/** The stats page's Access check, with tokens signed by a key made here. */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { database } from './db.mjs';

// the Workers runtime's own modules, as much as the entry module needs under Node
const RUNTIME = {
  'cloudflare:workers': 'export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }',
  'cloudflare:email': 'export class EmailMessage {}',
};
registerHooks({ resolve: (specifier, context, next) => (specifier in RUNTIME ? { url: `data:text/javascript,${encodeURIComponent(RUNTIME[specifier])}`, shortCircuit: true } : next(specifier, context)) });
const { verifyAccess } = await import('../src/access.ts');
const { default: worker } = await import('../src/index.ts');

const TEAM = 'team.cloudflareaccess.com';
const AUD = 'aud-tag';
const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
const b64url = (data) => Buffer.from(data).toString('base64url');
const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const { n, e } = await crypto.subtle.exportKey('jwk', publicKey);
let fetches = 0;
globalThis.fetch = async (url) => {
  fetches += 1;
  assert.equal(url, `https://${TEAM}/cdn-cgi/access/certs`);
  return Response.json({ keys: [{ kid: 'k1', kty: 'RSA', alg: 'RS256', n, e }] });
};

/** A token as Access signs it, with any header field or claim changed. */
async function token(header = {}, claims = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...header }));
  const p = b64url(JSON.stringify({ aud: [AUD], iss: `https://${TEAM}`, iat: now, exp: now + 600, ...claims }));
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(new Uint8Array(signature))}`;
}

const check = async (jwt) => verifyAccess(new Request('https://stats.aireleaselog.com/', { headers: { 'cf-access-jwt-assertion': jwt } }), env);

test('a token Access signed passes; a wrong audience, issuer, expiry, algorithm, key or signature fails', async () => {
  assert.equal(await check(await token()), true);
  assert.equal(await verifyAccess(new Request('https://stats.aireleaselog.com/', { headers: { cookie: `CF_Authorization=${await token()}` } }), env), true);
  assert.equal(await check(await token({}, { aud: ['another-app'] })), false);
  assert.equal(await check(await token({}, { iss: 'https://other.cloudflareaccess.com' })), false);
  assert.equal(await check(await token({}, { exp: Math.floor(Date.now() / 1000) - 60 })), false);
  assert.equal(await check(await token({ alg: 'HS256' })), false);
  assert.equal(await check(await token({ alg: 'none' })), false);
  assert.equal(await check(await token({ kid: 'k2' })), false);
  const [h, , s] = (await token()).split('.');
  assert.equal(await check(`${h}.${b64url(JSON.stringify({ aud: [AUD], iss: `https://${TEAM}`, exp: 4102444800 }))}.${s}`), false);
  assert.equal(fetches, 1, 'an unknown key does not fetch the keys again within the minute');
});

test('the stats host answers 404 without a token, and the page with one', async () => {
  const site = { ...env, DB: database().DB, SITE_URL: 'https://aireleaselog.com' };
  const ctx = { waitUntil: () => {}, exports: {} };
  const closed = await worker.fetch(new Request('https://stats.aireleaselog.com/'), site, ctx);
  assert.equal(closed.status, 404);
  assert.equal(closed.headers.get('cache-control'), 'private, no-store');
  const open = await worker.fetch(new Request('https://stats.aireleaselog.com/', { headers: { 'cf-access-jwt-assertion': await token() } }), site, ctx);
  assert.equal(open.status, 200);
});
