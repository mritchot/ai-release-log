/** The site's routes and the daily run, through the entry module, and the
 *  static files served beside it. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { database } from './db.mjs';
import './runtime.mjs';

const { default: worker, Site } = await import('../src/index.ts');
const { FAMILIES, PRODUCTS } = await import('../src/families.ts');
const { SOURCES } = await import('../src/labs.ts');
const { record, statsData } = await import('../src/stats.ts');
const { weeklyReport } = await import('../src/digest.ts');
const { send } = await import('../src/email.ts');
const { sitemap } = await import('../src/sitemap.ts');

const site = new Site({}, { DB: database().DB, SITE_URL: 'https://aireleaselog.com' });
const get = (path) => site.fetch(new Request(`https://aireleaselog.com${path}`));

test('every followed lab, model family and product resolves through its route', async () => {
  for (const lab of new Set(SOURCES.map((s) => s.lab))) assert.equal((await get(`/labs/${lab}/`)).status, 200, lab);
  for (const family of FAMILIES) assert.equal((await get(`/models/${family.id}/`)).status, 200, family.id);
  // a product has no page; its route is the filter, and an unknown one is refused
  for (const product of PRODUCTS) assert.equal((await get(`/feed.xml?scope=all&product=${product.id}`)).status, 200, product.id);
  assert.equal((await get('/feed.xml?scope=all&product=no-such-product')).status, 400);
  // only an id in the map is answered
  for (const path of ['/models/a.y/', '/models/A.X/', '/models/a%2Ex/', '/models/a.x/x/', '/labs/openai.x/']) assert.equal((await get(path)).status, 404, path);
});

test('the options of each filter are in a group with the filter\'s name', async () => {
  const html = await (await get(`/?scope=all&model=${FAMILIES[0].id}&product=${PRODUCTS[0].id}`)).text();
  const filters = html.slice(html.indexOf('id="facets"'), html.indexOf('class="apply"')).split('<details class="facet"').slice(1);
  const names = filters.map((filter) => {
    const [head, name, options] = filter.split(/<div role="(?:radio)?group" aria-label="(.+?)">/);
    assert.equal(name, /<summary class="caption">([^<]+)/.exec(head)?.[1]);
    assert.doesNotMatch(head + options.split('</div>')[1], /type="(checkbox|radio)"/, name);
    return name;
  });
  assert.deepEqual(names, ['Model weights', 'Lab', 'Model', 'Product', 'Type', 'Kind of model', 'Launch stage', 'Country', 'Date']);
});

test('a lab or model address without its final slash moves to the one with it', async () => {
  for (const path of [...new Set(SOURCES.map((s) => `/labs/${s.lab}`)), ...FAMILIES.map((f) => `/models/${f.id}`)]) {
    const answer = await get(path);
    assert.equal(answer.status, 301, path);
    assert.equal(answer.headers.get('location'), `https://aireleaselog.com${path}/`);
  }
  // an id that is not in the map is not found, without a read of the database
  const { Site: Fresh } = await import('../src/index.ts?ids');
  const alone = new Fresh({}, { DB: { prepare: () => assert.fail('read') }, SITE_URL: 'https://aireleaselog.com' });
  for (const path of ['/labs/nope', '/labs/nope/', '/models/nope', '/models/nope/', '/labs/claude-opus', '/models/openai', '/labs/openai/x']) assert.equal((await alone.fetch(new Request(`https://aireleaselog.com${path}`))).status, 404, path);
});

test('the daily run prunes first, and a failed mail skips nothing after it', async (t) => {
  // a Thursday at 01:00 UTC: the alert, then the weekly report
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17, 1) });
  const errors = t.mock.method(console, 'error', () => {});
  const now = Date.now() / 1000;
  const db = database();
  await db.DB.prepare("INSERT INTO views (ts, day, kind, path, visitor, browser) VALUES (?1, '2025-01-01', 'page', '/', 'v', 'Firefox')").bind(now - 500 * 86400).run();
  await db.DB.prepare("INSERT INTO source_state (source, checked, ok, last_ok, error) VALUES ('anthropic-news', ?1, 0, ?2, 'HTTP 403')").bind(now, now - 86400 - 3600).run();
  const sent = [];
  const EMAIL = {
    send: async (message) => {
      sent.push(message.raw);
      if (sent.length === 1) throw new Error('refused');
    },
  };
  const waits = [];
  const env = { DB: db.DB, EMAIL, SITE_URL: 'https://aireleaselog.com', EMAIL_FROM: 'alerts@aireleaselog.com', ALERT_TO: 'author@x.test' };
  await worker.scheduled({ cron: '0 1 * * *', scheduledTime: Date.now() }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(sent.length, 2);
  assert.match(sent[0], /Subject: AI Release Log: 1 source stopped working/);
  assert.match(sent[1], /Subject: AI Release Log: week to 2026-12-16/);
  // the alert is plain text; the report has a text part and an HTML part
  assert.match(sent[0], /Content-Type: text\/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n/);
  const boundary = /boundary="(.+?)"/.exec(sent[1])?.[1] ?? '';
  const parts = sent[1].split(`--${boundary}`).slice(1, 3).map((part) => Buffer.from(part.split('\r\n\r\n')[1] ?? '', 'base64').toString());
  assert.match(parts[0] ?? '', /Failing for more than a day \(1\):\r\n- Anthropic, News: HTTP 403/);
  assert.match(parts[1] ?? '', /^<!doctype html>[\s\S]+<\/html>$/);
  assert.ok(sent[1].split('\r\n').every((l) => l.length <= 998));
  assert.equal(db.rows('SELECT count(*) AS n FROM views')[0].n, 0, 'old visits are pruned');
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(errors.mock.calls[0].arguments[0], 'daily alert');
});

test('a mail that is not sent is printed with the setting that stopped it', async (t) => {
  const log = t.mock.method(console, 'log', () => {});
  const EMAIL = { send: () => assert.fail('sent') };
  for (const [reason, env] of [['ALERT_TO unset', { EMAIL }], ['EMAIL unset', { ALERT_TO: 'author@x.test' }], ['DEV', { ALERT_TO: 'author@x.test', EMAIL, DEV: '1' }]]) {
    await send({ EMAIL_FROM: 'alerts@aireleaselog.com', ...env }, { subject: 'S', text: 'T' }, new Date(0));
    assert.equal(log.mock.calls.at(-1)?.arguments[0], `mail not sent (${reason}):\nS\n\nT`);
  }
});

test('a source that stops is named in one daily alert, however many seconds late each run starts', async (t) => {
  // Friday to Monday, so no weekly report is sent
  const first = Date.UTC(2026, 11, 18, 1);
  t.mock.timers.enable({ apis: ['Date'], now: first });
  for (const late of [[2, 2, 2, 2], [2, 5, 2, 2], [5, 2, 5, 5]]) {
    const db = database();
    await db.DB.prepare("INSERT INTO source_state (source, checked, ok, last_ok, error) VALUES ('anthropic-news', ?1, 0, ?1, 'HTTP 403')").bind(first / 1000 + 4).run();
    let alerts = 0;
    const EMAIL = { send: async () => { alerts += 1; } };
    const env = { DB: db.DB, EMAIL, SITE_URL: 'https://aireleaselog.com', EMAIL_FROM: 'alerts@aireleaselog.com', ALERT_TO: 'author@x.test' };
    for (const [day, seconds] of late.entries()) {
      const scheduledTime = first + day * 86400000;
      t.mock.timers.setTime(scheduledTime + seconds * 1000);
      const waits = [];
      await worker.scheduled({ cron: '0 1 * * *', scheduledTime }, env, { waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
    }
    assert.equal(alerts, 1, late.join(', '));
  }
});

test('the favicon carries its light colors on the paths, so it draws right where its style is refused', () => {
  const svg = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
  const paths = [...svg.matchAll(/<path ([^>]*)\/>/g)].map((m) => Object.fromEntries([...(m[1] ?? '').matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v])));
  assert.deepEqual(
    paths.map(({ d, ...attributes }) => attributes),
    [
      { class: 'c', fill: '#1e1c19' },
      { class: 'o', fill: 'none', stroke: '#2f5fb3', 'stroke-width': '3' },
    ],
  );
  // the style block holds the dark colors only
  assert.match(/<style>(.*)<\/style>/s.exec(svg)?.[1] ?? '', /^@media\(prefers-color-scheme:dark\)\{\.c\{fill:#e6e2d9\}\.o\{stroke:#78a0f0\}\}$/);
});

test('the sitemap lists the site pages, every followed lab, and each model with an announcement, by the date of the newest', async () => {
  const entry = (day, lab, models = []) => ({ lab, models, published: Date.UTC(2026, 11, day, 12) / 1000 });
  const xml = sitemap([entry(10, 'anthropic', ['claude-opus']), entry(12, 'anthropic', ['claude-opus', 'no-such-model']), entry(14, 'openai'), entry(3, 'anthropic', ['claude-opus'])]);
  const pages = [...xml.matchAll(/<url><loc>https:\/\/aireleaselog\.com(.+?)<\/loc>(?:<lastmod>(.+?)<\/lastmod>)?<\/url>/g)].map(([, path, day]) => [path, day]);
  const labs = [...new Set(SOURCES.map((s) => s.lab))].map((lab) => [`/labs/${lab}/`, { anthropic: '2026-12-12', openai: '2026-12-14' }[lab]]);
  const expected = [['/', '2026-12-14'], ['/labs/', '2026-12-14'], ['/feeds/', '2026-12-14'], ['/contact/', undefined], ...labs, ['/models/claude-opus/', '2026-12-12']];
  assert.deepEqual(pages.sort(), expected.sort());
  const answer = await get('/sitemap.xml');
  assert.deepEqual([answer.status, answer.headers.get('content-type')], [200, 'application/xml; charset=utf-8']);
});

test('static files get the security headers the Worker sends, and so do its redirects', async () => {
  const security = ['content-security-policy', 'permissions-policy', 'referrer-policy', 'x-content-type-options'];
  const sent = (await get('/contact/')).headers;
  const block = /^\/\*\n((?:[ \t]+\S.*\n?)*)/m.exec(readFileSync(new URL('../public/_headers', import.meta.url), 'utf8'))?.[1] ?? '';
  const files = new Map([...block.matchAll(/^[ \t]+([\w-]+):[ \t]*(.*)$/gm)].map(([, name, value]) => [name.toLowerCase(), value.trim()]));
  for (const name of security) assert.equal(files.get(name), sent.get(name), name);
  const www = await worker.fetch(new Request('https://www.aireleaselog.com/labs/?lab=openai'), { SITE_URL: 'https://aireleaselog.com' }, {});
  const slash = await get('/labs');
  const lab = await get('/labs/openai');
  for (const [res, location] of [[www, 'https://aireleaselog.com/labs/?lab=openai'], [slash, 'https://aireleaselog.com/labs/'], [lab, 'https://aireleaselog.com/labs/openai/']]) {
    assert.equal(res.status, 301);
    assert.equal(res.headers.get('location'), location);
    for (const name of security) assert.equal(res.headers.get(name), sent.get(name), `${location} ${name}`);
  }
});

/** A request through the entry module, with the work it leaves for later
 *  done before the answer is returned. */
