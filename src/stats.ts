/** Visit counts and the alert for broken sources. Pure
 *  helpers and D1 queries only, so the tests run them under Node. The privacy
 *  scheme is the one ritchot.me uses: no cookie, nothing stored in the
 *  browser, and a visitor code that changes every day. The one cookie is the
 *  author's own (OWN_VISIT below). */
import { FAMILY_BY_ID } from './families.ts';
import { describe, parseFilters, toQuery } from './filter.ts';
import { hasSources, LAB_BY_ID, SOURCES } from './labs.ts';
import type { SourceState } from './types.ts';
import { fmt, isoDay } from './util.ts';

export interface Mail {
  subject: string;
  text: string;
  html?: string;
}

export interface Visit {
  ts: number;
  /** A page load, a filter chosen without a page load, an announcement
   *  opened on its lab's site, or a feed read. Only a page load makes a
   *  visitor. */
  kind: 'page' | 'filter' | 'open' | 'feed';
  /** The page and its filters; for `open`, the announcement's id. */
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

/** Characters of a user agent that are read. Browsers and feed readers send
 *  far fewer, and the patterns below run on all of what is left. */
const MAX_UA = 512;

export const userAgentOf = (request: Request): string | null => request.headers.get('user-agent')?.slice(0, MAX_UA) ?? null;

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

/** A Google Chrome user agent whose version came out more than about ten
 *  months ago. Chrome updates itself; scrapers pin old strings. Edge, Opera
 *  and Chromium browsers that trail Chrome are left out.
 *
 *  The age is counted in days from Chrome 153, out on 8 September 2026: 28
 *  for each release before it, and 14 for each one after it. The longer gap
 *  at each new year is left out, so from January 2027 the count runs three
 *  weeks over the real age, and further after each later winter. The limit is
 *  ten months and those three weeks. By September 2028 the count has to start
 *  from a later release. */
export function isStaleChrome(ua: string, now: Date): boolean {
  const m = /Chrome\/(\d{1,4})(?:\.\d{1,6}){0,4} (?:Mobile )?Safari\/537\.36$/.exec(ua);
  if (!m || /SamsungBrowser|UCBrowser|QQBrowser|MiuiBrowser|HuaweiBrowser|YaBrowser|; wv\)/.test(ua)) return false;
  const releases = Number(m[1]) - 153;
  const age = (now.valueOf() - Date.UTC(2026, 8, 8)) / 86400000 - releases * (releases < 0 ? 28 : 14);
  return age > 330;
}

/** Search engines, AI crawlers and scanners that fetch a feed without anyone
 *  subscribed. Feed readers name themselves "feed" or "RSS", so feeds use
 *  this list instead of the one above. */
const FEED_CRAWLER =
  /googlebot|googleother|google-inspectiontool|bingbot|applebot|yandex|baidu|petalbot|bytespider|gptbot|oai-searchbot|chatgpt-user|claudebot|claude-user|perplexity|ccbot|amazonbot|ahrefs|semrush|mj12|dotbot|dataforseo|facebookexternalhit|meta-externalagent|duckduckbot|archive\.org|ia_archiver|headless/i;

/** A name that says it is a crawler. READER_NAMES renames the few bots that
 *  read feeds for subscribers. */
const CRAWLER_NAME = /(?:bot|crawler|spider|scraper)\b/i;

export const isFeedCrawler = (ua: string | null): boolean => FEED_CRAWLER.test(ua ?? '') || CRAWLER_NAME.test(readerOf(ua));

/** The cookie that leaves the author's own visits out of the counts. Only
 *  the stats page sets it, after Access lets the author in, for the site and
 *  its subdomains. It holds no code and proves nothing: a visitor who sends
 *  it only leaves themselves out. 400 days is the longest a browser keeps
 *  one, and each visit to the stats page starts them again. */
const OWN_VISIT = 'own_visit';

export const ownVisitCookie = (site: string): string =>
  `${OWN_VISIT}=1; Domain=${new URL(site).hostname}; Path=/; Max-Age=${400 * DAY}; Secure; HttpOnly; SameSite=Lax`;

export const isOwnVisit = (cookie: string | null): boolean => (cookie ?? '').split(';').some((part) => part.trim() === `${OWN_VISIT}=1`);

/** The name of a feed request that sends a browser's user agent and names no
 *  reader. Scrapers send most of them, one address for each feed, so they are
 *  stored but are not subscribers. */
const PLAIN_BROWSER = 'Web browser';
/** The name of a feed request with no user agent, or an HTTP library's own.
 *  It can be a script or a reader that does not say its name, so it is
 *  stored but is not a subscriber. */
