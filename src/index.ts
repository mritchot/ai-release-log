/** Entry module. Only the default handler is exported: the runtime treats
 *  every named export here as a Worker entrypoint. */
import { collectAll, loadStates } from './collect.ts';
import type { Env } from './env.ts';
import { atom, rss } from './feeds.ts';
import { applyFilters, countOptions, resolve, parseFilters } from './filter.ts';
import { PAGE, renderChangelog, renderFeeds, renderLabs, renderNotFound } from './render.ts';
import type { Entry, EntryType, SourceState, Stage, Weights } from './types.ts';
import { hash } from './util.ts';

const SECURITY: Record<string, string> = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
  'permissions-policy':
    'accelerometer=(), autoplay=(), browsing-topics=(), camera=(), display-capture=(), encrypted-media=(), fullscreen=(), gamepad=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), picture-in-picture=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), web-share=(), xr-spatial-tracking=()',
};

/** Announcements kept in memory and searched. */
const MAX_ROWS = 6000;
/** Rows a single page can show. */
const MAX_SHOW = 600;
const TTL_MS = 60_000;

interface Data {
  entries: Entry[];
  states: Map<string, SourceState>;
  at: number;
}
let cache: Data | null = null;

/** Every announcement, newest first, reread at most once a minute. */
async function load(env: Env): Promise<Data> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  const [rows, states] = await Promise.all([
    env.DB.prepare(
      'SELECT id, lab, source, url, title, summary, published, has_time, type, stage, weights FROM entries ORDER BY published DESC, first_seen DESC, id LIMIT ?1',
    )
      .bind(MAX_ROWS)
      .all<{ id: string; lab: string; source: string; url: string; title: string; summary: string; published: number; has_time: number; type: string; stage: string | null; weights: string | null }>(),
    loadStates(env.DB),
  ]);
  const entries = rows.results.map(
    ({ has_time, type, stage, weights, ...r }): Entry => ({ ...r, hasTime: has_time === 1, type: type as EntryType, stage: stage as Stage | null, weights: weights as Weights | null }),
  );
  cache = { entries: resolve(entries), states, at: Date.now() };
  return cache;
}

/** Answers 304 when the reader already has this body. */
function respond(request: Request, body: string, type: string, maxAge: number, status = 200): Response {
  const etag = `W/"${hash(body)}"`;
  const headers = { ...SECURITY, 'content-type': `${type}; charset=utf-8`, 'cache-control': `public, max-age=${maxAge}`, etag };
  const seen = (request.headers.get('if-none-match') ?? '').split(',').map((s) => s.trim());
  if (status === 200 && seen.includes(etag)) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : body, { status, headers });
}

export default {
  async fetch(request, env): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { ...SECURITY, allow: 'GET, HEAD' } });
    }
    const url = new URL(request.url);
    const origin = env.SITE_URL.replace(/\/$/, '');
    const now = Math.floor(Date.now() / 1000);

    switch (url.pathname) {
      case '/': {
        const { entries, states } = await load(env);
        const filters = parseFilters(url.searchParams);
        const asked = Number(url.searchParams.get('show'));
        const show = Number.isInteger(asked) ? Math.min(Math.max(asked, PAGE), MAX_SHOW) : PAGE;
        const checked = Math.max(0, ...[...states.values()].map((s) => s.checked)) || null;
        const html = renderChangelog({ filters, matches: applyFilters(entries, filters, now), counts: countOptions(entries, filters, now), show, checked });
        return respond(request, html, 'text/html', 60);
      }
      case '/feed.xml':
      case '/atom.xml': {
        const { entries } = await load(env);
        const filters = parseFilters(url.searchParams);
        const matches = applyFilters(entries, filters, now);
        return url.pathname === '/feed.xml'
          ? respond(request, rss(matches, filters, origin), 'application/rss+xml', 300)
          : respond(request, atom(matches, filters, origin), 'application/atom+xml', 300);
      }
      case '/labs/': {
        const { entries, states } = await load(env);
        const counts = new Map<string, number>();
        for (const e of entries) counts.set(e.lab, (counts.get(e.lab) ?? 0) + 1);
        return respond(request, renderLabs(states, counts), 'text/html', 60);
      }
      case '/feeds/':
        return respond(request, renderFeeds(origin), 'text/html', 300);
      case '/labs':
      case '/feeds':
        return Response.redirect(`${url.origin}${url.pathname}/`, 301);
      case '/robots.txt':
        return respond(request, 'User-agent: *\nAllow: /\n', 'text/plain', 3600);
      default:
        return respond(request, renderNotFound(), 'text/html', 60, 404);
    }
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(collectAll(env, Math.floor(Date.now() / 1000)).then(() => { cache = null; }));
  },
} satisfies ExportedHandler<Env>;
