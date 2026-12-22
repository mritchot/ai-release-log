/** Entry module. The runtime treats every named export here as a Worker
 *  entrypoint: the default handler runs on every request, and `Site` answers
 *  the main site's pages from Workers Cache. */
import { WorkerEntrypoint } from 'cloudflare:workers';
import { collectAll, loadStates } from './collect.ts';
import type { Env } from './env.ts';
import { classify } from './classify.ts';
import { FAMILY_BY_ID, topics } from './families.ts';
import { atom, feedItems, rss } from './feeds.ts';
import { LAB_BY_ID, SOURCES } from './labs.ts';
import { applyFilters, countOptions, parseFilters, resolve, topicOptions, unknownFilter } from './filter.ts';
import { MAX_SHOW, PAGE, renderChangelog, renderContact, renderFeeds, renderLab, renderLabs, renderModel, renderNotFound, renderStats } from './render.ts';
import type { Entry, EntryType, SourceState, Stage, Weights } from './types.ts';
import { weeklyReport } from './digest.ts';
import { send } from './email.ts';
import { SITE_ORIGIN } from './site.ts';
import { sitemap } from './sitemap.ts';
import { verifyAccess } from './access.ts';
import { browserOf, feedPath, isBot, isFeedCrawler, isHosting, isOwnVisit, isStaleChrome, ownVisitCookie, parseHit, prune, readerOf, readHit, record, referrerHost, sourceAlert, statsData, subscribersOf, trafficData, underLimit, userAgentOf, type Visit } from './stats.ts';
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
const MAX_ROWS = 20_000;
const TTL_MS = 60_000;
const SOURCE_BY_ID = new Map(SOURCES.map((s) => [s.id, s]));

interface Data {
  entries: Entry[];
  states: Map<string, SourceState>;
  at: number;
}
let cache: Data | null = null;

/** Every announcement, newest first, reread at most once a minute. When the
 *  database does not answer, the last copy stands in. */
async function load(env: Env): Promise<Data> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  try {
    return (cache = await fresh(env));
  } catch (err) {
    if (!cache) throw err;
    console.warn(JSON.stringify({ load: err instanceof Error ? err.message : String(err) }));
    return cache;
  }
}

async function fresh(env: Env): Promise<Data> {
  const [rows, states] = await Promise.all([
    env.DB.prepare(
      'SELECT id, lab, source, url, title, summary, published, has_time, type, stage, weights, tags, first_seen AS seen FROM entries ORDER BY published DESC, first_seen DESC, id LIMIT ?1',
    )
      .bind(MAX_ROWS)
      .all<{ id: string; lab: string; source: string; url: string; title: string; summary: string; published: number; has_time: number; type: string; stage: string | null; weights: string | null; tags: string; seen: number }>(),
    loadStates(env.DB),
  ]);
  const entries = rows.results.map(
    ({ has_time, type, stage, weights, tags, ...r }): Entry => {
      const e = { ...r, tags: JSON.parse(tags) as string[] };
      // a summary read from the page comes after the row is stored, so the
      // labels are worked out here, from the whole row
      const source = SOURCE_BY_ID.get(e.source);
      const item = { ...e, hasTime: has_time === 1 };
      const labels = source ? classify(item, source) : { type: type as EntryType, stage: stage as Stage | null, weights: weights as Weights | null };
      return { ...item, ...topics(e), kind: null, ...labels };
    },
  );
  return { entries: resolve(entries), states, at: Date.now() };
}

const lastCheck = (states: Map<string, SourceState>): number | null => Math.max(0, ...[...states.values()].map((s) => s.lastOk ?? 0)) || null;

/** The cron of the daily run: the alert for broken sources, the Thursday
 *  report and pruning of old visits. 01:00 UTC is 09:00 in Singapore. */
const DAILY = '0 1 * * *';

/** One step of the daily run. A failure is logged and the next step runs. */
async function step(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (err) {
    console.error(`daily ${name}`, err);
  }
}

async function daily(env: Env, now: number): Promise<void> {
  const site = env.SITE_URL.replace(/\/$/, '');
  const at = new Date(now * 1000);
  await step('prune', () => prune(env.DB, now));
  const states = loadStates(env.DB);
  await step('alert', async () => {
    const alert = sourceAlert(await states, now, site);
    if (alert) await send(env, alert, at);
  });
  if (at.getUTCDay() === 4) await step('report', async () => send(env, await weeklyReport(env.DB, await states, now, site), at));
}

const countryOf = (request: Request): string | null => {
  const c = (request.cf as { country?: unknown } | undefined)?.country;
  return typeof c === 'string' ? c : null;
};

/** One page view, filter change or announcement opened, from the beacon a
 *  page sends once a person interacts. */