const UNNAMED = 'Unnamed software';
const NO_READER: ReadonlySet<string> = new Set([PLAIN_BROWSER, UNNAMED]);

/** Readers whose user agent gives another name, or their name in other
 *  forms. */
const READER_NAMES: readonly (readonly [RegExp, string])[] = [
  [/^feedly(?:app|bot)?$/i, 'Feedly'],
  // its fetcher and its phone apps
  [/^newsblur\b/i, 'NewsBlur'],
  [/^theoldreader\.com$/i, 'The Old Reader'],
  // the Android app Feeder
  [/^spacecowboys\b/i, 'Feeder'],
  [/^emacs elfeed$/i, 'Elfeed'],
  [/^akregator$/i, 'Akregator'],
  [/^nextcloud-news$/i, 'Nextcloud News'],
  // Slack's feed app; its link previews name themselves Slackbot-LinkExpanding
  [/^slackbot$/i, 'Slack'],
  [/^wp\.com feedbot$/i, 'WordPress.com Reader'],
];

/** The products a browser names after "Mozilla/5.0", with their versions. */
const BROWSER_PRODUCTS =
  /(?<=^|\s)(?:Mozilla|AppleWebKit|KHTML|like|Gecko|Version|Mobile|Safari|Chrome|Chromium|CriOS|FxiOS|Firefox|Edge?|EdgA|EdgiOS|OPR|OPT|OPX|Opera|Presto|Vivaldi|Brave|DuckDuckGo|Ddg|GSA|SamsungBrowser|YaBrowser|Yowser|UCBrowser|MiuiBrowser|HuaweiBrowser|QQBrowser|MQQBrowser|Whale|Electron|Ubuntu|Waterfox|LibreWolf|PaleMoon|Goanna|SeaMonkey|Epiphany|Falkon|Konqueror)(?:\/\S*)?(?=\s|$)/g;

/** HTTP libraries and tools that send their own name when the software using
 *  them sets none. */
const HTTP_LIBRARY =
  /^(?:(?:lib)?curl|wget2?|python(?:-requests|-urllib|-httpx)?|aiohttp|httpx|go-http-client|okhttp|java(?:-http-client)?|apache-http(?:async)?client|node(?:-fetch|\.js)?|undici|axios|got|deno|bun|dart|guzzlehttp|php|ruby|faraday|libwww-perl|lwp.*|cfnetwork|dalvik|winhttp|hackney|reqwest|ktor-client|embarcadero uri client)$/i;

/** An IPv4 or IPv6 address as a number, with its width in bits. */
function addressOf(ip: string): { n: bigint; bits: number } | null {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const parts = v4.slice(1).map(Number);
    return parts.every((p) => p <= 255) ? { n: parts.reduce((n, p) => (n << 8n) | BigInt(p), 0n), bits: 32 } : null;
  }
  if (!/^[\da-f:]+$/i.test(ip)) return null;
  let host: string;
  try {
    host = new URL(`http://[${ip}]/`).hostname;
  } catch {
    return null;
  }
  // the parser writes the address in its short form, in hex groups only
  const [head = '', tail] = host.slice(1, -1).split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];
  return groups.length === 8 ? { n: groups.reduce((n, g) => (n << 16n) | BigInt(parseInt(g, 16)), 0n), bits: 128 } : null;
}

interface Range {
  n: bigint;
  bits: number;
  shift: bigint;
}

/** Addresses and ranges ("192.0.2.0/24"), separated by white space. */
function ranges(list: string): Range[] {
  return list.split(/\s+/).filter(Boolean).map((entry) => {
    const [base = '', length] = entry.split('/');
    const a = addressOf(base);
    if (!a) throw new Error(`not an address: ${entry}`);
    const shift = BigInt(a.bits - (length === undefined ? a.bits : Number(length)));
    return { n: a.n >> shift, bits: a.bits, shift };
  });
}

const within = (ip: string, list: readonly Range[]): boolean => {
  const a = addressOf(ip);
  return a !== null && list.some((r) => r.bits === a.bits && a.n >> r.shift === r.n);
};

/** Feed services whose user agent reports how many people subscribe, with
 *  the addresses their fetchers use where the service publishes them. Null
 *  where it does not. The lists are copies: when a service changes its list,
 *  this code has to change with it. */
