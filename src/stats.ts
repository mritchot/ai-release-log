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
  /** What a feed service reports for this feed; null for one reader. */
  subscribers?: number | null;
}

const DAY = 86400;
/** Rows older than this are deleted. */
const KEEP_DAYS = 400;
const PAGES = new Set(['/', '/labs/', '/feeds/', '/contact/']);

// The bot checks below are ritchot.me's (its collector's lib.ts), so both
// sites count visitors the same way.
const BOT =
  /bot|crawl|spider|slurp|scrap|fetch|headless|phantom|python|curl\/|wget|httpclient|java\/|go-http|okhttp|libwww|monitor|uptime|pingdom|lighthouse|pagespeed|preview|externalhit|whatsapp|telegram|discord|slack|embedly|pinterest|ahrefs|semrush|mj12|dotbot|petalbot|bytespider|gptbot|claude|anthropic|openai|perplexity|ccbot|applebot|amazonbot|dataforseo|feed|rss|yandex|baidu|ia_archiver|archive\.org/i;

/** A declared bot. A headless Chromium that hides it in the user agent still
 *  names itself in Sec-CH-UA. */
export const isBot = (ua: string | null, secChUa: string | null): boolean => !ua || ua.length < 20 || BOT.test(ua) || /headless/i.test(secChUa ?? '');

/** Cloud and web-hosting networks, by Cloudflare's AS organization name.
 *  Readers almost never browse from one; crawlers that pose as browsers
 *  mostly do. Cloudflare, Akamai, Fastly and consumer VPNs stay off the list:
 *  iCloud Private Relay, WARP and VPNs carry real readers. */
const HOSTING =
  /amazon|google(?! fiber)|microsoft|oracle|alibaba|tencent|huawei|digitalocean|linode|vultr|choopa|hetzner|ovh|contabo|scaleway|leaseweb|ionos|hostinger|hostpapa|godaddy|kamatera|meta platforms|facebook|zenlayer|colocrossing|hostwinds|netcup|bytedance/i;

export const isHosting = (asOrganization: unknown): boolean => typeof asOrganization === 'string' && HOSTING.test(asOrganization);

/** Estimated Google Chrome major version on a date: 133 on 4 February 2025,
 *  then one every 30 days, which keeps the estimate at or under the real one. */
export const chromeMajorOn = (date: Date): number => 133 + Math.floor((date.valueOf() - Date.UTC(2025, 1, 4)) / (30 * 86400000));

/** A Google Chrome user agent more than ten releases behind. Chrome updates
 *  itself; scrapers pin old strings. Edge, Opera and Chromium browsers that
 *  trail Chrome are left out. */
export function isStaleChrome(ua: string, now: Date): boolean {
  const m = /Chrome\/(\d+)[\d.]* (?:Mobile )?Safari\/537\.36$/.exec(ua);
  if (!m || /SamsungBrowser|UCBrowser|QQBrowser|MiuiBrowser|HuaweiBrowser|YaBrowser|; wv\)/.test(ua)) return false;
  return Number(m[1]) < chromeMajorOn(now) - 10;
}

/** Search engines, AI crawlers, scanners and HTTP tools that fetch a feed
 *  without anyone subscribed. Feed readers name themselves "feed" or "RSS",
 *  so feeds use this list instead of the one above. */
const FEED_CRAWLER =
  /googlebot|bingbot|applebot|yandex|baidu|petalbot|bytespider|gptbot|oai-searchbot|chatgpt-user|claudebot|claude-user|perplexity|ccbot|amazonbot|ahrefs|semrush|mj12|dotbot|dataforseo|facebookexternalhit|meta-externalagent|duckduckbot|archive\.org|ia_archiver|curl\/|wget|python-requests|python-urllib|go-http-client|okhttp|java\/|headless/i;

export const isFeedCrawler = (ua: string | null): boolean => !ua || ua.length < 6 || FEED_CRAWLER.test(ua);

/** Feed services whose user agent reports how many people subscribe. */
const SERVICES = new Set(['Feedly', 'NewsBlur', 'Inoreader', 'Feedbin', 'theoldreader.com']);

/** The subscriber count a feed service puts in its user agent: Feedly's
 *  "12 subscribers", NewsBlur's "5 subscribers", Inoreader's "3 subscribers",
 *  Feedbin's "10 subscribers", The Old Reader's "247 subscribers". Any other
 *  reader counts once, whatever its user agent says. */
export function subscribersOf(ua: string | null): number | null {
  if (!SERVICES.has(readerOf(ua))) return null;
  const m = /(\d[\d,]*)\s+(?:subscribers?|readers?)\b/i.exec(ua ?? '');
  if (!m) return null;
  const n = Number((m[1] ?? '').replace(/,/g, ''));
  return Number.isSafeInteger(n) && n >= 0 && n < 10_000_000 ? n : null;
}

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

/** The reader's name from a feed request's user agent: "Feedly",
 *  "NetNewsWire", or "Miniflux" from "Mozilla/5.0 (compatible; Miniflux/2.2)".
 *  A plain browser string is "Web browser". */