async function hit(request: Request, body: string, env: Env, url: URL): Promise<void> {
  if (!env.VISITOR_SALT || isOwnVisit(request.headers.get('cookie'))) return;
  const ua = userAgentOf(request);
  const hints = request.headers.get('sec-ch-ua');
  // only this site's pages report; a post from elsewhere is forged
  const site = request.headers.get('sec-fetch-site');
  if (site ? site !== 'same-origin' : /Chrome\/|Firefox\//.test(ua ?? '')) return;
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return;
  const cf = request.cf as { asOrganization?: unknown } | undefined;
  if (isBot(ua, hints) || isHosting(cf?.asOrganization) || isStaleChrome(ua ?? '', new Date())) return;
  const report = parseHit(body);
  if (!report) return;
  const visit: Visit = { ts: Math.floor(Date.now() / 1000), kind: report.kind, path: report.path, referrer: referrerHost(report.referrer, url.hostname), browser: browserOf(ua, hints), country: countryOf(request) };
  const ip = request.headers.get('cf-connecting-ip') ?? '';
  // each new path is a new row, so the rows one client adds a minute are capped
  if (!(await underLimit(env.HIT_LIMIT, ip))) return;
  if (visit.kind === 'open' && !(await env.DB.prepare('SELECT 1 FROM entries WHERE id = ?1').bind(visit.path).first())) return;
  await record(env.DB, env.VISITOR_SALT, visit, ip, ua ?? '');
}

/** One feed reader, once a day per feed address. A crawler, or a person
 *  opening the feed in a browser tab, is not a subscriber. */
async function countFeed(request: Request, env: Env, path: string, now: number): Promise<void> {
  if (!env.VISITOR_SALT || isOwnVisit(request.headers.get('cookie'))) return;
  const ua = userAgentOf(request);
  if (isFeedCrawler(ua) || request.headers.get('sec-fetch-dest') === 'document') return;
  const ip = request.headers.get('cf-connecting-ip') ?? '';
  const visit: Visit = { ts: now, kind: 'feed', path, referrer: null, browser: readerOf(ua), country: countryOf(request), subscribers: subscribersOf(ua, ip) };
  // over the limit the feed is still served; only the count is skipped
  if (!(await underLimit(env.FEED_LIMIT, ip))) return;
  await record(env.DB, env.VISITOR_SALT, visit, ip, ua ?? '');
}

/** stats.aireleaselog.com: the author's stats page, behind Access. Nothing
 *  on this host is counted or indexed. */
async function statsHost(request: Request, env: Env, url: URL, site: string): Promise<Response> {
  const headers = { ...SECURITY, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' };
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { ...headers, allow: 'GET, HEAD' } });
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } });
  const html = { ...headers, 'content-type': 'text/html; charset=utf-8' };
  // the numbers are the author's: Access lets only the author through
  if (url.pathname !== '/' || !(await verifyAccess(request, env))) return new Response(request.method === 'HEAD' ? null : renderNotFound(site), { status: 404, headers: html });
  const now = Math.floor(Date.now() / 1000);
  const [stats, traffic] = await Promise.all([statsData(env.DB, now), trafficData(env.DB, now)]);
  return new Response(request.method === 'HEAD' ? null : renderStats(stats, traffic, now, site), { headers: { ...html, 'set-cookie': ownVisitCookie(site) } });
}

/** Answers 304 when the reader already has this body. */
function respond(request: Request, body: string, type: string, maxAge: number, status = 200): Response {
  const etag = `W/"${hash(body)}"`;
  const headers = { ...SECURITY, 'content-type': `${type}; charset=utf-8`, 'cache-control': `public, max-age=${maxAge}`, etag };
  if (status === 200 && held(request, etag)) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : body, { status, headers });
}

/** Whether the reader already holds this ETag (weak comparison). */
function held(request: Request, etag: string): boolean {
  const weak = (tag: string): string => tag.trim().replace(/^W\//, '');
  const tags = (request.headers.get('if-none-match') ?? '').split(',').map(weak);
  return tags.includes(weak(etag)) || tags.includes('*');
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const site = env.SITE_URL.replace(/\/$/, '');
    if (url.hostname.startsWith('www.')) return new Response(null, { status: 301, headers: { ...SECURITY, location: `${site}${url.pathname}${url.search}` } });
    if (url.hostname.startsWith('stats.')) return statsHost(request, env, url, site);
    if (request.method === 'POST' && url.pathname === '/hit') {
      // the body must be read before the answer goes out
      const body = await readHit(request);
      const headers = { ...SECURITY, 'cache-control': 'no-store' };
      if (body === null) return new Response(null, { status: 413, headers });
      ctx.waitUntil(hit(request, body, env, url).catch((err: unknown) => console.error('hit', err)));
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { ...SECURITY, allow: 'GET, HEAD' } });
    }
    // each new query string is another page to render, so a client gets a set
    // number of them a minute; when the limiter fails, everyone is answered
    if (url.search) {
      const under = await underLimit(env.RENDER_LIMIT, request.headers.get('cf-connecting-ip') ?? '').catch((err: unknown) => {
        console.error('render limit', err);
        return true;
      });
      if (!under) return new Response(request.method === 'HEAD' ? null : 'Too many requests', { status: 429, headers: { ...SECURITY, 'cache-control': 'no-store', 'retry-after': '60' } });
    }
    // the feeds are counted here, because a cached answer skips `Site`
    if (request.method === 'GET' && (url.pathname === '/feed.xml' || url.pathname === '/atom.xml') && !unknownFilter(url.searchParams)) {
      ctx.waitUntil(countFeed(request, env, feedPath(url), Math.floor(Date.now() / 1000)).catch((err: unknown) => console.error('feed count', err)));
    }
    // the cache keys on the path alone, so only the main host reaches it. It
    // must store full answers, so the reader's ETag is checked here instead.
    const forwarded = new Request(request);
    forwarded.headers.delete('if-none-match');
    const answer = await (ctx.exports as unknown as { Site: Fetcher }).Site.fetch(forwarded);
    const etag = answer.headers.get('etag');
    if (answer.status === 200 && etag && held(request, etag)) return new Response(null, { status: 304, headers: answer.headers });
    return answer;
  },

  async scheduled(controller, env, ctx): Promise<void> {
    // counted from the time the run was due, not the second it starts, so that
    // each alert's day begins where the last one's ended
    if (controller.cron === DAILY) ctx.waitUntil(daily(env, Math.floor(controller.scheduledTime / 1000)));
    else ctx.waitUntil(collectAll(env, Math.floor(Date.now() / 1000)).finally(() => { if (cache) cache.at = 0; }));
  },
} satisfies ExportedHandler<Env>;