const SERVICES: ReadonlyMap<string, readonly Range[] | null> = new Map([
  // https://feedly.com/fetcher.html: the addresses change and are not published
  ['Feedly', null],
  // https://www.newsblur.com/api/ip_addresses/ (80 addresses, read 20-12-2026)
  [
    'NewsBlur',
    ranges(`
      65.108.152.3 2a01:4f9:c010:d20d::1 65.109.136.108 2a01:4f9:c012:b3b3::1 65.108.95.96 2a01:4f9:c012:c1ab::1
      65.21.242.19 2a01:4f9:c012:b011::1 37.27.34.93 2a01:4f9:c012:aa39::1 65.109.226.53 2a01:4f9:c012:58d0::1
      65.21.245.201 2a01:4f9:c010:a493::1 37.27.41.109 2a01:4f9:c012:bb4f::1 65.21.159.12 2a01:4f9:c012:7c1d::1
      37.27.38.151 2a01:4f9:c012:cd1b::1 65.21.243.59 2a01:4f9:c010:e8cd::1 95.217.134.220 2a01:4f9:c012:cd00::1
      37.27.39.61 2a01:4f9:c012:6cbe::1 65.21.108.122 2a01:4f9:c010:bd48::1 65.109.167.100 2a01:4f9:c010:d79b::1
      95.216.192.232 2a01:4f9:c012:a01b::1 37.27.34.15 2a01:4f9:c012:aab1::1 95.216.151.85 2a01:4f9:c011:ad44::1
      95.216.172.128 2a01:4f9:c012:2ba1::1 65.108.84.181 2a01:4f9:c010:b46a::1 95.216.140.106 2a01:4f9:c012:caf9::1
      65.108.255.43 2a01:4f9:c011:87de::1 95.217.183.96 2a01:4f9:c012:a0ee::1 65.21.5.225 2a01:4f9:c012:921f::1
      37.27.5.137 2a01:4f9:c011:b472::1 135.181.87.100 2a01:4f9:c012:ca4a::1 37.27.25.234 2a01:4f9:c012:bd86::1
      65.109.160.252 2a01:4f9:c012:445a::1 135.181.38.107 2a01:4f9:c012:a2d8::1 95.217.18.30 2a01:4f9:c012:94ef::1
      65.109.128.157 2a01:4f9:c012:99b8::1 135.181.97.176 2a01:4f9:c012:9ae1::1 95.217.239.134 2a01:4f9:c012:c4c1::1
      135.181.29.24 2a01:4f9:c012:5b27::1 65.108.223.70 2a01:4f9:c012:c9d7::1 65.21.191.64 2a01:4f9:c010:d957::1
      65.109.237.44 2a01:4f9:c012:4b98::1 65.108.213.117 2a01:4f9:c012:354f::1 95.217.8.234 2a01:4f9:c010:d724::1
      65.21.184.110 2a01:4f9:c012:c066::1`),
  ],
  // https://www.inoreader.com/.well-known/ip_list.txt (11 ranges, read 20-12-2026)
  [
    'Inoreader',
    ranges(`
      92.247.181.0/26 92.247.179.240/28 88.203.186.16/28 84.242.180.248/29 149.28.114.120/32 144.202.49.4/32
      45.76.28.241/32 95.179.169.161/32 108.61.177.123/32 209.250.246.151/32 207.148.89.218/32`),
  ],
  // https://feedbin.com/help/verifying-feed-requests/ checks reverse DNS and
  // names no network; its example address no longer resolves (20-12-2026)
  ['Feedbin', null],
  // no published fetcher addresses
  ['The Old Reader', null],
  ['BazQux', null],
]);

/** The services whose fetchers' addresses are checked. */
const CHECKED: readonly string[] = [...SERVICES].filter(([, addresses]) => addresses !== null).map(([name]) => name);

/** The subscriber count a feed service puts in its user agent: Feedly's
 *  "12 subscribers", NewsBlur's "5 subscribers", Inoreader's "3 subscribers",
 *  Feedbin's "10 subscribers", The Old Reader's "247 subscribers", BazQux's
 *  "3 subscribers". A service that publishes its fetchers' addresses is
 *  believed only from one of them (`ip`, the request's address). Any other
 *  reader counts once, whatever its user agent says. */
