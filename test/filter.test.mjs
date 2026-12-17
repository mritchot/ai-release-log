import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atom, rss } from '../src/feeds.ts';
import { applyFilters, countOptions, parseFilters, resolve, toQuery, without } from '../src/filter.ts';
import { LABS, LAB_BY_ID, SOURCES } from '../src/labs.ts';
import { renderChangelog, renderFeeds, renderLabs } from '../src/render.ts';

const NOW = Date.UTC(2026, 11, 17) / 1000;
let n = 0;
const entry = (over = {}) => ({
  id: `e${(n += 1)}`, lab: 'openai', source: 'openai-news', url: 'https://openai.com/index/x', title: `Title ${n}`, summary: '',
  published: NOW - n * 3600, hasTime: true, type: 'product', stage: null, weights: null, ...over,
});
const filters = (q = '') => parseFilters(new URLSearchParams(q));

test('labs: unique ids, twelve frontier labs, every source belongs to a lab', () => {
  assert.equal(new Set(LABS.map((l) => l.id)).size, LABS.length);
  assert.equal(LABS.filter((l) => l.frontier).length, 12);
  assert.equal(new Set(SOURCES.map((s) => s.id)).size, SOURCES.length);
  for (const s of SOURCES) {
    assert.ok(LAB_BY_ID.has(s.lab), s.id);
    assert.ok(s.url.startsWith('https://'), s.id);
  }
  for (const l of LABS.filter((x) => x.frontier)) assert.ok(SOURCES.some((s) => s.lab === l.id), l.id);
});

test('query string: default is empty, unknown values go, round trip', () => {
  assert.equal(toQuery(filters()), '');
  assert.equal(filters().scope, 'frontier');
  assert.equal(toQuery(filters('weights=open&weights=nope&type=model&lab=zzz&days=8')), '?weights=open&type=model');
  const q = '?scope=all&lab=mistral&weights=open&type=model&stage=ga&country=FR&days=30&q=large+4';
  assert.equal(toQuery(filters(q)), q);
  assert.equal(filters('lab=mistral').scope, 'all');
  assert.equal(toQuery(without(filters('weights=open&type=model'), 'type', 'model')), '?weights=open');
});

test('filters: any value within a group, every group, all search words', () => {
  const list = [
    entry({ id: 'a', type: 'model', weights: 'open', lab: 'deepseek', title: 'DeepSeek V5' }),
    entry({ id: 'b', type: 'model', weights: 'closed', title: 'GPT-7', published: NOW - 40 * 86400 }),
    entry({ id: 'c', lab: 'mistral', type: 'model', weights: 'open' }),
  ];
  const ids = (q) => applyFilters(list, filters(q), NOW).map((e) => e.id).join('');
  assert.equal(ids(''), 'ab');
  assert.equal(ids('scope=all'), 'abc');
  assert.equal(ids('weights=open'), 'a');
  assert.equal(ids('weights=open&weights=closed'), 'ab');
  assert.equal(ids('weights=open&lab=openai'), '');
  assert.equal(ids('days=30'), 'a');
  assert.equal(ids('country=CN'), 'a');
  assert.equal(ids('q=v5+deepseek'), 'a');
  // a group's own choice does not change its counts
  const c = countOptions(list, filters('weights=open'), NOW);
  assert.deepEqual([c.weights.get('open'), c.weights.get('closed'), c.lab.get('openai')], [1, 1, undefined]);
});

test('one announcement from two sources is shown once', () => {
  const r = resolve([
    entry({ id: 'api', source: 'openai-api', type: 'model', title: 'Released GPT-7 Astra, our best model', summary: 'A long line of text here', published: NOW - 100, stage: 'ga', weights: 'closed' }),
    entry({ id: 'post', type: 'model', title: 'Introducing GPT-7 Astra', summary: 'Short', published: NOW - 200 }),
    entry({ id: 'other', type: 'model', title: 'Introducing GPT-7 Sol', published: NOW - 300 }),
    entry({ id: 'late', type: 'model', title: 'GPT-7 Astra', published: NOW - 10 * 86400 }),
  ]);
  assert.deepEqual(r.map((e) => e.id), ['post', 'other', 'late']);
  assert.deepEqual([r[0].stage, r[0].weights], ['ga', 'closed']);
});

test('uploaded weights settle the announcement and do not repeat it', () => {
  const hub = { source: 'minimax-hub-minimaxai', lab: 'minimax', type: 'model', weights: 'open' };
  const r = resolve([
    entry({ id: 'm5', lab: 'minimax', source: 'minimax-models', type: 'model', weights: 'closed', title: 'MiniMax M5', published: NOW }),
    entry({ ...hub, id: 'h5', title: 'MiniMax M5 weights on Hugging Face', published: NOW - 5 * 86400 }),
    entry({ ...hub, id: 'late', title: 'MiniMax H4 weights on Hugging Face', published: NOW - 6 * 86400 }),
    entry({ id: 'h4', lab: 'minimax', source: 'minimax-models', type: 'model', weights: null, title: 'MiniMax H4', published: NOW - 16 * 86400 }),
    entry({ id: 'flash', lab: 'minimax', source: 'minimax-models', type: 'model', weights: 'closed', title: 'MiniMax M5 Flash', published: NOW - 17 * 86400 }),
  ]);
  assert.deepEqual(r.map((e) => `${e.id}:${e.weights}`), ['m5:open', 'late:open', 'h4:open', 'flash:closed']);
});

test('feeds and pages escape what a source sends', () => {
  const bad = entry({ title: '<script>alert(1)</script> & "co"', summary: 'a ]]> b\u0007 <b>', url: 'https://openai.com/?a=1&b="2' });
  const f = filters('q=%3Cb%3E%22');
  for (const xml of [rss([bad], f, 'https://x.test'), atom([bad], f, 'https://x.test')]) {
    assert.ok(!/<script|\u0007|<b>/.test(xml));
    assert.ok(!/&(?!(?:amp|lt|gt|quot|#39);)/.test(xml));
  }
  const html = renderChangelog({ filters: f, matches: [bad], counts: countOptions([bad], f, NOW), show: 40, checked: NOW });
  assert.ok(!html.includes('<script>alert') && !html.includes('value="<b>"'));
  assert.match(html, /\/feed\.xml\?q=%3Cb%3E%22/);
  // every lab renders, the ones without a country or a source included
  assert.match(renderLabs(new Map(), new Map()), /AI9Stars/);
  assert.match(renderFeeds('https://x.test'), /x\.test\/atom\.xml/);
});