async function call(request, env) {
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p), exports: {} };
  ctx.exports.Site = new Site(ctx, env);
  const answer = await worker.fetch(request, env, ctx);
  await Promise.all(waits);
  return answer;
}
const SITE_URL = 'https://aireleaselog.com';
const limiter = (success) => ({ limit: async () => ({ success }) });
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const beacon = (body, headers = {}) =>
  new Request(`${SITE_URL}/hit`, { method: 'POST', body, duplex: 'half', headers: { 'user-agent': BROWSER, 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': '203.0.113.7', ...headers } });
const feed = (path) => new Request(`${SITE_URL}${path}`, { headers: { 'user-agent': 'NetNewsWire (RSS Reader; https://netnewswire.com/)', 'cf-connecting-ip': '203.0.113.8' } });

test('over the rate limit a beacon still answers 204 and a feed is still served in full, and neither is counted', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17, 1) });
  const db = database();
  const env = (success) => ({ DB: db.DB, SITE_URL, VISITOR_SALT: 'salt', HIT_LIMIT: limiter(success), FEED_LIMIT: limiter(success) });
  const views = () => db.rows('SELECT kind FROM views ORDER BY kind').map((r) => r.kind);
  assert.equal((await call(beacon('p=%2F&r='), env(false))).status, 204);
  const over = await call(feed('/feed.xml'), env(false));
  assert.deepEqual(views(), []);
  // under the limit the same requests are counted, and the feed is the same
  assert.equal((await call(beacon('p=%2F&r='), env(true))).status, 204);
  const under = await call(feed('/feed.xml'), env(true));
  assert.deepEqual(views(), ['feed', 'page']);
  assert.equal(over.status, 200);
  assert.equal(over.headers.get('content-type'), under.headers.get('content-type'));
  assert.equal(await over.text(), await under.text());
});