export function subscribersOf(ua: string | null, ip = ''): number | null {
  const reader = readerOf(ua);
  if (!SERVICES.has(reader)) return null;
  const addresses = SERVICES.get(reader);
  if (addresses && !within(ip, addresses)) return null;
  // a longer run of digits is no count, and its end is not read as one
  const m = /(?<![\d,])(\d[\d,]{0,12})\s+(?:subscribers?|readers?)\b/i.exec(ua ?? '');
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

/** The name at the start of a user agent or a part of one, up to its
 *  version, its comment or a "key:value" word: "Tiny Tiny RSS" from "Tiny
 *  Tiny RSS/21.05 (https://tt-rss.org/)". Null when it names nothing. */
function nameIn(text: string): string | null {
  const head = text.trim().split(/[/();,|]|\s[-+]|\s+(?=v?\d|\S*[:=])/i, 1)[0] ?? '';
  const name = head.replace(/[^\p{L}\p{N} ._&'-]/gu, '').trim().slice(0, 32).trim();
  return /\p{L}/u.test(name) && name.length > 1 && !/^(?:https?|www)\b/i.test(name) ? name : null;
}

/** The reader's name from a feed request's user agent: "Feedly", or
 *  "Miniflux" from "Mozilla/5.0 (compatible; Miniflux/2.2)". A reader that
 *  adds its name to a browser's user agent is found by it, or by the site
 *  the string links to. A user agent that names no reader is PLAIN_BROWSER
 *  or UNNAMED. */
export function readerOf(ua: string | null): string {
  const text = (ua ?? '').slice(0, MAX_UA).replace(/%20/g, ' ');
  let name: string | null;
  if (/^(?:Mozilla|Opera)\//.test(text)) {
    const compatible = nameIn(/\(compatible;([^()]*)/i.exec(text)?.[1] ?? '');
    name = compatible && !/^(?:MSIE|Konqueror)$/i.test(compatible) ? compatible : null;
    name ??= nameIn(text.replace(/\([^()]*\)/g, ' ').replace(BROWSER_PRODUCTS, ' '));
    name ??= /https?:\/\/(?:www\.)?([a-z\d.-]{4,32})(?=[/:;,)\s]|$)/i.exec(text)?.[1]?.toLowerCase() ?? PLAIN_BROWSER;
  } else {
    name = nameIn(text) ?? UNNAMED;
    if (HTTP_LIBRARY.test(name)) name = UNNAMED;
  }
  return READER_NAMES.find(([pattern]) => pattern.test(name))?.[1] ?? name;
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

/** A lab's or a model family's own page. */
const TOPIC = /^\/(labs|models)\/([^/]{1,60})\/$/;

/** A page's path with its filters in one order, without the search words:
 *  those are the reader's own. Null when it is not one of the site's pages. */
export function pagePath(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw, 'https://x.invalid');
  } catch {
    return null;
  }
  if (url.origin !== 'https://x.invalid') return null;
  const topic = TOPIC.exec(url.pathname);
  if (topic) return (topic[1] === 'labs' ? hasSources(topic[2] ?? '') : FAMILY_BY_ID.has(topic[2] ?? '')) ? url.pathname : null;
  if (!PAGES.has(url.pathname)) return null;
  if (url.pathname !== '/') return url.pathname;
  url.searchParams.delete('q');
  url.searchParams.delete('show');
  return `/${toQuery(parseFilters(url.searchParams))}`.slice(0, 300);
}

/** A feed's address as counted: its filters in one order, without the
 *  search words, as pagePath does for pages. */
export const feedPath = (url: URL): string => `${url.pathname}${toQuery({ ...parseFilters(url.searchParams), q: '' })}`.slice(0, 300);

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

/** What a page's beacon sends: the address and the referrer of a page load
 *  (`p`, `r`), the address after a filter change (`f`), or the id of an
 *  announcement opened (`o`). */
export function parseHit(body: string): Pick<Visit, 'kind' | 'path' | 'referrer'> | null {
  if (body.length > MAX_HIT) return null;
  const params = new URLSearchParams(body);
  const opened = params.get('o');
  if (opened !== null) return /^[a-z\d.-]{1,80}$/.test(opened) ? { kind: 'open', path: opened, referrer: null } : null;
  const filtered = params.get('f');
  const path = pagePath(filtered ?? params.get('p') ?? '');
  // without a filter it is the default view again, or a search
  if (!path || (filtered !== null && !path.includes('?'))) return null;
  return filtered === null ? { kind: 'page', path, referrer: params.get('r') || null } : { kind: 'filter', path, referrer: null };
}

/** Sixteen hex characters of SHA-256 over the secret, the UTC day and the
 *  client's address, then sixteen that also take in the user agent. So the
 *  visitors of one address have codes that start alike. The day rotates both
 *  every 24 hours, so a code cannot be followed across days or turned back
 *  into an address. */
export async function visitorCode(secret: string, day: string, ip: string, ua: string): Promise<string> {
  const half = async (from: string): Promise<string> => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${secret}|${day}|${from}`));
    return [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
  };
  return (await half(clientKey(ip))) + (await half(`${ip}|${ua}`));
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

/** The visitor code of a feed service's count: the hour of the day, the
 *  count and the service, as in "13h 120 Feedly". It names no person, so it
 *  is not hashed, and its spaces tell it from the hashed codes that stored
 *  one row per address and user agent a day before counts were kept by the
 *  hour. */
const countCode = (ts: number, count: number, service: string): string => `${Math.floor((ts % DAY) / 3600)}h ${count} ${service}`;

/** Visits stored in a UTC day at most, all kinds together. */
const MAX_VISITS = 20_000;

/** Whether the visitor ?5 already has a visit of kind ?3 to the path ?4
 *  since midnight, ?9. */
const COUNTED = 'EXISTS (SELECT 1 FROM views WHERE kind = ?3 AND ts >= ?9 AND visitor = ?5 AND path = ?4)';

/** Visits stored since midnight. Row ids only grow, so this is the newest id
 *  less the first one of the day: one lookup for each kind, and no count. */
const STORED =
  '(SELECT coalesce((SELECT max(id) FROM views) - min(first) + 1, 0) FROM (SELECT ' +
  '(SELECT id FROM views WHERE kind = k.column1 AND ts >= ?9 ORDER BY ts LIMIT 1) AS first ' +
  "FROM (VALUES ('page'), ('filter'), ('open'), ('feed')) AS k))";

/** Visitors of one address, or of one IPv6 /64, that count in a UTC day. */
const MAX_VISITORS = 10;

/** Whether the visitor ?5 already counted today, or its address has fewer
 *  than MAX_VISITORS that did. It steps from one code of the address to the
 *  next, so the visits of each are not read. A feed service's code has no
 *  address in it, and is never held back. */
const ROOM =
  '(EXISTS (SELECT 1 FROM views WHERE visitor = ?5) OR (WITH RECURSIVE c (code, n) AS (' +
  "SELECT min(visitor), 1 FROM views WHERE visitor >= substr(?5, 1, 16) AND visitor < substr(?5, 1, 16) || 'g' UNION ALL " +
  "SELECT (SELECT min(visitor) FROM views WHERE visitor > c.code AND visitor < substr(?5, 1, 16) || 'g'), n + 1 " +
  `FROM c WHERE c.code IS NOT NULL AND n < ${MAX_VISITORS}) SELECT count(code) FROM c) < ${MAX_VISITORS})`;

/** Stores a visit unless the same visitor already counted for that path
 *  today, its address has all the visitors it can add, or the day has all the
 *  visits it can hold. A feed service's count is stored once an hour for each
 *  count it reports, whatever address or user agent sends it, so its rows say
 *  in which hours of the day each count was reported. */
export async function record(db: D1Database, secret: string, v: Visit, ip: string, ua: string): Promise<void> {
  const day = isoDay(v.ts);
  const count = v.subscribers ?? null;
  const visitor = count === null ? await visitorCode(secret, day, ip, ua) : countCode(v.ts, count, v.browser);
  const values = [v.ts, day, v.kind, v.path, visitor, v.referrer, v.browser, v.country, Date.parse(`${day}T00:00:00Z`) / 1000];
  const [, full] = await db.batch([
    db
      .prepare(
        'INSERT INTO views (ts, day, kind, path, visitor, referrer, browser, country, subscribers) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?10 ' +
          `WHERE NOT ${COUNTED} AND ${STORED} < ${MAX_VISITS} AND ${ROOM}`,
      )
      .bind(...values, count),
    db.prepare(`SELECT 1 WHERE NOT ${COUNTED} AND ${STORED} >= ${MAX_VISITS}`).bind(...values),
  ]);
  if (full?.results.length) console.warn(JSON.stringify({ visit: `not stored, ${MAX_VISITS} today` }));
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

/** A line for each source that is failing, for the weekly report. */
export const failingSources = (states: Map<string, SourceState>, now: number): string[] => broken(states, now).map(line);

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

export interface Tally {
  name: string;
  n: number;
}

export interface Subscribers {
  /** The UTC day counted. */
  day: string;
  total: number;
  rss: number;
  atom: number;
  /** By reader app or service, largest first. */
  apps: Tally[];
  /** By the filters a feed carries, both formats together, largest first. */
  feeds: Tally[];
  /** Services whose fetchers' addresses are checked that read a feed on the
   *  day with no count from a listed address. Each request then counts as
   *  any other reader does, so the service's figure falls to a few. Its list
   *  has changed, or someone else sent its user agent. */
  moved: string[];
  /** Reads that name no feed reader, which `total` leaves out. */
  unnamed: number;
}

/** What visitors did in the last 30 UTC days, today included. Each figure
 *  counts a visitor once a day, and lists hold the largest first. */
export interface Traffic {
  /** Visitors who opened an announcement on its lab's site. */
  opened: number;
  /** The site each visitor came from, '' when the browser named none. */
  sources: Tally[];
  /** Country codes, '' when unknown. */
  countries: Tally[];
  /** Labs and model families whose page or filter was opened. */
  labs: Tally[];
  models: Tally[];
  announcements: { title: string; lab: string; url: string; n: number }[];
  /** Feed subscribers a week before the day the page counts, or null when no
   *  feed was read that day. */
  subscribersBefore: number | null;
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

/** Each count a feed service reported on each feed from ?1 to ?2 (one UTC
 *  day): `hours`, a bit for each hour of the day it was reported in, and
 *  `hashed`, 1 when a row of it carries a hashed visitor code, stored when a
 *  service's count took one row per address and user agent a day. The
 *  bounds on `ts` let the (kind, ts) index read that day's rows alone. */
const SERVICE_COUNTS =
  "SELECT browser, path, subscribers AS n, sum(DISTINCT 1 << ((ts - ?1) / 3600)) AS hours, max(instr(visitor, ' ') = 0) AS hashed " +
  "FROM views WHERE kind = 'feed' AND ts >= ?1 AND ts < ?2 AND subscribers IS NOT NULL GROUP BY browser, path, subscribers";

/** Readers without a count on each feed from ?1 to ?2, each once. */
const READERS = "SELECT browser, path, count(DISTINCT visitor) AS n FROM views WHERE kind = 'feed' AND ts >= ?1 AND ts < ?2 AND subscribers IS NULL GROUP BY browser, path";

/** Hours of the day in which a service whose addresses are not checked must
 *  report some count on a feed before its counts there are believed. */
const MIN_HOURS = 4;

/** Hours set in a mask of one bit per hour. */
function hoursIn(mask: number): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n += 1;
  return n;
}

interface Figure {
  browser: string;
  path: string;
  n: number;
}

/** The day's figure for each feed service and feed.
 *
 *  A service whose fetchers' addresses are checked sent every count it is
 *  credited with, so its largest count stands.
 *
 *  Anyone can send the count of any other service. Its figure is the count
 *  reported in the most hours, the higher on a tie, and only if the service
 *  reported some count on that feed in at least MIN_HOURS hours of the day;
 *  below that the service counts once on that feed, as any other reader
 *  does. This raises the cost of a forged figure; it does not stop one. On a
 *  feed the service reads, a higher forged count sent in as many hours as
 *  the winning count raises the figure, which is one hour when the real
 *  count changes every hour; a lower one sent in more hours lowers it. On a
 *  filtered feed the service does not read, four requests in four hours set
 *  that feed's figure.
 *
 *  Hashed rows are one per address and user agent, so their hours count
 *  addresses, not polls. A service and feed with any such row keeps its
 *  largest count, the rule those rows were stored under. */
function serviceFigures(rows: readonly Row[]): Figure[] {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${String(r.browser)}\n${String(r.path)}`;
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }
  return [...groups.values()].map((list) => {
    const browser = String(list[0]?.browser);
    const path = String(list[0]?.path);
    const hashed = list.some((r) => Number(r.hashed) === 1);
    if (hashed || SERVICES.get(browser)) return { browser, path, n: list.reduce((n, r) => Math.max(n, Number(r.n)), 0) };
    // the threshold is on every hour with a count, not the winning count's
    if (hoursIn(list.reduce((mask, r) => mask | Number(r.hours), 0)) < MIN_HOURS) return { browser, path, n: 1 };
    let best = { n: 0, hours: -1 };
    for (const r of list) {
      const [n, hours] = [Number(r.n), hoursIn(Number(r.hours))];
      if (hours > best.hours || (hours === best.hours && n > best.n)) best = { n, hours };
    }
    return { browser, path, n: best.n };
  });
}

