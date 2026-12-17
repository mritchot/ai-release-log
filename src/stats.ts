/** Visit counts, the weekly report and the alert for broken sources. Pure
 *  helpers and D1 queries only, so the tests run them under Node. The privacy
 *  scheme is the one ritchot.me uses: no cookie, nothing stored in the
 *  browser, and a visitor code that changes every day. */
import { parseFilters, toQuery } from './filter.ts';
import { LAB_BY_ID, SOURCES } from './labs.ts';
import type { SourceState } from './types.ts';
import { fmt, isoDay } from './util.ts';

export interface Mail {
  subject: string;
  text: string;
}

export interface Visit {
  ts: number;
  kind: 'page' | 'feed';
  path: string;
  referrer: string | null;
  browser: string;
  country: string | null;
}

const DAY = 86400;
/** Rows older than this are deleted. */
const KEEP_DAYS = 400;
const PAGES = new Set(['/', '/labs/', '/feeds/', '/contact/']);

const BOT =
  /bot|crawl|spider|slurp|scrap|fetch|headless|phantom|python|curl\/|wget|httpclient|java\/|go-http|okhttp|libwww|monitor|uptime|pingdom|lighthouse|pagespeed|preview|externalhit|ahrefs|semrush|gptbot|claude|anthropic|openai|perplexity|ccbot|bytespider|petalbot|dataforseo/i;

/** A declared bot. A headless Chromium that hides it in the user agent still
 *  names itself in Sec-CH-UA. */
export const isBot = (ua: string | null, secChUa: string | null): boolean => !ua || ua.length < 20 || BOT.test(ua) || /headless/i.test(secChUa ?? '');

/** Browser family, from Sec-CH-UA when the browser sends it. */
export function browserOf(ua: string | null, secChUa: string | null): string {
  const brands = [...(secChUa ?? '').matchAll(/"([^"]+)";\s*v="[^"]*"/g)].map((m) => m[1] ?? '').filter((b) => !/not.?a.?brand|^chromium$/i.test(b));
  if (brands[0]) return /edge/i.test(brands[0]) ? 'Edge' : /chrome/i.test(brands[0]) ? 'Chrome' : brands[0].slice(0, 32);
  if (!ua) return 'Other';
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox';
  if (/CriOS\/|Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'Safari';
  return 'Other';
}

/** The reader's name from a feed request's user agent: "Feedly", "NetNewsWire". */
export const readerOf = (ua: string | null): string => (/^([A-Za-z][\w .-]{1,30}?)[/ ;(]/.exec(ua ?? '')?.[1] ?? 'Other').trim();

/** The external host a visit came from, or null for direct and same-site. */
export function referrerHost(referer: string | null, self: string): string | null {
  let host: string;
  try {
    host = new URL(referer ?? '').hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!host || host === self || host.endsWith(`.${self}`)) return null;
  return host.replace(/^www\./, '').slice(0, 253);
}

/** A page's path with its filters in one order, without the search words:
 *  those are the reader's own. Null when it is not one of the site's pages. */
export function pagePath(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw, 'https://x.invalid');
  } catch {
    return null;
  }
  if (url.origin !== 'https://x.invalid' || !PAGES.has(url.pathname)) return null;
  if (url.pathname !== '/') return url.pathname;
  url.searchParams.delete('q');
  url.searchParams.delete('show');
  return `/${toQuery(parseFilters(url.searchParams))}`.slice(0, 300);
}

/** What a page's beacon sends: the address and the referrer. */
export function parseHit(body: string): { path: string; referrer: string | null } | null {
  if (body.length > 4096) return null;
  const params = new URLSearchParams(body);
  const path = pagePath(params.get('p') ?? '');
  return path ? { path, referrer: params.get('r') || null } : null;
}

/** Sixteen hex characters of SHA-256 over the secret, the UTC day, the
 *  address and the user agent. The day rotates it every 24 hours, so a code
 *  cannot be followed across days or turned back into an address. */
