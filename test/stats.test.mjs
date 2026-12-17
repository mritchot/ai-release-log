/** Visit counts, the alert for broken sources and the weekly report. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pagePath, parseHit, readerOf, record, sourceAlert, weeklyReport } from '../src/stats.ts';
import { database } from './db.mjs';

const NOW = Math.floor(Date.UTC(2026, 11, 17, 1) / 1000);
const DAY = 86400;

test('a page keeps its filters in one order, and never the search words', () => {
  assert.equal(pagePath('/?weights=open&lab=openai&q=my+secret&show=80'), '/?lab=openai&weights=open');
  assert.equal(pagePath('/labs/?x=1'), '/labs/');
  assert.equal(pagePath('/feed.xml'), null);
  assert.equal(pagePath('https://elsewhere.test/'), null);
  assert.equal(parseHit(new URLSearchParams({ p: '/nope/', r: '' }).toString()), null);
  assert.deepEqual(parseHit(new URLSearchParams({ p: '/', r: 'https://news.ycombinator.com/' }).toString()), { path: '/', referrer: 'https://news.ycombinator.com/' });
  assert.equal(readerOf('Feedly/1.0 (+http://www.feedly.com/fetcher.html; 12 subscribers)'), 'Feedly');
  assert.equal(readerOf(null), 'Other');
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
  const mail = await weeklyReport(env.DB, new Map(), NOW, 'https://x.test');
  assert.match(mail.text, /Visits: 2\. Page views: 3\./);
  assert.match(mail.text, /- example\.com: 3/);
  assert.match(mail.text, /Feed readers yesterday: 0\./);
  assert.match(mail.text, /- \/feed\.xml: 1/);
  assert.match(mail.text, /Every source is working\./);
});

test('a source is named in the alert once, the day after it breaks', () => {
  const state = (source, lastOk) => [source, { source, checked: NOW, ok: false, lastOk, error: 'HTTP 403', items: 0, etag: null, lastModified: null }];
  const ok = (source) => [source, { source, checked: NOW, ok: true, lastOk: NOW, error: null, items: 3, etag: null, lastModified: null }];
  assert.equal(sourceAlert(new Map([ok('openai-news'), state('anthropic-news', NOW - 3600)]), NOW, 'https://x.test'), null);
  const mail = sourceAlert(new Map([state('anthropic-news', NOW - DAY - 3600), state('openai-news', NOW - 5 * DAY), state('gone-source', NOW - DAY - 60)]), NOW, 'https://x.test');
  assert.equal(mail.subject, 'AI Lab Releases: 1 source stopped working');
  assert.match(mail.text, /Anthropic, News: HTTP 403\. Last read 2026-12-16\./);
  assert.match(mail.text, /1 other source was already failing/);
  assert.equal(sourceAlert(new Map([state('anthropic-news', NOW - 3 * DAY)]), NOW, 'https://x.test'), null);
});