/** Days the page counts from the visits themselves; older days come from
 *  the daily totals. */
const RECENT_DAYS = 37;

const since = (now: number, days: number): number => Date.parse(`${isoDay(now - days * DAY)}T00:00:00Z`) / 1000;

/** Keeps each complete day's visitor total, then deletes visits older than
 *  400 days. Runs daily, so every day is totalled long before its visits go,
 *  and they go even when the totals fail. */
export async function prune(db: D1Database, now: number): Promise<void> {
  try {
    await db
      .prepare(`INSERT OR REPLACE INTO visitor_days (day, visitors) SELECT day, n FROM (${VISITORS}) WHERE day < ?2`)
      .bind(since(now, RECENT_DAYS), isoDay(now))
      .run();
  } finally {
    await db.prepare('DELETE FROM views WHERE ts < ?1').bind(now - KEEP_DAYS * DAY).run();
  }
}

const sum = (list: readonly { visitors: number }[]): number => list.reduce((n, d) => n + d.visitors, 0);

const ranked = (counts: ReadonlyMap<string, number>): Tally[] => [...counts].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));

/** One day's subscribers, from its SERVICE_COUNTS and READERS rows. */
function subscribersFrom(day: string, services: readonly Row[], readers: readonly Row[]): Subscribers {
  const figures = serviceFigures(services);
  const counted = new Set(figures.map((f) => f.browser));
  // rows stored before a crawler was recognized are left out here
  const others = readers.filter((r) => !FEED_CRAWLER.test(String(r.browser)) && !CRAWLER_NAME.test(String(r.browser)));
  const named = others.filter((r) => !NO_READER.has(String(r.browser)));
  const seen = new Set(named.map((r) => String(r.browser)));
  const apps = new Map<string, number>();
  const feeds = new Map<string, number>();
  let rss = 0;
  let atom = 0;
  for (const r of [...figures, ...named]) {
    const n = Number(r.n);
    const { pathname, searchParams } = new URL(String(r.path), 'https://x.invalid');
    if (pathname === '/atom.xml') atom += n;
    else rss += n;
    apps.set(String(r.browser), (apps.get(String(r.browser)) ?? 0) + n);
    const view = describe(parseFilters(searchParams));
    feeds.set(view, (feeds.get(view) ?? 0) + n);
  }
  return {
    day,
    total: rss + atom,
    rss,
    atom,
    apps: ranked(apps),
    feeds: ranked(feeds),
    moved: CHECKED.filter((name) => seen.has(name) && !counted.has(name)),
    unnamed: others.reduce((n, r) => (NO_READER.has(String(r.browser)) ? n + Number(r.n) : n), 0),
  };
}