export function readerOf(ua: string | null): string {
  const text = ua ?? '';
  const compatible = /\(compatible;\s*([A-Za-z][\w .-]{1,30}?)[/;)]/.exec(text)?.[1];
  if (compatible && !/^MSIE\b/.test(compatible)) return compatible.trim();
  if (/^Mozilla\//.test(text)) return 'Web browser';
  return (/^([A-Za-z][\w .-]{1,30}?)[/ ;(]/.exec(text)?.[1] ?? 'Other').trim();
}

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

/** A feed's address as counted: its filters in one order, without the
 *  search words, as pagePath does for pages. */
export const feedPath = (url: URL): string => `${url.pathname}${toQuery({ ...parseFilters(url.searchParams), q: '' })}`;

/** Largest beacon body read, in bytes. */
export const MAX_HIT = 4096;

/** The beacon's body, or null when it is over MAX_HIT bytes. A larger body
 *  is refused by its stated length, or read no further than the limit. */
export async function readHit(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length')) > MAX_HIT) return null;
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    size += value.byteLength;
    if (size > MAX_HIT) {
      await reader.cancel();
      return null;
    }
    out += decoder.decode(value, { stream: true });
  }
}

/** What a page's beacon sends: the address and the referrer. */
export function parseHit(body: string): { path: string; referrer: string | null } | null {
  if (body.length > MAX_HIT) return null;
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

/** The client a rate limit counts: the IPv4 address, or the /64 network of
 *  an IPv6 address, since one connection usually holds a whole /64. */
export function clientKey(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.toLowerCase().replace(/%.*$/, '').split('::');
  const groups = (s: string): string[] => (s ? s.split(':') : []);
  // a trailing dotted IPv4 part fills two groups
  const width = (gs: string[]): number => gs.reduce((n, g) => n + (g.includes('.') ? 2 : 1), 0);
  const left = groups(head);
  const right = tail === undefined ? [] : groups(tail);
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - width(left) - width(right))).fill('0'), ...right];
  return `${full.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':')}::/64`;
}

/** Whether a client is still under its limit. Without the binding, it is. */
export async function underLimit(limiter: RateLimit | undefined, ip: string): Promise<boolean> {
  return !limiter || (await limiter.limit({ key: clientKey(ip) })).success;
}

/** Stores a visit unless the same visitor already counted for that path today. */
export async function record(db: D1Database, secret: string, v: Visit, ip: string, ua: string): Promise<void> {
  const day = isoDay(v.ts);
  const visitor = await visitorCode(secret, day, ip, ua);
  await db
    .prepare(
      'INSERT INTO views (ts, day, kind, path, visitor, referrer, browser, country, subscribers) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?10 ' +
        'WHERE NOT EXISTS (SELECT 1 FROM views WHERE kind = ?3 AND ts >= ?9 AND visitor = ?5 AND path = ?4)',
    )
    .bind(v.ts, day, v.kind, v.path, visitor, v.referrer, v.browser, v.country, Date.parse(`${day}T00:00:00Z`) / 1000, v.subscribers ?? null)
    .run();
}


const sourceName = (id: string): string => {
  const s = SOURCES.find((x) => x.id === id);
  return s ? `${LAB_BY_ID.get(s.lab)?.name ?? s.lab}, ${s.name}` : id;
};

/** Sources that are still followed and have not been read for a day. A run
 *  cut short after a source is marked leaves it `ok` with no error, so the
 *  last good read decides, not the flag. */
const broken = (states: Map<string, SourceState>, now: number): SourceState[] =>
  [...states.values()].filter((s) => SOURCES.some((x) => x.id === s.source) && (s.lastOk ?? 0) < now - DAY).sort((a, b) => (b.lastOk ?? 0) - (a.lastOk ?? 0));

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
    subject: `AI Release Log: ${fresh.length} ${fresh.length === 1 ? 'source' : 'sources'} stopped working`,
    text: [
      'Not read for more than a day:',
      ...fresh.map(line),
      '',
      ...(rest > 0 ? [`${rest} other ${rest === 1 ? 'source was' : 'sources were'} already failing.`] : []),
      `Every source and its last check: ${site}/labs/`,
    ].join('\n'),
  };
}

type Row = Record<string, string | number | null>;

/** Seconds apart that make three page views a crawler's, the same rule as
 *  ritchot.me's dashboard: no reader opens three pages in three seconds. */
const BURST_SEC = 3;

export interface Subscribers {
  /** The UTC day counted. */
  day: string;
  total: number;
  rss: number;
  atom: number;
  /** By reader app or service, largest first. */
  apps: { name: string; n: number }[];
}

export interface Stats {
  /** Visitors on each of the last 30 UTC days, oldest first; the last is today so far. */
  days: { day: string; visitors: number }[];
  today: number;
  /** The seven complete days before today, and the seven before those. */
  week: number;
  lastWeek: number;
  month: number;
  allTime: number;
  subscribers: Subscribers;
}

/** Visitors per UTC day from ?1 on. A visitor counts once a day; a
 *  visitor-day with three page views inside three seconds is a crawler's and
 *  is left out. */