export async function visitorCode(secret: string, day: string, ip: string, ua: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${secret}|${day}|${ip}|${ua}`));
  return [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stores a visit unless the same visitor already counted for that path today. */
export async function record(db: D1Database, secret: string, v: Visit, ip: string, ua: string): Promise<void> {
  const day = isoDay(v.ts);
  const visitor = await visitorCode(secret, day, ip, ua);
  await db
    .prepare(
      'INSERT INTO views (ts, day, kind, path, visitor, referrer, browser, country) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 ' +
        'WHERE NOT EXISTS (SELECT 1 FROM views WHERE kind = ?3 AND ts >= ?9 AND visitor = ?5 AND path = ?4)',
    )
    .bind(v.ts, day, v.kind, v.path, visitor, v.referrer, v.browser, v.country, Date.parse(`${day}T00:00:00Z`) / 1000)
    .run();
}

export const prune = (db: D1Database, now: number): Promise<unknown> => db.prepare('DELETE FROM views WHERE ts < ?1').bind(now - KEEP_DAYS * DAY).run();

const sourceName = (id: string): string => {
  const s = SOURCES.find((x) => x.id === id);
  return s ? `${LAB_BY_ID.get(s.lab)?.name ?? s.lab}, ${s.name}` : id;
};

/** Sources that are still followed and have not been read for a day. */
const broken = (states: Map<string, SourceState>, now: number): SourceState[] =>
  [...states.values()].filter((s) => !s.ok && SOURCES.some((x) => x.id === s.source) && (s.lastOk ?? 0) < now - DAY).sort((a, b) => (b.lastOk ?? 0) - (a.lastOk ?? 0));

const line = (s: SourceState): string => `- ${sourceName(s.source)}: ${s.error ?? 'failing'}. Last read ${s.lastOk ? isoDay(s.lastOk) : 'never'}.`;

/** The daily alert: sources that passed one day without a good read since
 *  the last alert. Null when none did, so a source that stays broken is
 *  named once here and then in each weekly report. */
export function sourceAlert(states: Map<string, SourceState>, now: number, site: string): Mail | null {
  const all = broken(states, now);
  const fresh = all.filter((s) => s.lastOk !== null && s.lastOk >= now - 2 * DAY);
  if (fresh.length === 0) return null;
  const rest = all.length - fresh.length;
  return {
    subject: `AI Lab Releases: ${fresh.length} ${fresh.length === 1 ? 'source' : 'sources'} stopped working`,
    text: [
      'Not read for more than a day:',
      ...fresh.map(line),
      '',
      ...(rest > 0 ? [`${rest} other ${rest === 1 ? 'source was' : 'sources were'} already failing.`] : []),
      `Every source and its last check: ${site}/labs/`,
    ].join('\n'),
  };
}

type Row = Record<string, string | number>;
const top = (rows: Row[], label: string, empty = 'None.'): string[] =>
  rows.length === 0 ? [empty] : rows.map((r) => `- ${String(r[label] ?? 'Direct')}: ${fmt(Number(r.n))}`);

/** The Thursday report: the last seven days of visits and feed readers, and
 *  every source that is failing. */
export async function weeklyReport(db: D1Database, states: Map<string, SourceState>, now: number, site: string): Promise<Mail> {
  const from = now - 7 * DAY;
  const q = (sql: string): D1PreparedStatement => db.prepare(sql).bind(from);
  const [visits, pages, refs, countries, readers, feeds, apps] = (await db.batch<Row>([
    q("SELECT count(*) AS n, count(DISTINCT day || visitor) AS v FROM views WHERE kind = 'page' AND ts >= ?1"),
    q("SELECT path, count(*) AS n FROM views WHERE kind = 'page' AND ts >= ?1 GROUP BY path ORDER BY n DESC LIMIT 10"),
    q("SELECT referrer, count(*) AS n FROM views WHERE kind = 'page' AND ts >= ?1 AND referrer IS NOT NULL GROUP BY referrer ORDER BY n DESC LIMIT 10"),
    q("SELECT country, count(DISTINCT day || visitor) AS n FROM views WHERE kind = 'page' AND ts >= ?1 GROUP BY country ORDER BY n DESC LIMIT 5"),
    db.prepare("SELECT count(DISTINCT visitor) AS n FROM views WHERE kind = 'feed' AND day = ?1").bind(isoDay(now - DAY)),
    q("SELECT path, count(*) AS n FROM views WHERE kind = 'feed' AND ts >= ?1 GROUP BY path ORDER BY n DESC LIMIT 10"),
    q("SELECT browser, count(DISTINCT day || visitor) AS n FROM views WHERE kind = 'feed' AND ts >= ?1 GROUP BY browser ORDER BY n DESC LIMIT 5"),
  ])).map((r) => r.results);
  const down = broken(states, now);
  return {
    subject: `AI Lab Releases: week to ${isoDay(now)}`,
    text: [
      `Seven days to ${isoDay(now)}.`,
      '',
      `Visits: ${fmt(Number(visits?.[0]?.v ?? 0))}. Page views: ${fmt(Number(visits?.[0]?.n ?? 0))}.`,
      '',
      'Pages',
      ...top(pages ?? [], 'path'),
      '',
      'Sites that sent visitors',
      ...top(refs ?? [], 'referrer'),
      '',
      'Countries, by visits',
      ...top(countries ?? [], 'country'),
      '',
      `Feed readers yesterday: ${fmt(Number(readers?.[0]?.n ?? 0))}. A service that reads one feed for many people, such as Feedly, counts once.`,
      '',
      'Feeds, counting each reader once a day',
      ...top(feeds ?? [], 'path'),
      '',
      'Feed readers by app, counted the same way',
      ...top(apps ?? [], 'browser'),
      '',
      down.length === 0 ? 'Every source is working.' : `Failing for more than a day (${down.length}):`,
      ...down.map(line),
      '',
      `Sources: ${site}/labs/`,
    ].join('\n'),
  };
}