test('over the render limit an address with a query string answers 429 and is not counted; one without never asks', async (t) => {
  const db = database();
  const asked = [];
  const env = (limit) => ({ DB: db.DB, SITE_URL, VISITOR_SALT: 'salt', RENDER_LIMIT: { limit: async ({ key }) => (asked.push(key), limit()) } });
  const under = env(() => ({ success: true }));
  const over = env(() => ({ success: false }));
  const views = () => db.rows('SELECT count(*) AS n FROM views')[0].n;
  const refused = await call(feed('/feed.xml?lab=openai'), over);
  assert.deepEqual([refused.status, refused.headers.get('retry-after'), refused.headers.get('cache-control'), await refused.text()], [429, '60', 'no-store', 'Too many requests']);
  assert.equal((await call(new Request(`${SITE_URL}/?q=x`, { method: 'HEAD' }), over)).status, 429);
  assert.deepEqual(asked, ['203.0.113.8', '']);
  assert.equal(views(), 0);
  for (const path of ['/', '/feed.xml', '/labs/openai/', '/nope']) assert.notEqual((await call(feed(path), over)).status, 429, path);
  assert.deepEqual([asked.length, views()], [2, 1]);
  // under the limit it is answered and counted, and so it is when the limiter fails
  assert.equal((await call(feed('/feed.xml?lab=openai'), under)).status, 200);
  t.mock.method(console, 'error', () => {});
  assert.equal((await call(feed('/atom.xml?lab=openai'), env(() => { throw new Error('no limiter'); }))).status, 200);
  assert.deepEqual([asked.length, views()], [4, 3]);
});

