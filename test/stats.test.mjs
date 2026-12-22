/** Visit counts, the alert for broken sources and the weekly report. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientKey, feedPath, isFeedCrawler, isHosting, isStaleChrome, pagePath, parseHit, prune, readerOf, readHit, record, sourceAlert, statsData, subscribersOf, trafficData, underLimit } from '../src/stats.ts';
import { weeklyReport } from '../src/digest.ts';
import { LABS } from '../src/labs.ts';
import { countryName } from '../src/util.ts';
import { database } from './db.mjs';

const NOW = Math.floor(Date.UTC(2026, 11, 17, 1) / 1000);
const DAY = 86400;

test('a page or feed keeps its filters in one order, and never the search words', () => {
  assert.equal(pagePath('/?weights=open&lab=openai&q=my+secret&show=80'), '/?lab=openai&weights=open');
  assert.equal(pagePath('/labs/?x=1'), '/labs/');
  assert.equal(pagePath('/feed.xml'), null);
  assert.equal(pagePath('https://elsewhere.test/'), null);
  assert.equal(feedPath(new URL('https://aireleaselog.com/atom.xml?q=my+secret&weights=open&lab=openai')), '/atom.xml?lab=openai&weights=open');
  assert.equal(feedPath(new URL('https://aireleaselog.com/feed.xml?q=my+secret')), '/feed.xml');
  // an address that names every lab is cut, as a page's is
  const labs = `?${LABS.map((l) => `lab=${l.id}`).join('&')}`;
  assert.equal(feedPath(new URL(`https://aireleaselog.com/feed.xml${labs}`)).length, 300);
  assert.equal(pagePath(`/${labs}`).length, 300);
  assert.equal(parseHit(new URLSearchParams({ p: '/nope/', r: '' }).toString()), null);
  assert.deepEqual(parseHit(new URLSearchParams({ p: '/', r: 'https://news.ycombinator.com/' }).toString()), { kind: 'page', path: '/', referrer: 'https://news.ycombinator.com/' });
  // a lab's and a model family's own page count when the site has them
  assert.equal(pagePath('/labs/openai/'), '/labs/openai/');
  assert.equal(pagePath('/models/claude-opus/?x=1'), '/models/claude-opus/');
  for (const path of ['/labs/nope/', '/models/nope/', '/labs/openai', '/labs/openai/x/']) assert.equal(pagePath(path), null, path);
  // a filter chosen without a page load, and an announcement opened
  assert.deepEqual(parseHit(new URLSearchParams({ f: '/?weights=open&lab=openai&q=my+secret' }).toString()), { kind: 'filter', path: '/?lab=openai&weights=open', referrer: null });
  assert.equal(parseHit(new URLSearchParams({ f: '/?q=my+secret' }).toString()), null);
  assert.deepEqual(parseHit(new URLSearchParams({ o: 'openai-1a2b3c' }).toString()), { kind: 'open', path: 'openai-1a2b3c', referrer: null });
  assert.equal(parseHit(new URLSearchParams({ o: 'https://elsewhere.test/' }).toString()), null);
  assert.equal(readerOf('Feedly/1.0 (+http://www.feedly.com/fetcher.html; 12 subscribers)'), 'Feedly');
  assert.equal(readerOf(null), 'Unnamed software');
  assert.equal(readerOf('Mozilla/5.0 (compatible; Miniflux/2.2.6; +https://miniflux.app)'), 'Miniflux');
  assert.equal(readerOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'), 'Web browser');
  assert.equal(readerOf('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Thunderbird/140.0'), 'Thunderbird');
});

test('a feed reader is found by the name it gives, wherever its user agent puts it', () => {
  for (const [ua, name] of [
    ['Tiny Tiny RSS/21.05-326850845 (https://tt-rss.org/)', 'Tiny Tiny RSS'],
    ['Emacs Elfeed 3.4.2', 'Elfeed'],
    ['SpaceCowboys Android RSS Reader / 2.13.5(371)', 'Feeder'],
    ['NewsBlur Feed Fetcher - 12 subscribers - http://www.newsblur.com/site/1/x (Mozilla/5.0)', 'NewsBlur'],
    ['Feedbin feed-id:1373711 - 10 subscribers', 'Feedbin'],
    ['Unread%20RSS/312 CFNetwork/1498 Darwin/23.3.0', 'Unread RSS'],
    ['newsbeuter/2.4 (Linux 3.2.0; i686; http://www.newsbeuter.org/) libcurl/7.22.0', 'newsbeuter'],
    ['rss-parser', 'rss-parser'],
    // after a browser's user agent
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) NetNewsWire', 'NetNewsWire'],
    ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.21 (KHTML, like Gecko) akregator/4.11.5 Safari/537.21', 'Akregator'],
    // only a link to its site
    ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (+https://www.reader.example/fetcher)', 'reader.example'],
    // no name: a script, or a reader that does not say
    ['okhttp/4.12.0', 'Unnamed software'],
    ['node', 'Unnamed software'],
    ['Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 6.1)', 'Web browser'],
  ]) {
    assert.equal(readerOf(ua), name, ua);
    assert.equal(isFeedCrawler(ua), false, ua);
  }
  // Slack's feed app reads for its channels; its link previews do not
  assert.equal(readerOf('Slackbot 1.0 (+https://api.slack.com/robots)'), 'Slack');
  assert.equal(isFeedCrawler('Slackbot 1.0 (+https://api.slack.com/robots)'), false);
  for (const ua of ['Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'Polymarket-Bot/1.0', 'Mozilla/5.0 (compatible; YandoriRSSBot/1.0)']) assert.equal(isFeedCrawler(ua), true, ua);
});

test('a beacon body over 4,096 bytes is refused by its length or as it streams', async () => {
  const post = (body, headers = {}) => new Request('https://aireleaselog.com/hit', { method: 'POST', body, headers, duplex: 'half' });
  assert.equal(await readHit(post('p=%2F&r=')), 'p=%2F&r=');
  assert.equal(await readHit(post('é'.repeat(2048))), 'é'.repeat(2048));
  assert.equal(await readHit(post('x'.repeat(4097))), null);
  assert.equal(await readHit(post('p=%2F', { 'content-length': '5000' })), null);
  let pulled = 0;
  let cancelled = false;
  const endless = new ReadableStream({ pull: (c) => { pulled += 1; c.enqueue(new Uint8Array(1024)); }, cancel: () => { cancelled = true; } });
  assert.equal(await readHit(post(endless)), null);
  assert.ok(cancelled && pulled <= 6, 'an endless body is read no further than the limit');
});

test('a visitor counts once a day for each page, and the report adds them up', async () => {
  const env = database();
  const visit = (path, ts, kind = 'page') => record(env.DB, 'salt', { ts, kind, path, referrer: 'example.com', browser: 'Firefox', country: 'SG' }, '203.0.113.7', 'UA');
  await visit('/', NOW - 3600);
  await visit('/', NOW - 1800);
  await visit('/labs/', NOW - 1800);
  await visit('/', NOW - DAY - 3600);
  await visit('/feed.xml', NOW - 3600, 'feed');
  await visit('/feed.xml', NOW - 60, 'feed');
  assert.equal(env.rows('SELECT count(*) AS n FROM views')[0].n, 4);
  const codes = env.rows("SELECT DISTINCT visitor FROM views WHERE kind = 'page'").map((r) => r.visitor);
  assert.equal(codes.length, 2, 'the code changes with the day');
  // the check for an earlier visit today searches an index, not the day's rows
  const plan = env.rows('EXPLAIN QUERY PLAN SELECT 1 FROM views WHERE kind = ?3 AND ts >= ?9 AND visitor = ?5 AND path = ?4').map((r) => r.detail).join('\n');
  assert.match(plan, /SEARCH views USING COVERING INDEX views_dedup \(visitor=\? AND kind=\? AND path=\? AND ts>\?\)/);
});

test('a visitor stored before a code held the address counts once with the visits after it', async () => {
  const env = database();
  const visit = (kind, path, ts) => record(env.DB, 'salt', { ts, kind, path, referrer: null, browser: 'NetNewsWire', country: null }, '203.0.113.7', 'UA');
  const yesterday = NOW - DAY;
  for (const [kind, path] of [['page', '/'], ['feed', '/feed.xml']]) await visit(kind, path, yesterday);
  env.rows('UPDATE views SET visitor = substr(visitor, 17)');
  for (const [kind, path] of [['page', '/'], ['feed', '/feed.xml'], ['open', 'openai-1a2b3c']]) await visit(kind, path, yesterday + 3600);
  assert.deepEqual(env.rows('SELECT length(visitor) AS n FROM views ORDER BY id').map((r) => r.n), [16, 16, 32, 32, 32]);
  const s = await statsData(env.DB, NOW);
  assert.deepEqual([s.days.at(-2).visitors, s.subscribers.total], [1, 1]);
  assert.equal((await trafficData(env.DB, NOW)).opened, 1);
});

test('one address, or one IPv6 /64, adds ten visitors a day at most, whatever user agents it sends', async () => {
  const env = database();
  const statements = [];
  const DB = { prepare: (sql) => (statements.push(sql), env.DB.prepare(sql)), batch: env.DB.batch };
  const visit = async (ip, ua, more = {}) => {
    const before = env.rows('SELECT count(*) AS n FROM views')[0].n;
    await record(DB, 'salt', { ts: NOW, kind: 'page', path: '/', referrer: null, browser: 'Firefox', country: null, ...more }, ip, ua);
    return env.rows('SELECT count(*) AS n FROM views')[0].n - before;
  };
  for (const address of [() => '203.0.113.7', (i) => `2001:db8:1:2::${i + 1}`]) {
    const stored = [];
    for (let i = 0; i < 15; i += 1) stored.push(await visit(address(i), `UA ${i}`, { kind: i % 2 ? 'feed' : 'page' }));
    assert.deepEqual(stored, Array.from({ length: 15 }, (_, i) => (i < 10 ? 1 : 0)));
  }
  // the ten go on counting on other pages, and an eleventh does not start
  assert.deepEqual([await visit('203.0.113.7', 'UA 4', { path: '/labs/' }), await visit('203.0.113.7', 'UA 11', { path: '/labs/' })], [1, 0]);
  // another address, the next day, and a feed service's count have their own
  assert.equal(await visit('203.0.113.8', 'UA 11'), 1);
  assert.equal(await visit('203.0.113.7', 'UA 11', { ts: NOW + DAY }), 1);
  assert.equal(await visit('203.0.113.7', 'UA 11', { kind: 'feed', browser: 'Feedly', subscribers: 12 }), 1);
  // the codes of an address are stepped through in the index
  const plan = [...new Set(statements)].flatMap((sql) => env.rows(`EXPLAIN QUERY PLAN ${sql}`).map((r) => r.detail)).join('\n');
  assert.match(plan, /SEARCH views USING COVERING INDEX views_dedup \(visitor>\? AND visitor<\?\)/);
  assert.doesNotMatch(plan, /SCAN views/);
});

test('a UTC day stores 20,000 visits of all kinds at most, and each one it refuses is logged', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const env = database();
  // 5,000 visits yesterday and 19,998 today, half of them feed reads
  env.rows(`WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 24998) INSERT INTO views (ts, day, kind, path, visitor, browser)
    SELECT iif(i <= 5000, ${NOW - DAY}, ${NOW - 1800}), 'x', iif(i % 2, 'page', 'feed'), '/', 'v' || i, 'Firefox' FROM n`);
  const statements = [];
  const DB = { prepare: (sql) => (statements.push(sql), env.DB.prepare(sql)), batch: env.DB.batch };
  const visit = async (kind, ip, ts = NOW) => {
    const before = env.rows('SELECT count(*) AS n FROM views')[0].n;
    await record(DB, 'salt', { ts, kind, path: '/', referrer: null, browser: 'Firefox', country: null }, ip, 'UA');
    return env.rows('SELECT count(*) AS n FROM views')[0].n - before;
  };
  assert.deepEqual([await visit('filter', '203.0.113.1'), await visit('feed', '203.0.113.2')], [1, 1]);
  // the day is full: a visit already counted is no refusal, and a new one is
  assert.equal(await visit('feed', '203.0.113.2'), 0);
  assert.equal(warn.mock.callCount(), 0);
  for (const kind of ['page', 'filter', 'open', 'feed']) assert.equal(await visit(kind, '203.0.113.3'), 0, kind);
  assert.deepEqual(warn.mock.calls.map((c) => c.arguments[0]), Array(4).fill('{"visit":"not stored, 20000 today"}'));
  assert.equal(await visit('page', '203.0.113.3', NOW + DAY), 1, 'the next day starts at none');
  // the checks search an index, and read no day of visits
  const plan = [...new Set(statements)].flatMap((sql) => env.rows(`EXPLAIN QUERY PLAN ${sql}`).map((r) => r.detail)).join('\n');
  assert.match(plan, /SEARCH views USING COVERING INDEX views_kind_ts \(kind=\? AND ts>\?\)/);
  assert.doesNotMatch(plan, /SCAN views/);
});

test('the bot checks are ritchot.me\'s, and feeds keep readers while dropping crawlers', () => {
  assert.equal(isHosting('Amazon.com, Inc.'), true);
  assert.equal(isHosting('Cloudflare, Inc.'), false);
  assert.equal(isStaleChrome('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', new Date(NOW * 1000)), true);
  assert.equal(isStaleChrome('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36', new Date(NOW * 1000)), false);
  assert.equal(isFeedCrawler('Feedly/1.0 (+http://www.feedly.com/fetcher.html; 12 subscribers)'), false);
  assert.equal(isFeedCrawler('NetNewsWire (RSS Reader; https://netnewswire.com/)'), false);
  assert.equal(isFeedCrawler('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
  assert.equal(isFeedCrawler('Mozilla/5.0 (compatible; GoogleOther)'), true);
  assert.equal(subscribersOf('Feedly/1.0 (+http://www.feedly.com/fetcher.html; 1,204 subscribers)'), 1204);
  assert.equal(subscribersOf('NetNewsWire (RSS Reader)'), null);
  // NewsBlur and Inoreader publish their fetchers' addresses: believed from those addresses only
  const newsblur = 'NewsBlur Feed Fetcher - 22 subscribers - https://www.newsblur.com/site/1/x (Mozilla/5.0)';
  const inoreader = 'Mozilla/5.0 (compatible; Inoreader/1.0; +https://www.inoreader.com/feed-fetcher; 5 subscribers; )';
  assert.equal(subscribersOf(newsblur, '65.108.152.3'), 22);
  assert.equal(subscribersOf(newsblur, '65.21.184.110'), 22);
  assert.equal(subscribersOf(newsblur, '2a01:4f9:c010:d20d::1'), 22);
  assert.equal(subscribersOf(newsblur, '2A01:04F9:C010:D20D:0:0:0:1'), 22);
  assert.equal(subscribersOf(inoreader, '149.28.114.120'), 5);
  assert.equal(subscribersOf(inoreader, '92.247.181.0'), 5);
  assert.equal(subscribersOf(inoreader, '92.247.181.63'), 5);
  // another machine on the same networks, a malformed address, or none
  for (const ip of ['65.108.152.4', '2a01:4f9:c010:d20d::2', '149.28.114.121', '92.247.181.64', '92.247.180.255', '::ffff:149.28.114.120', '149.28.114.120]', '149.28.114.300', '']) {
    assert.equal(subscribersOf(newsblur, ip), null, ip);
    assert.equal(subscribersOf(inoreader, ip), null, ip);
  }
  assert.equal(subscribersOf(inoreader), null);
  assert.equal(subscribersOf('Feedbin feed-id:1234 - 10 subscribers', '198.51.100.9'), 10);
  assert.equal(subscribersOf('Mozilla/5.0 (compatible; theoldreader.com; support@theoldreader.com; 247 subscribers; feed-id=8296017201c609e1bac0ada4)'), 247);
  // only a known service's count is believed; any other reader counts once
  assert.equal(subscribersOf('Anything/1 (9999999 subscribers)'), null);
  assert.equal(subscribersOf('Mozilla/5.0 (compatible; Fake/1.0; 500 subscribers)'), null);
});

test('a Chrome version passes for ten months after it comes out, and is refused before twelve', () => {
  // stable dates from Chrome's published schedule, chromiumdash.appspot.com/schedule
  for (const [major, date] of [[144, '2026-01-13'], [146, '2026-03-10'], [152, '2026-08-25'], [153, '2026-09-08'], [159, '2026-12-08'], [160, '2027-01-05'], [172, '2027-06-22'], [182, '2027-11-09']]) {
    const ua = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    const after = (months) => {
      const day = new Date(date);
      day.setUTCMonth(day.getUTCMonth() + months);
      return day;
    };
    assert.equal(isStaleChrome(ua, after(10)), false, `${major} at ten months`);
    assert.equal(isStaleChrome(ua, after(12)), true, `${major} at twelve months`);
  }
});

test('a long run of digits in a user agent is no version and no count, and is passed over at once', () => {
  const digits = '1'.repeat(50_000);
  const start = performance.now();
  assert.equal(isStaleChrome(`Mozilla/5.0 Chrome/${digits}`, new Date(NOW * 1000)), false);
  assert.equal(subscribersOf(`Feedly/1.0 ${digits}`), null);
  assert.ok(performance.now() - start < 1000);
  // the end of the run is not read as a count
  assert.equal(subscribersOf(`Feedly/1.0 (${digits}12 subscribers)`), null);
});

test('a country code gets its name, T1 is Tor, and a code of any other form is its own name', () => {
  for (const [code, name] of [['SG', 'Singapore'], ['US', 'United States'], ['KR', 'South Korea'], ['XX', 'XX'], ['T1', 'Tor'], ['', '']]) assert.equal(countryName(code), name, code);
  for (const code of ['A1', '1', 'USA', 'sg', '??', 'constructor']) assert.equal(countryName(code), code);
});

test('the rate limit counts an IPv4 address or an IPv6 /64, and lets everyone through without a binding', async () => {
  assert.equal(clientKey('203.0.113.7'), '203.0.113.7');
  assert.equal(clientKey('2001:0DB8:0001:0002:0003:0004:0005:0006'), '2001:db8:1:2::/64');
  assert.equal(clientKey('2001:db8:1:2::9'), '2001:db8:1:2::/64');
  assert.equal(clientKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(clientKey('::ffff:192.0.2.1'), '0:0:0:0::/64');
  assert.equal(await underLimit(undefined, '203.0.113.7'), true);
  const seen = new Map();
  const limiter = { limit: async ({ key }) => (seen.set(key, (seen.get(key) ?? 0) + 1), { success: seen.get(key) <= 2 }) };
  const results = [];
  for (const ip of ['2001:db8:1:2::1', '2001:db8:1:2::2', '2001:db8:1:2:ffff::3', '2001:db8:1:3::1']) results.push(await underLimit(limiter, ip));
  assert.deepEqual(results, [true, true, false, true]);
});

test('stats: visitors once a day without crawler bursts, subscribers from services and readers', async () => {
  const env = database();
  const today = Date.parse('2026-12-17T00:00:00Z') / 1000;
  const page = (path, ts, ip, ua = 'UA') => record(env.DB, 'salt', { ts, kind: 'page', path, referrer: null, browser: 'Firefox', country: 'SG' }, ip, ua);
  const feed = (path, ts, ip, ua, subscribers = null) => record(env.DB, 'salt', { ts, kind: 'feed', path, referrer: null, browser: readerOf(ua), country: null, subscribers }, ip, ua);
  await page('/', today - DAY + 100, '1');
  await page('/labs/', today - DAY + 200, '1');
  await page('/', today - DAY + 300, '2');
  await page('/', today - 3 * DAY, '3');
  // a crawler: three pages inside three seconds
  await page('/', today - DAY + 500, '9');
  await page('/labs/', today - DAY + 501, '9');
  await page('/feeds/', today - DAY + 502, '9');
  await page('/', today + 60, '4');
  for (let hour = 0; hour < 8; hour++) {
    const n = hour < 4 ? 10 : 12;
    await feed('/feed.xml', today - DAY + hour * 3600 + 10, '5', `Feedly/1.0 (+http://www.feedly.com/fetcher.html; ${n} subscribers)`, n);
  }
  await feed('/atom.xml?lab=openai', today - DAY + 20, '7', 'NetNewsWire (RSS Reader; https://netnewswire.com/)');
  await feed('/atom.xml?lab=openai', today - DAY + 30, '8', 'NetNewsWire (RSS Reader; https://netnewswire.com/)');
  // the last second of the day before, and the first of today
  await feed('/feed.xml', today - DAY - 1, '5', 'Feedly/1.0 (+http://www.feedly.com/fetcher.html; 900 subscribers)', 900);
  await feed('/atom.xml?lab=openai', today, '10', 'NetNewsWire (RSS Reader; https://netnewswire.com/)');
  const s = await statsData(env.DB, NOW);
  assert.equal(s.today, 1);
  assert.equal(s.week, 3);
  assert.equal(s.month, 4);
  assert.equal(s.allTime, 4);
  assert.equal(s.days.length, 30);
  assert.deepEqual(s.days.at(-2), { day: '2026-12-16', visitors: 2 });
  // Feedly reported 10 and 12 in four hours each: the tie goes to the higher count
  assert.deepEqual(s.subscribers, { day: '2026-12-16', total: 14, rss: 12, atom: 2, apps: [{ name: 'Feedly', n: 12 }, { name: 'NetNewsWire', n: 2 }], feeds: [{ name: 'Frontier', n: 12 }, { name: 'OpenAI', n: 2 }], moved: [], unnamed: 0 });
  const mail = await weeklyReport(env.DB, new Map(), NOW, 'https://x.test');
  assert.equal(mail.subject, 'AI Release Log: week to 2026-12-16');
  assert.match(mail.text, /Visitors, 7 days: 3 \(0 the week before\)\nVisitors, 30 days: 4 \(4 all time\)\n/);
  assert.match(mail.text, /Feed subscribers: 14 \(yesterday\)\n/);
  assert.match(mail.text, /- 2026-12-16: 2\n/);
  assert.match(mail.text, /Reader apps\n- Feedly: 12\n- NetNewsWire: 2\n\nSOURCES\n/);
  assert.match(mail.text, /Every source is working\./);
  assert.match(mail.text, /Stats: https:\/\/stats\.x\.test\//);
});

test('yesterday\'s subscribers are compared with those of the day a week before, midnight to midnight', async () => {
  const env = database();
  const read = (ts, ip) => record(env.DB, 'salt', { ts: ts / 1000, kind: 'feed', path: '/feed.xml', referrer: null, browser: 'NetNewsWire', country: null }, ip, 'UA');
  const figure = async () => /Feed subscribers: .+/.exec((await weeklyReport(env.DB, new Map(), NOW, 'https://x.test')).text)?.[0];
  await read(Date.UTC(2026, 11, 16, 12), '1');
  // a second before 9 December, and the first of the 10th
  await read(Date.UTC(2026, 11, 9) - 1000, '2');
  await read(Date.UTC(2026, 11, 10), '3');
  assert.equal(await figure(), 'Feed subscribers: 1 (yesterday)');
  await read(Date.UTC(2026, 11, 9), '4');
  await read(Date.UTC(2026, 11, 10) - 1000, '5');
  assert.equal(await figure(), 'Feed subscribers: 1 (2 a week before)');
});

test('crawlers stored under their own name and reads that name no reader are not subscribers', async () => {
  const env = database();
  const day = Date.parse('2026-12-16T00:00:00Z') / 1000;
  const feed = (path, browser, ip) => record(env.DB, 'salt', { ts: day + 600, kind: 'feed', path, referrer: null, browser, country: 'US' }, ip, browser);
  // stored before GoogleOther was on the crawler list
  await feed('/feed.xml?lab=openai', 'GoogleOther', '1');
  await feed('/atom.xml?lab=openai', 'GoogleOther', '1');
  await feed('/feed.xml', 'Web browser', '2');
  await feed('/atom.xml?lab=meta', 'Web browser', '3');
  await feed('/feed.xml', 'Unnamed software', '5');
  await feed('/feed.xml', 'Polymarket-Bot', '6');
  await feed('/atom.xml', 'NetNewsWire', '4');
  const { subscribers } = await statsData(env.DB, NOW);
  assert.deepEqual(subscribers, { day: '2026-12-16', total: 1, rss: 0, atom: 1, apps: [{ name: 'NetNewsWire', n: 1 }], feeds: [{ name: 'Frontier', n: 1 }], moved: [], unnamed: 3 });
});

test('traffic: each visitor counts once a day under the site they came from, what they looked at and what they opened', async () => {
  const env = database();
  const at = Date.parse('2026-12-16T09:00:00Z') / 1000;
  const visit = (kind, path, ts, ip, referrer = null, country = 'SG') => record(env.DB, 'salt', { ts, kind, path, referrer, browser: 'Firefox', country }, ip, 'UA');
  await env.DB.prepare("INSERT INTO entries (id, lab, source, url, title, published, has_time, type, first_seen) VALUES ('openai-1', 'openai', 'openai-news', 'https://openai.com/x', 'Introducing X', 1, 1, 'model', 1)").bind().run();
  // from a link on Hacker News: the changelog, a lab filter, that lab's page and an announcement
  await visit('page', '/', at, '1', 'news.ycombinator.com');
  await visit('filter', '/?lab=openai&model=claude-opus', at + 10, '1');
  await visit('page', '/labs/openai/', at + 20, '1');
  await visit('open', 'openai-1', at + 30, '1');
  // straight to a model's page, and an announcement that is no longer stored
  await visit('page', '/models/claude-opus/', at, '2', null, null);
  await visit('open', 'gone-1', at + 5, '2');
  // three filters in three seconds are a reader's; three pages are a crawler's
  for (const [i, lab] of ['openai', 'mistral', 'google'].entries()) await visit('filter', `/?lab=${lab}`, at + i, '2');
  for (const [i, path] of ['/', '/labs/', '/feeds/'].entries()) await visit('page', path, at + i, '9', 'spam.test');
  // an announcement opened without a page view belongs to no visitor
  await visit('open', 'openai-1', at, '7');
  const t = await trafficData(env.DB, NOW);
  assert.deepEqual(t, {
    opened: 2,
    sources: [{ name: '', n: 1 }, { name: 'news.ycombinator.com', n: 1 }],
    countries: [{ name: '', n: 1 }, { name: 'SG', n: 1 }],
    labs: [{ name: 'OpenAI', n: 2 }, { name: 'Google', n: 1 }, { name: 'Mistral AI', n: 1 }],
    models: [{ name: 'Claude Opus', n: 2 }],
    announcements: [{ title: 'Introducing X', lab: 'OpenAI', url: 'https://openai.com/x', n: 1 }],
    subscribersBefore: null,
  });
  // the same visitors the headline counts
  assert.equal((await statsData(env.DB, NOW)).month, 2);
});

test('a checked service seen only from unlisted addresses is named, until a listed address reports a count', async () => {
  const env = database();
  const day = Date.parse('2026-12-16T00:00:00Z') / 1000;
  const ua = 'Mozilla/5.0 (compatible; Inoreader/1.0; 40 subscribers; )';
  const feed = (ts, ip) => record(env.DB, 'salt', { ts, kind: 'feed', path: '/feed.xml', referrer: null, browser: readerOf(ua), country: null, subscribers: subscribersOf(ua, ip) }, ip, ua);
  await feed(day + 600, '203.0.113.30');
  await feed(day + 4200, '203.0.113.31');
  let { subscribers } = await statsData(env.DB, NOW);
  assert.deepEqual(subscribers.apps, [{ name: 'Inoreader', n: 2 }]);
  assert.deepEqual(subscribers.moved, ['Inoreader']);
  const mail = await weeklyReport(env.DB, new Map(), NOW, 'https://x.test');
  assert.match(mail.text, /- Inoreader: 2\n\nInoreader read the feeds only from addresses that are not on its published list, so its counts are not used\. The list may have changed\.\n/);
  // one of Inoreader's published addresses
  await feed(day + 7800, '149.28.114.120');
  ({ subscribers } = await statsData(env.DB, NOW));
  assert.deepEqual(subscribers.moved, []);
  assert.equal(subscribers.apps[0].n, 42);
  assert.doesNotMatch((await weeklyReport(env.DB, new Map(), NOW, 'https://x.test')).text, /published list/);
});

test('a source is named in the alert once, the day after it breaks', () => {
  const state = (source, lastOk) => [source, { source, checked: NOW, ok: false, lastOk, error: 'HTTP 403', items: 0, etag: null, lastModified: null }];
  const ok = (source) => [source, { source, checked: NOW, ok: true, lastOk: NOW, error: null, items: 3, etag: null, lastModified: null }];
  assert.equal(sourceAlert(new Map([ok('openai-news'), state('anthropic-news', NOW - 3600)]), NOW, 'https://x.test'), null);
  const mail = sourceAlert(new Map([state('anthropic-news', NOW - DAY - 3600), state('openai-news', NOW - 5 * DAY), state('gone-source', NOW - DAY - 60)]), NOW, 'https://x.test');
  assert.equal(mail.subject, 'AI Release Log: 1 source stopped working');
  assert.match(mail.text, /Anthropic, News: HTTP 403\. Last read 2026-12-16\./);
  assert.match(mail.text, /1 other source was already failing/);
  assert.equal(sourceAlert(new Map([state('anthropic-news', NOW - 3 * DAY)]), NOW, 'https://x.test'), null);
});

test('a source whose run stops before its error is saved still reaches the alert and the report', async () => {
  // marked checked, then cut short: still ok from the last good read, no error
  const stuck = { source: 'anthropic-news', checked: NOW, ok: true, lastOk: NOW - DAY - 3600, error: null, items: 3, etag: null, lastModified: null };
  const states = new Map([['anthropic-news', stuck]]);
  const mail = sourceAlert(states, NOW, 'https://x.test');
  assert.equal(mail.subject, 'AI Release Log: 1 source stopped working');
  assert.match(mail.text, /Anthropic, News: failing\. Last read 2026-12-16\./);
  assert.equal(sourceAlert(new Map([['anthropic-news', { ...stuck, lastOk: NOW - 3600 }]]), NOW, 'https://x.test'), null);
  const report = await weeklyReport(database().DB, states, NOW, 'https://x.test');
  assert.match(report.text, /Failing for more than a day \(1\):\n- Anthropic, News: failing/);
});

test('the stats page stays closed unless Access is configured and its token checks out', async () => {
  const { verifyAccess } = await import('../src/access.ts');
  const request = new Request('https://aireleaselog.com/stats/', { headers: { 'cf-access-jwt-assertion': 'a.b.c' } });
  assert.equal(await verifyAccess(request, {}), false);
  assert.equal(await verifyAccess(request, { ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud' }), false);
  assert.equal(await verifyAccess(new Request('https://aireleaselog.com/stats/'), { DEV: '1' }), true);
});

test('all time keeps counting after old visits are deleted', async () => {
  const env = database();
  const page = (ts, ip) => record(env.DB, 'salt', { ts, kind: 'page', path: '/', referrer: null, browser: 'Firefox', country: null }, ip, 'UA');
  const start = NOW - 500 * DAY;
  // a visitor a day from 500 days ago, each day totalled by the daily run
  for (let d = 0; d < 500; d += 1) {
    await page(start + d * DAY + 3600, `10.0.0.${d % 200}`);
    await prune(env.DB, start + (d + 1) * DAY + 3600);
  }
  await page(NOW - 60, '10.0.1.1');
  assert.ok(env.rows('SELECT count(*) AS n FROM views')[0].n < 410, 'old visits are gone');
  assert.equal((await statsData(env.DB, NOW)).allTime, 501);
});

test('old visits are deleted even when the daily totals cannot be kept, and the failure is still thrown', async () => {
  const env = database();
  const page = (ts) => record(env.DB, 'salt', { ts, kind: 'page', path: '/', referrer: null, browser: 'Firefox', country: null }, '203.0.113.7', 'UA');
  await page(NOW - 401 * DAY);
  await page(NOW - DAY);
  env.rows('DROP TABLE visitor_days');
  await assert.rejects(prune(env.DB, NOW), /no such table: visitor_days/);
  assert.deepEqual(env.rows('SELECT ts FROM views').map((r) => r.ts), [NOW - DAY]);
});