/** The main site's pages and feeds, answered from Workers Cache for as long
 *  as their cache-control allows. An answer goes to later readers too, so a
 *  redirect names a path alone: the origin could hold one reader's port. */
async function page(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const origin = env.SITE_URL.replace(/\/$/, '');
  const now = Math.floor(Date.now() / 1000);

  // one path segment, answered only when it is an id in the lab or family map
  const topic = /^\/(labs|models)\/([^/]{1,60})(\/?)$/.exec(url.pathname);
  if (topic) {
    const [, kind, id = '', slash] = topic;
    const lab = kind === 'labs' && SOURCES.some((s) => s.lab === id) ? LAB_BY_ID.get(id) : undefined;
    const family = kind === 'models' ? FAMILY_BY_ID.get(id) : undefined;
    if ((lab || family) && !slash) return new Response(null, { status: 301, headers: { ...SECURITY, location: `${url.pathname}/` } });
    if (lab) return respond(request, renderLab(lab, (await load(env)).entries), 'text/html', 60);
    if (family) return respond(request, renderModel(family, (await load(env)).entries), 'text/html', 60);
  }

  switch (url.pathname) {
    case '/': {
      const { entries, states } = await load(env);
      const filters = parseFilters(url.searchParams);
      const asked = Number(url.searchParams.get('show'));
      const show = Number.isInteger(asked) ? Math.min(Math.max(asked, PAGE), MAX_SHOW) : PAGE;
      // the search words are matched once, and not again for each group of options
      const found = filters.q ? applyFilters(entries, parseFilters(new URLSearchParams({ scope: 'all', q: filters.q })), now) : entries;
      const others = { ...filters, q: '' };
      const html = renderChangelog({ filters, matches: applyFilters(found, others, now), counts: countOptions(found, others, now), topics: topicOptions(entries, filters), show, checked: lastCheck(states) });
      return respond(request, html, 'text/html', 60);
    }
    case '/feed.xml':
    case '/atom.xml': {
      // a wrong name or value must not turn a narrow feed into a wide one
      const wrong = unknownFilter(url.searchParams);
      if (wrong) return respond(request, `Unknown filter or value: "${wrong}". See ${origin}/feeds/ for the feed addresses.\n`, 'text/plain', 300, 400);
      const { entries, states } = await load(env);
      const filters = parseFilters(url.searchParams);
      const view = { entries: feedItems(applyFilters(entries, filters, now), now), filters, origin, checked: lastCheck(states) ?? now };
      return url.pathname === '/feed.xml' ? respond(request, rss(view), 'application/rss+xml', 300) : respond(request, atom(view), 'application/atom+xml', 300);
    }
    case '/labs/': {
      const { entries, states } = await load(env);
      const counts = new Map<string, number>();
      for (const e of entries) counts.set(e.lab, (counts.get(e.lab) ?? 0) + 1);
      return respond(request, renderLabs(states, counts), 'text/html', 60);
    }
    case '/feeds/': {
      const { entries } = await load(env);
      return respond(request, renderFeeds(entries), 'text/html', 300);
    }
    case '/contact/':
      return respond(request, renderContact(), 'text/html', 300);
    case '/contact':
    case '/labs':
    case '/feeds':
      return new Response(null, { status: 301, headers: { ...SECURITY, location: `${url.pathname}/` } });
    case '/robots.txt':
      return respond(request, `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`, 'text/plain', 3600);
    case '/sitemap.xml':
      return respond(request, sitemap((await load(env)).entries), 'application/xml', 3600);
    default:
      return respond(request, renderNotFound(), 'text/html', 60, 404);
  }
}

export class Site extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Promise<Response> {
    return page(request, this.env);
  }
}