test('a beacon and a feed request are read to 512 characters of their user agent', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17, 1) });
  const db = database();
  const env = { DB: db.DB, SITE_URL, VISITOR_SALT: 'salt' };
  const long = BROWSER.padEnd(512, 'x');
  for (const ua of [long, `${long}1`, `${long}2`]) {
    await call(beacon('p=%2F&r=', { 'user-agent': ua }), env);
    await call(service(ua, '203.0.113.7'), env);
  }
  assert.deepEqual(db.rows('SELECT kind, count(*) AS n FROM views GROUP BY kind ORDER BY kind').map((r) => [r.kind, r.n]), [['feed', 1], ['page', 1]]);
});

test('a beacon that is forged, or from a crawler or a hosting network, answers 204 and is not counted', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17, 1) });
  const db = database();
  const env = { DB: db.DB, SITE_URL, VISITOR_SALT: 'salt' };
  const chrome = (version) => `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 Safari/537.36`;
  const firefox = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0';
  /** Visits stored after a beacon with these headers; null leaves one out. */
  const after = async (headers, asOrganization = 'Singtel Fibre Broadband') => {
    const request = beacon('p=%2F&r=');
    for (const [name, value] of Object.entries(headers)) {
      if (value === null) request.headers.delete(name);
      else request.headers.set(name, value);
    }
    Object.defineProperty(request, 'cf', { value: { asOrganization } });
    assert.equal((await call(request, env)).status, 204);
    return db.rows('SELECT count(*) AS n FROM views')[0].n;
  };
  for (const [name, headers, network] of [
    ['a post from another site', { 'sec-fetch-site': 'cross-site' }],
    ['a post from another host of this site', { 'sec-fetch-site': 'same-site' }],
    ['the origin of another site', { origin: 'https://elsewhere.test' }],
    ['the same, from a browser that does not send where a post comes from', { origin: 'https://elsewhere.test', 'sec-fetch-site': null }],
    ['Chrome without the header it always sends', { 'user-agent': chrome(157), 'sec-fetch-site': null }],
    ['Firefox without it', { 'user-agent': firefox, 'sec-fetch-site': null }],
    ['a crawler', { 'user-agent': 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)' }],
    ['no user agent', { 'user-agent': null }],
    ['headless Chrome, by its hints', { 'user-agent': chrome(157), 'sec-ch-ua': '"HeadlessChrome";v="157", "Chromium";v="157"' }],
    ['a pinned old Chrome', { 'user-agent': chrome(120) }],
    ['a hosting network', {}, 'Amazon.com, Inc.'],
  ]) assert.equal(await after(headers, network), 0, name);
  // the same browsers count when nothing is wrong
  for (const [i, headers] of [{ origin: SITE_URL }, { 'user-agent': chrome(157), 'sec-ch-ua': '"Google Chrome";v="157", "Chromium";v="157"' }, { 'user-agent': firefox }].entries()) assert.equal(await after(headers), i + 1);
  // and so does an older Safari, which does not send where a post comes from
  assert.equal(await after({ 'user-agent': BROWSER.replace('18.0', '16.3'), 'sec-fetch-site': null }), 4);
});

test('a beacon body over 4,096 bytes answers 413 and is not counted, by its length or as it streams', async () => {
  const db = database();
  const env = { DB: db.DB, SITE_URL, VISITOR_SALT: 'salt' };
  const views = () => db.rows('SELECT count(*) AS n FROM views')[0].n;
  // a body that would count if only its first 4,096 bytes were read
  const big = `p=%2F&r=&x=${'a'.repeat(5000)}`;
  assert.equal((await call(beacon(big, { 'content-length': String(big.length) }), env)).status, 413);
  const streamed = beacon(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(big)), c.close()) }));
  assert.equal(streamed.headers.get('content-length'), null);
  assert.equal((await call(streamed, env)).status, 413);
  assert.equal(views(), 0);
  assert.equal((await call(beacon('p=%2F&r='), env)).status, 204);
  assert.equal(views(), 1);
});