const VISITORS =
  "WITH v AS (SELECT day, visitor, ts FROM views WHERE kind = 'page' AND ts >= ?1), " +
  `b AS (SELECT DISTINCT day || '|' || visitor AS k FROM (SELECT day, visitor, ts - LAG(ts, 2) OVER (PARTITION BY day, visitor ORDER BY ts) AS gap FROM v) WHERE gap <= ${BURST_SEC}) ` +
  "SELECT day, count(DISTINCT visitor) AS n FROM v WHERE day || '|' || visitor NOT IN (SELECT k FROM b) GROUP BY day";

/** Days the page counts from the visits themselves; older days come from
 *  the daily totals. */
const RECENT_DAYS = 37;

const since = (now: number, days: number): number => Date.parse(`${isoDay(now - days * DAY)}T00:00:00Z`) / 1000;

/** Keeps each complete day's visitor total, then deletes visits older than
 *  400 days. Runs daily, so every day is totalled long before its visits go. */
export async function prune(db: D1Database, now: number): Promise<void> {
  await db
    .prepare(`INSERT OR REPLACE INTO visitor_days (day, visitors) SELECT day, n FROM (${VISITORS}) WHERE day < ?2`)
    .bind(since(now, RECENT_DAYS), isoDay(now))
    .run();
  await db.prepare('DELETE FROM views WHERE ts < ?1').bind(now - KEEP_DAYS * DAY).run();
}

const sum = (list: readonly { visitors: number }[]): number => list.reduce((n, d) => n + d.visitors, 0);

/** Visitors and feed subscribers, as the stats page and the digest show
 *  them. A visitor counts once a UTC day; a visitor-day with three page views
 *  inside three seconds is a crawler's and is left out. Subscribers are the
 *  counts feed services report, plus each other reader once, on the last
 *  complete day. */
export async function statsData(db: D1Database, now: number): Promise<Stats> {
  const today = isoDay(now);
  const yesterday = isoDay(now - DAY);
  const from = since(now, RECENT_DAYS);
  const [visits, services, readers, older] = (await db.batch<Row>([
    db.prepare(VISITORS).bind(from),
    db.prepare("SELECT browser, path, max(subscribers) AS n FROM views WHERE kind = 'feed' AND day = ?1 AND subscribers IS NOT NULL GROUP BY browser, path").bind(yesterday),
    db.prepare("SELECT browser, path, count(DISTINCT visitor) AS n FROM views WHERE kind = 'feed' AND day = ?1 AND subscribers IS NULL GROUP BY browser, path").bind(yesterday),
    db.prepare('SELECT coalesce(sum(visitors), 0) AS n FROM visitor_days WHERE day < ?1').bind(isoDay(from)),
  ])).map((r) => r.results);
  const byDay = new Map((visits ?? []).map((r) => [String(r.day), Number(r.n)]));
  const span = (back: number, length: number): { day: string; visitors: number }[] =>
    Array.from({ length }, (_, i) => {
      const day = isoDay(now - (back + length - 1 - i) * DAY);
      return { day, visitors: byDay.get(day) ?? 0 };
    });
  const days = span(0, 30);
  const apps = new Map<string, number>();
  let rss = 0;
  let atom = 0;
  for (const r of [...(services ?? []), ...(readers ?? [])]) {
    const n = Number(r.n);
    if (String(r.path).startsWith('/atom.xml')) atom += n;
    else rss += n;
    apps.set(String(r.browser), (apps.get(String(r.browser)) ?? 0) + n);
  }
  return {
    days,
    today: byDay.get(today) ?? 0,
    week: sum(span(1, 7)),
    lastWeek: sum(span(8, 7)),
    month: sum(days),
    allTime: Number(older?.[0]?.n ?? 0) + [...byDay.values()].reduce((a, b) => a + b, 0),
    subscribers: { day: yesterday, total: rss + atom, rss, atom, apps: [...apps].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)) },
  };
}

/** The Thursday digest: visitors over the last seven complete days, feed
 *  subscribers, and every source that is failing. */
export async function weeklyReport(db: D1Database, states: Map<string, SourceState>, now: number, site: string): Promise<Mail> {
  const s = await statsData(db, now);
  const sub = s.subscribers;
  const down = broken(states, now);
  return {
    subject: `AI Release Log: week to ${isoDay(now - DAY)}`,
    text: [
      `Seven days to ${isoDay(now - DAY)}, in UTC days.`,
      '',
      `Visitors: ${fmt(s.week)}. The seven days before: ${fmt(s.lastWeek)}. All time: ${fmt(s.allTime)}.`,
      '',
      `Feed subscribers on ${sub.day}: ${fmt(sub.total)} (RSS ${fmt(sub.rss)}, Atom ${fmt(sub.atom)}).`,
      ...sub.apps.slice(0, 8).map((a) => `- ${a.name}: ${fmt(a.n)}`),
      '',
      down.length === 0 ? 'Every source is working.' : `Failing for more than a day (${down.length}):`,
      ...down.map(line),
      '',
      `Stats: ${site.replace('://', '://stats.')}/`,
      `Sources: ${site}/labs/`,
    ].join('\n'),
  };
}
