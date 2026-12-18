/** Verifies the Cloudflare Access JWT on every request for the stats page.
 *  Access gates the path at the edge; this is the second layer, so a
 *  misconfigured application or a stray route never serves the numbers.
 *  Mirrors access.ts in the ritchot.me stats Worker (`stats/` in the
 *  ritchot-website repo). */
import type { Env } from './env.ts';

interface Jwk {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
}

/** Access signing keys by kid, imported once per fetch. Cloudflare rotates
 *  the keys, so an unknown kid refetches the set; the refetch is rate-limited
 *  so tokens carrying made-up kids cannot turn every request into a fetch. */
let cached: { keys: Map<string, CryptoKey>; at: number } | null = null;
const CACHE_MS = 3600_000;
const REFETCH_MIN_MS = 60_000;

const b64url = (s: string): Uint8Array => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};

const json = (s: string): unknown => JSON.parse(new TextDecoder().decode(b64url(s)));

async function fetchKeys(team: string): Promise<Map<string, CryptoKey>> {
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`certs ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const { kid, kty, n, e } of body.keys ?? []) {
    if (typeof kid !== 'string' || kty !== 'RSA' || !n || !e) continue;
    try {
      keys.set(
        kid,
        await crypto.subtle.importKey('jwk', { kty, n, e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, [
          'verify',
        ]),
      );
    } catch {
      // A malformed entry must not take the usable keys down with it.
    }
  }
  // An empty set is never cached: the next request tries again.
  if (!keys.size) throw new Error('certs: no usable keys');
  return keys;
}

async function keyFor(team: string, kid: string): Promise<CryptoKey | undefined> {
  const now = Date.now();
  if (!cached || now - cached.at >= CACHE_MS || (!cached.keys.has(kid) && now - cached.at >= REFETCH_MIN_MS)) {
    cached = { keys: await fetchKeys(team), at: now };
  }
  return cached.keys.get(kid);
}

function cookie(request: Request, name: string): string | null {
  const raw = request.headers.get('cookie') ?? '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

export async function verifyAccess(request: Request, env: Env): Promise<boolean> {
  if (env.DEV === '1') return true;
  const team = env.ACCESS_TEAM_DOMAIN;
  const aud = env.ACCESS_AUD;
  if (!team || !aud || team.startsWith('REPLACE') || aud.startsWith('REPLACE')) return false;
  const token = request.headers.get('cf-access-jwt-assertion') ?? cookie(request, 'CF_Authorization');
  if (!token) return false;
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return false;
  try {
    const header = json(h) as { alg?: string; kid?: string };
    const payload = json(p) as { exp?: number; iss?: string; aud?: string | string[] };
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return false;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return false;
    if (payload.iss !== `https://${team}`) return false;
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!auds.includes(aud)) return false;
    const key = await keyFor(team, header.kid);
    if (!key) return false;
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return false;
  }
}