test('the stats page lists sources, labs, models and announcements, escaped, without inline style or script', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 16, 6) });
  const db = database();
  const env = { DB: db.DB, SITE_URL, DEV: '1' };
  const page = async () => (await call(new Request('https://stats.aireleaselog.com/'), env)).text();
  assert.equal([...(await page()).matchAll(/None yet/g)].length, 7);
  await db.DB.prepare("INSERT INTO entries (id, lab, source, url, title, published, has_time, type, first_seen) VALUES ('openai-1', 'openai', 'openai-news', 'https://openai.com/x', '<b>X</b>', 1, 1, 'model', 1)").bind().run();
  const ts = Date.UTC(2026, 11, 16, 5) / 1000;
  for (const [kind, path, referrer] of [['page', '/labs/openai/', '<i>ref</i>'], ['open', 'openai-1', null]]) await record(db.DB, 'salt', { ts, kind, path, referrer, browser: 'Firefox', country: 'SG' }, '1', 'UA');
  const html = await page();
  assert.match(html, /<dt>Opened an announcement<\/dt><dd>100% /);
  assert.match(html, /<span>&lt;i&gt;ref&lt;\/i&gt;<\/span><span>1<\/span>/);
  assert.match(html, /<span>Singapore<\/span><span>1<\/span>/);
  assert.match(html, /<a href="https:\/\/openai\.com\/x"[^>]*>&lt;b&gt;X&lt;\/b&gt;<\/a> <span class="by">OpenAI<\/span>/);
  assert.doesNotMatch(html, /<b>X|<i>ref|\sstyle=|<style/);
});

test('a visit over Tor is listed as Tor on the stats page and in the weekly mail', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17, 1) });
  const db = database();
  const now = Date.now() / 1000;
  await record(db.DB, 'salt', { ts: now - 86400, kind: 'page', path: '/', referrer: null, browser: 'Firefox', country: 'T1' }, '1', 'UA');
  const page = await call(new Request('https://stats.aireleaselog.com/'), { DB: db.DB, SITE_URL, DEV: '1' });
  assert.match(await page.text(), /<span>Tor<\/span><span>1<\/span>/);
  const mail = await weeklyReport(db.DB, new Map(), now, SITE_URL);
  assert.match(mail.html, />Tor</);
  assert.match(mail.text, /\bTor\b/);
});

test('the stats page sets the own-visit cookie only behind Access, and a request that carries it is not counted', async () => {
  const db = database();
  const env = { DB: db.DB, SITE_URL, VISITOR_SALT: 'salt' };
  const stats = (extra) => call(new Request('https://stats.aireleaselog.com/'), { ...env, ...extra });
  assert.equal((await stats({})).headers.get('set-cookie'), null);
  assert.equal((await stats({ DEV: '1' })).headers.get('set-cookie'), 'own_visit=1; Domain=aireleaselog.com; Path=/; Max-Age=34560000; Secure; HttpOnly; SameSite=Lax');
  const count = () => db.rows('SELECT count(*) AS n FROM views')[0].n;
  const own = (request) => {
    request.headers.set('cookie', 'a=b; own_visit=1');
    return request;
  };
  assert.equal((await call(own(beacon('p=%2F&r=')), env)).status, 204);
  assert.equal((await call(own(feed('/feed.xml')), env)).status, 200);
  assert.equal(count(), 0);
  // no reader is sent the cookie
  const answer = await call(beacon('p=%2F&r='), env);
  assert.equal(answer.headers.get('set-cookie'), null);
  await call(feed('/feed.xml'), env);
  assert.equal(count(), 2);
});

