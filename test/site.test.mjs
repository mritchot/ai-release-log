/** The site's routes and the daily run, through the entry module. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { database } from './db.mjs';
import './runtime.mjs';

const { default: worker, Site } = await import('../src/index.ts');
const { FAMILIES, PRODUCTS } = await import('../src/families.ts');
const { SOURCES } = await import('../src/labs.ts');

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
  await worker.scheduled({ cron: '0 1 * * *' }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.equal(sent.length, 2);
  assert.match(sent[0], /Subject: AI Release Log: 1 source stopped working/);
  assert.match(sent[1], /Subject: AI Release Log: week to 2026-12-16/);
  assert.equal(db.rows('SELECT count(*) AS n FROM views')[0].n, 0, 'old visits are pruned');
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(errors.mock.calls[0].arguments[0], 'daily alert');
});