/** Visitors and feed subscribers, as the stats page and the digest show
 *  them. A visitor counts once a UTC day; a visitor-day with three page views
 *  inside three seconds is a crawler's and is left out. Subscribers are the
 *  counts feed services report, plus each other reader once, on the last
 *  complete day. A row stored before its crawler was on the list is left out
 *  by the name it was stored under. */
export async function statsData(db: D1Database, now: number): Promise<Stats> {
  const today = isoDay(now);
  const yesterday = isoDay(now - DAY);
  const from = since(now, RECENT_DAYS);
  const [start, end] = [since(now, 1), since(now, 0)];
  const [visits, services, readers, older] = (await db.batch<Row>([
    db.prepare(VISITORS).bind(from),
    db.prepare(SERVICE_COUNTS).bind(start, end),
    db.prepare(READERS).bind(start, end),
    db.prepare('SELECT coalesce(sum(visitors), 0) AS n FROM visitor_days WHERE day < ?1').bind(isoDay(from)),
  ])).map((r) => r.results);
  const byDay = new Map((visits ?? []).map((r) => [String(r.day), Number(r.n)]));
  const span = (back: number, length: number): { day: string; visitors: number }[] =>
    Array.from({ length }, (_, i) => {
      const day = isoDay(now - (back + length - 1 - i) * DAY);
      return { day, visitors: byDay.get(day) ?? 0 };
    });
  const days = span(0, 30);
  return {
    days,
    today: byDay.get(today) ?? 0,
    week: sum(span(1, 7)),
    lastWeek: sum(span(8, 7)),
    month: sum(days),
    allTime: Number(older?.[0]?.n ?? 0) + [...byDay.values()].reduce((a, b) => a + b, 0),
    subscribers: subscribersFrom(yesterday, services ?? [], readers ?? []),
  };
}