test('the weekly mail shows the stats page\'s figures and lists in the same order, escaped, in both parts', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17, 1) });
  const db = database();
  const now = Date.now() / 1000;
  await db.DB.prepare("INSERT INTO entries (id, lab, source, url, title, published, has_time, type, first_seen) VALUES ('openai-1', 'openai', 'openai-news', 'https://openai.com/x?a=1&b=2', 'Introducing <X>', 1, 1, 'model', 1)").run();
  // eight sources, so a list has rows past the first six
  for (let i = 0; i < 8; i++) {
    const visit = (kind, path, referrer = null) => record(db.DB, 'salt', { ts: now - 86400 + i, kind, path, referrer, browser: 'Firefox', country: 'SG' }, `${i}`, 'UA');
    await visit('page', '/models/claude-opus/', `site${i}.test`);
    if (i < 2) await visit('open', 'openai-1');
  }
  await record(db.DB, 'salt', { ts: now - 86400, kind: 'feed', path: '/feed.xml', referrer: null, browser: '<b>Reader</b>', country: null }, '9', 'UA');
  const page = await (await call(new Request('https://stats.aireleaselog.com/'), { DB: db.DB, SITE_URL, DEV: '1' })).text();
  const mail = await weeklyReport(db.DB, new Map(), now, SITE_URL);
  const plain = (html) => html.replace(/<style>[\s\S]*?<\/style>|<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');
  const words = ['Lists cover the last 30 days, and feed lists cover yesterday.', 'Visitors, 7 days', '8', '0 the week before', 'Visitors, 30 days', 'Opened an announcement', '25%', 'Where they come from', 'Sources', 'site0.test', 'site5.test', '2 more', 'Countries', 'Singapore', 'What they look for', 'Labs', 'Models', 'Claude Opus', 'Announcements opened', 'Introducing <X>', 'OpenAI', 'Feed subscribers', 'Feeds followed', 'Frontier', 'Reader apps', '<b>Reader</b>'];
  for (const [name, text] of [['page', plain(page.slice(page.indexOf('<main')))], ['html', plain(mail.html.slice(mail.html.indexOf('<body')))], ['text', mail.text.replace(/\s+/g, ' ')]]) {
    let at = 0;
    for (const word of words) {
      // the text part sets its headings in capitals
      at = text.toLowerCase().indexOf(word.toLowerCase(), at);
      assert.notEqual(at, -1, `${name}: ${word}`);
    }
  }
  assert.match(mail.html, /href="https:\/\/openai\.com\/x\?a=1&amp;b=2"/);
  assert.doesNotMatch(mail.html, /<b>|<X>/);
  // the page folds the rest; the mail names how many there are
  assert.doesNotMatch(mail.html + mail.text, /site6\.test/);
});

test('the page and the weekly mail count the rows of a long list the same way', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17, 1) });
  const db = database();
  const now = Date.now() / 1000;
  for (let i = 0; i < 107; i++) await record(db.DB, 'salt', { ts: now - 86400, kind: 'page', path: '/', referrer: `site${i}.test`, browser: 'Firefox', country: 'SG' }, `10.0.0.${i}`, 'UA');
  const page = await (await call(new Request('https://stats.aireleaselog.com/'), { DB: db.DB, SITE_URL, DEV: '1' })).text();
  const mail = await weeklyReport(db.DB, new Map(), now, SITE_URL);
  assert.equal(page.match(/>site\d+\.test</g).length, 100);
  for (const text of [page, mail.html, mail.text]) assert.deepEqual(text.match(/\d+ more/g), ['94 more']);
});

test('the chart\'s peak is 0 when nobody came', async () => {
  const db = database();
  const page = await (await call(new Request('https://stats.aireleaselog.com/'), { DB: db.DB, SITE_URL, DEV: '1' })).text();
  const mail = await weeklyReport(db.DB, new Map(), Date.now() / 1000, SITE_URL);
  assert.match(page, /, at most 0"/);
  for (const html of [page, mail.html]) assert.match(html, /Visitors per day, peak 0</);
});

test('an announcement counts as opened only when the site lists it', async () => {
  const db = database();
  const env = { DB: db.DB, SITE_URL, VISITOR_SALT: 'salt' };
  await db.DB.prepare("INSERT INTO entries (id, lab, source, url, title, published, has_time, type, first_seen) VALUES ('openai-1', 'openai', 'openai-news', 'https://openai.com/x', 'X', 1, 1, 'model', 1)").bind().run();
  for (const body of ['o=openai-1', 'o=openai-2', 'f=%2F%3Flab%3Dopenai']) assert.equal((await call(beacon(body), env)).status, 204);
  assert.deepEqual(db.rows('SELECT kind, path FROM views ORDER BY id'), [{ kind: 'open', path: 'openai-1' }, { kind: 'filter', path: '/?lab=openai' }]);
});

/** A feed request from a service that reports a count, from address `ip`. */
const service = (ua, ip, path = '/feed.xml') => new Request(`${SITE_URL}${path}`, { headers: { 'user-agent': ua, 'cf-connecting-ip': ip } });
const INOREADER = (n) => `Mozilla/5.0 (compatible; Inoreader/1.0; +https://www.inoreader.com/feed-fetcher; ${n} subscribers; )`;
const FEEDLY = (n) => `Feedly/1.0 (+http://www.feedly.com/fetcher.html; ${n} subscribers)`;
const FEEDBIN = (n) => `Feedbin feed-id:1234 - ${n} subscribers`;
const OLD_READER = (n) => `Mozilla/5.0 (compatible; theoldreader.com; ${n} subscribers; feed-id=1)`;

test('a service with published addresses is counted from one of them; the same user agent from another machine on its network is a plain read', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 16, 6) });
  const db = database();
  const env = { DB: db.DB, SITE_URL, VISITOR_SALT: 'salt' };
  // Inoreader lists 149.28.114.120 alone; .121 is a rented machine on the same network
  await call(service(INOREADER(40), '149.28.114.120'), env);
  await call(service(INOREADER(1), '149.28.114.121'), env);
  assert.deepEqual(db.rows("SELECT browser, subscribers FROM views WHERE kind = 'feed' ORDER BY id"), [
    { browser: 'Inoreader', subscribers: 40 },
    { browser: 'Inoreader', subscribers: null },
  ]);
  const { subscribers } = await statsData(db.DB, Date.UTC(2026, 11, 17, 1) / 1000);
  // the request from elsewhere counts once, as any reader does
  assert.deepEqual(subscribers.apps, [{ name: 'Inoreader', n: 41 }]);
});