/** The most rows trafficData reads, newest first. */
const TRAIL_LIMIT = 50_000;
/** Announcements the stats page lists. */
const TOP_OPENED = 10;

/** Where visitors came from and what they looked for, for the stats page.
 *  It leaves out the visitor-days VISITORS leaves out. */
export async function trafficData(db: D1Database, now: number): Promise<Traffic> {
  const [start, end] = [since(now, 8), since(now, 7)];
  const [trail, services, readers] = (await db.batch<Row>([
    db.prepare(`SELECT day, visitor, ts, kind, path, referrer, country FROM views WHERE kind IN ('page', 'filter', 'open') AND ts >= ?1 ORDER BY ts DESC LIMIT ${TRAIL_LIMIT}`).bind(since(now, 29)),
    db.prepare(SERVICE_COUNTS).bind(start, end),
    db.prepare(READERS).bind(start, end),
  ])).map((r) => r.results);

  const visitors = new Map<string, { pages: Row[]; rest: Row[] }>();
  // oldest first; of two rows in one second, the one that names a site leads
  for (const r of [...(trail ?? [])].sort((a, b) => Number(a.ts) - Number(b.ts) || Number(b.referrer !== null) - Number(a.referrer !== null))) {
    const key = `${String(r.day)}|${String(r.visitor)}`;
    let v = visitors.get(key);
    if (!v) visitors.set(key, (v = { pages: [], rest: [] }));
    (r.kind === 'page' ? v.pages : v.rest).push(r);
  }

  const tallies = { sources: new Map<string, number>(), countries: new Map<string, number>(), labs: new Map<string, number>(), models: new Map<string, number>(), opened: new Map<string, number>() };
  const add = (map: Map<string, number>, names: Iterable<string>): void => {
    for (const name of new Set(names)) map.set(name, (map.get(name) ?? 0) + 1);
  };
  let opened = 0;
  for (const { pages, rest } of visitors.values()) {
    const entry = pages[0];
    if (!entry || pages.some((p, i) => i >= 2 && Number(p.ts) - Number(pages[i - 2]?.ts) <= BURST_SEC)) continue;
    add(tallies.sources, [String(entry.referrer ?? '')]);
    add(tallies.countries, [String(entry.country ?? '')]);
    const views = [...pages, ...rest.filter((r) => r.kind === 'filter')].map((r) => new URL(String(r.path), 'https://x.invalid'));
    const named = (kind: 'labs' | 'models', facet: 'lab' | 'model'): string[] =>
      views.flatMap((u) => (u.pathname === '/' ? parseFilters(u.searchParams)[facet] : TOPIC.exec(u.pathname)?.[1] === kind ? [TOPIC.exec(u.pathname)?.[2] ?? ''] : []));
    add(tallies.labs, named('labs', 'lab'));
    add(tallies.models, named('models', 'model'));
    const ids = rest.filter((r) => r.kind === 'open').map((r) => String(r.path));
    add(tallies.opened, ids);
    if (ids.length > 0) opened += 1;
  }

  const top = ranked(tallies.opened).slice(0, TOP_OPENED);
  const entries = top.length === 0 ? [] : (await db.prepare(`SELECT id, lab, title, url FROM entries WHERE id IN (${top.map((_, i) => `?${i + 1}`).join(', ')})`).bind(...top.map((t) => t.name)).all<Row>()).results;
  const byId = new Map(entries.map((e) => [String(e.id), e]));
  return {
    opened,
    sources: ranked(tallies.sources),
    countries: ranked(tallies.countries),
    labs: ranked(tallies.labs).map(({ name, n }) => ({ name: LAB_BY_ID.get(name)?.name ?? name, n })),
    models: ranked(tallies.models).map(({ name, n }) => ({ name: FAMILY_BY_ID.get(name)?.name ?? name, n })),
    announcements: top.flatMap(({ name, n }) => {
      const e = byId.get(name);
      return e ? [{ title: String(e.title), lab: LAB_BY_ID.get(String(e.lab))?.name ?? String(e.lab), url: String(e.url), n }] : [];
    }),
    subscribersBefore: (services ?? []).length + (readers ?? []).length > 0 ? subscribersFrom(isoDay(start), services ?? [], readers ?? []).total : null,
  };
}

/** The sentence that counts the feed reads left out because they name no
 *  reader. */
export const unnamedNote = (n: number): string => `${fmt(n)} more ${n === 1 ? 'read' : 'reads'} named no feed reader and ${n === 1 ? 'is' : 'are'} not counted.`;

/** The sentence that names the services whose address lists may have changed. */
export const movedNote = (names: readonly string[]): string => {
  const [their, lists] = names.length === 1 ? ['its', 'list'] : ['their', 'lists'];
  return `${new Intl.ListFormat('en-US').format(names)} read the feeds only from addresses that are not on ${their} published ${lists}, so ${their} counts are not used. The ${lists} may have changed.`;
};