/** A day of feed requests on 16 December, read as the stats page reads it
 *  the next morning. `at(hour)` moves the clock. */
const feedDay = (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 16) });
  const db = database();
  const env = { DB: db.DB, SITE_URL, VISITOR_SALT: 'salt' };
  return {
    db,
    env,
    at: (hour) => t.mock.timers.setTime(Date.UTC(2026, 11, 16, hour, 30)),
    figure: async () => (await statsData(db.DB, Date.UTC(2026, 11, 17, 1) / 1000)).subscribers.apps,
    page: async () => {
      t.mock.timers.setTime(Date.UTC(2026, 11, 17, 1));
      const answer = await call(new Request('https://stats.aireleaselog.com/'), { ...env, DEV: '1' });
      assert.equal(answer.status, 200);
      return answer.text();
    },
  };
};

test('forged counts sent in an hour or two do not move the figure of a service that reports all day', async (t) => {
  const { db, env, at, figure } = feedDay(t);
  // Feedly publishes no addresses, so its count is believed from anywhere;
  // here it reports 120 every hour from one address
  for (let hour = 0; hour < 24; hour++) {
    at(hour);
    await call(service(FEEDLY(120), '203.0.113.30'), env);
    await call(service(FEEDLY(120), '203.0.113.30'), env);
  }
  // one forged low count from elsewhere
  at(5);
  await call(service(FEEDLY(1), '198.51.100.7'), env);
  // two forged high counts from one address, in user agents that differ
  at(9);
  await call(service(FEEDLY(99999), '198.51.100.8'), env);
  await call(service(`${FEEDLY(99999)} x`, '198.51.100.8'), env);
  // each count is stored once an hour
  assert.deepEqual(db.rows("SELECT subscribers, count(*) AS n FROM views WHERE kind = 'feed' GROUP BY subscribers ORDER BY subscribers"), [
    { subscribers: 1, n: 1 },
    { subscribers: 120, n: 24 },
    { subscribers: 99999, n: 1 },
  ]);
  assert.deepEqual(await figure(), [{ name: 'Feedly', n: 120 }]);
});

test('a service that polls all day keeps a real figure when its count changes at noon, or every three hours', async (t) => {
  const { env, at, figure } = feedDay(t);
  for (let hour = 0; hour < 24; hour++) {
    at(hour);
    // 40 until noon, then 41: every count is Inoreader's own, so the largest stands
    await call(service(INOREADER(hour < 12 ? 40 : 41), '149.28.114.120'), env);
    // the same for Feedly: twelve hours each, and the tie goes to the higher
    await call(service(FEEDLY(hour < 12 ? 40 : 41), '203.0.113.30'), env);
    // one more subscriber every three hours: no count is reported in four
    // hours, but the service reports some count in all 24
    await call(service(FEEDLY(100 + Math.floor(hour / 3)), '203.0.113.30', '/atom.xml'), env);
  }
  assert.deepEqual(await figure(), [{ name: 'Feedly', n: 148 }, { name: 'Inoreader', n: 41 }]);
});

test('on a tie of hours the higher count stands, so a lower forged count must be sent in more hours than the real one', async (t) => {
  const { env, at, figure } = feedDay(t);
  // Feedly reads this feed in four hours; a lower count is forged in the same four
  for (let hour = 20; hour < 24; hour++) {
    at(hour);
    await call(service(FEEDLY(12), '203.0.113.30', '/atom.xml'), env);
    await call(service(FEEDLY(3), '198.51.100.9', '/atom.xml'), env);
  }
  assert.deepEqual(await figure(), [{ name: 'Feedly', n: 12 }]);
  at(19);
  await call(service(FEEDLY(3), '198.51.100.9', '/atom.xml'), env);
  assert.deepEqual(await figure(), [{ name: 'Feedly', n: 3 }]);
});

test('a count from a service without published addresses, on a feed it does not read, is believed only once sent in four hours', async (t) => {
  const { env, at, figure } = feedDay(t);
  for (let hour = 0; hour < 24; hour++) {
    at(hour);
    await call(service(FEEDLY(120), '203.0.113.30'), env);
  }
  // one forged count each on filtered feeds the services do not read
  at(9);
  await call(service(FEEDLY(9_999_999), '198.51.100.8', '/atom.xml?lab=openai'), env);
  await call(service(FEEDBIN(777_777), '198.51.100.10', '/feed.xml?type=model'), env);
  await call(service(OLD_READER(888_888), '198.51.100.10', '/feed.xml?type=research'), env);
  // each counts once, as any reader does
  assert.deepEqual(await figure(), [{ name: 'Feedly', n: 121 }, { name: 'Feedbin', n: 1 }, { name: 'The Old Reader', n: 1 }]);
  // three hours are not enough; the fourth is
  for (const hour of [10, 11]) {
    at(hour);
    await call(service(FEEDLY(9_999_999), '198.51.100.8', '/atom.xml?lab=openai'), env);
  }
  assert.deepEqual(await figure(), [{ name: 'Feedly', n: 121 }, { name: 'Feedbin', n: 1 }, { name: 'The Old Reader', n: 1 }]);
  at(12);
  await call(service(FEEDLY(9_999_999), '198.51.100.8', '/atom.xml?lab=openai'), env);
  assert.deepEqual(await figure(), [{ name: 'Feedly', n: 10_000_119 }, { name: 'Feedbin', n: 1 }, { name: 'The Old Reader', n: 1 }]);
});

test('a reader that holds the answer gets 304, and `Site` is always asked for the full one', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17, 1) });
  const asked = t.mock.method(Site.prototype, 'fetch');
  const env = { DB: database().DB, SITE_URL };
  const ask = (path, tag) => call(new Request(`${SITE_URL}${path}`, { headers: tag ? { 'if-none-match': tag } : {} }), env);
  const full = await ask('/feed.xml');
  const [etag, body] = [full.headers.get('etag'), await full.text()];
  assert.match(etag, /^W\/"\w+"$/);
  const strong = etag.slice(2);
  for (const tag of [etag, strong, `"other", ${etag}`, `W/"other",${strong}, "more"`, '*']) {
    const answer = await ask('/feed.xml', tag);
    assert.deepEqual([answer.status, await answer.text(), answer.headers.get('etag'), answer.headers.get('cache-control')], [304, '', etag, full.headers.get('cache-control')], tag);
  }
  for (const tag of ['"other"', 'W/"other", "more"']) {
    const answer = await ask('/feed.xml', tag);
    assert.deepEqual([answer.status, await answer.text()], [200, body], tag);
  }
  // a page that does not exist stays a 404
  assert.equal((await ask('/nope', '*')).status, 404);
  // the cache in front of `Site` stores full answers only
  for (const { arguments: [request] } of asked.mock.calls) assert.equal(request.headers.get('if-none-match'), null);
});

test('the last copy stands in when the database fails, and the next read that works replaces it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17, 1) });
  const warned = t.mock.method(console, 'warn', () => {});
  // an entry module of its own, so that no copy from another test is held
  const { Site: Fresh } = await import('../src/index.ts?copy');
  const db = database();
  let down = true;
  const DB = { prepare: (sql) => { if (down) throw new Error('no database'); return db.DB.prepare(sql); } };
  const add = (id, title) => db.DB.prepare("INSERT INTO entries (id, lab, source, url, title, published, has_time, type, first_seen) VALUES (?1, 'openai', 'openai-news', ?2, ?3, 1, 1, 'model', 1)").bind(id, `https://openai.com/${id}`, title).run();
  const titles = async () => [...(await (await new Fresh({}, { DB, SITE_URL }).fetch(new Request(SITE_URL))).text()).matchAll(/<h3 class="title"><a[^>]*>(.*?)</g)].map((m) => m[1]);
  await add('a', 'First');
  // with no copy yet, the failure goes out
  await assert.rejects(titles(), /no database/);
  down = false;
  assert.deepEqual(await titles(), ['First']);
  // the copy is reread after a minute
  await add('b', 'Second');
  down = true;
  t.mock.timers.tick(61_000);
  assert.deepEqual(await titles(), ['First']);
  assert.deepEqual(warned.mock.calls.map((c) => c.arguments), [['{"load":"no database"}']]);
  down = false;
  assert.deepEqual((await titles()).sort(), ['First', 'Second']);
});

test('a feed read with search words is counted under its filters alone', async () => {
  const db = database();
  const answer = await call(feed('/atom.xml?q=secret+words&lab=openai&weights=open'), { DB: db.DB, SITE_URL, VISITOR_SALT: 'salt' });
  assert.equal(answer.status, 200);
  assert.deepEqual(db.rows('SELECT path FROM views').map((r) => r.path), ['/atom.xml?lab=openai&weights=open']);
});
