import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atom, feedItems, rss } from '../src/feeds.ts';
import { applyFilters, countOptions, parseFilters, resolve, toQuery, unknownFilter, without } from '../src/filter.ts';
import { LABS, LAB_BY_ID, SOURCES } from '../src/labs.ts';
import { MAX_SHOW, renderChangelog, renderContact, renderFeeds, renderLabs } from '../src/render.ts';

const NOW = Date.UTC(2026, 11, 17) / 1000;
let n = 0;
const entry = (over = {}) => ({
  id: `e${(n += 1)}`, lab: 'openai', source: 'openai-news', url: 'https://openai.com/index/x', title: `Title ${n}`, summary: '',
  published: NOW - n * 3600, hasTime: true, type: 'product', stage: null, weights: null, seen: NOW, ...over,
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
    entry({ id: 'api', source: 'google-api', type: 'model', title: 'Released GPT-7 Astra, our best model', summary: 'A long line of text here', published: NOW - 100, stage: 'ga', weights: 'closed' }),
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
  const view = { entries: [bad], filters: f, origin: 'https://x.test', checked: NOW };
  for (const xml of [rss(view), atom(view)]) {
    assert.ok(!/<script|\u0007|<b>/.test(xml));
    assert.ok(!/&(?!(?:amp|lt|gt|quot|#39);)/.test(xml));
  }
  const html = renderChangelog({ filters: f, matches: [bad], counts: countOptions([bad], f, NOW), show: 40, checked: NOW });
  assert.ok(!html.includes('<script>alert') && !html.includes('value="<b>"'));
  assert.match(html, /\/feed\.xml\?q=%3Cb%3E%22/);
  // every lab renders, the ones without a country or a source included
  assert.match(renderLabs(new Map(), new Map()), /AI9Stars/);
  assert.match(renderFeeds(), /\/atom\.xml\?lab=deepseek/);
  assert.match(renderContact(), /mailto:/);
});

test('a merged announcement keeps the feed id it was first sent with', () => {
  const line = entry({ id: 'line', source: 'google-api', type: 'model', title: 'Released GPT-8 Sol, a new model', published: NOW - 900, seen: NOW - 800 });
  const post = entry({ id: 'post', type: 'model', title: 'Introducing GPT-8 Sol', published: NOW - 600, seen: NOW - 100 });
  const guid = (list) => /<guid[^>]*>([^<]*)/.exec(rss({ entries: resolve(list), filters: filters(), origin: 'https://x.test', checked: NOW }))[1];
  assert.equal(guid([line]), 'line');
  assert.equal(guid([post, line]), 'line');
  assert.equal(resolve([post, line])[0].title, 'Introducing GPT-8 Sol');
});

test('a feed holds 14 days, at least 60 items, and what was found late', () => {
  const daily = Array.from({ length: 100 }, (_, i) => entry({ id: `d${i}`, published: NOW - i * 86400, seen: NOW - i * 86400 }));
  assert.equal(feedItems(daily, NOW).length, 60);
  const busy = Array.from({ length: 200 }, (_, i) => entry({ id: `h${i}`, published: NOW - i * 3600, seen: NOW - i * 3600 }));
  assert.equal(feedItems(busy, NOW).length, 200);
  daily[70] = { ...daily[70], published: NOW - 20 * 86400, seen: NOW - 3600 };
  assert.ok(feedItems(daily, NOW).some((e) => e.id === 'd70'));
  assert.match(atom({ entries: [], filters: filters(), origin: 'https://x.test', checked: NOW }), /<updated>2026-12-17/);
});

test('feeds refuse a facet with no known value', () => {
  const wrong = (q) => unknownFilter(new URLSearchParams(q));
  assert.equal(wrong('lab=xai'), 'lab');
  assert.equal(wrong('lab=OpenAI&country=cn'), null);
  assert.equal(wrong('lab=openai,xai'), null);
  assert.equal(wrong('weights='), null);
  assert.deepEqual(filters('lab=OpenAI').lab, ['openai']);
});

test('a model release whose source does not say has its own choice', () => {
  const list = [entry({ id: 'm', type: 'model' }), entry({ id: 'o', type: 'model', weights: 'open' }), entry({ id: 'p' })];
  assert.deepEqual(applyFilters(list, filters('weights=none'), NOW).map((e) => e.id), ['m']);
  assert.equal(countOptions(list, filters(), NOW).weights.get('none'), 1);
});

test('an upload matches a post that is filed as product news', () => {
  const hub = (title) => entry({ lab: 'mistral', source: 'mistral-hub-mistralai', type: 'model', weights: 'open', title: `${title} weights on Hugging Face`, published: NOW - 3600 });
  const post = (title) => entry({ lab: 'mistral', source: 'mistral-news', title, published: NOW });
  for (const [a, b] of [['Introducing Timestral', 'Timestral 209M'], ['Introducing Shieldstral.', 'Shieldstral 1.0 3B'], ['Introducing Mistral Large 4', 'Mistral Large 4 1T A52B']]) {
    const r = resolve([{ ...post(a), ...(a.includes('Large') ? { type: 'model' } : {}) }, hub(b)]);
    assert.deepEqual(r.map((e) => [e.title, e.type, e.weights]), [[a, 'model', 'open']]);
  }
});

test('search: former names, quotation marks, half a character at the cut', () => {
  const list = [entry({ id: 'g', lab: 'zai', title: 'GLM-9' }), entry({ id: 'c', title: 'Claude Code in the code editor' })];
  assert.deepEqual(applyFilters(list, filters('q=zhipu'), NOW).map((e) => e.id), ['g']);
  assert.deepEqual(applyFilters(list, filters('q=%22claude+code%22'), NOW).map((e) => e.id), ['c']);
  const f = filters(`q=${'a'.repeat(79)}%F0%9F%98%80`);
  assert.ok(atom({ entries: [], filters: f, origin: 'https://x.test', checked: NOW }).isWellFormed());
});

test('the last page says what is left instead of offering more', () => {
  const list = Array.from({ length: MAX_SHOW + 5 }, () => entry());
  const html = renderChangelog({ filters: filters(), matches: list, counts: countOptions(list, filters(), NOW), show: MAX_SHOW, checked: NOW });
  assert.match(html, /5 older announcements are not shown/);
  assert.doesNotMatch(html, /show=/);
});

test('the post stays, not the release note about one part of it', () => {
  const post = entry({ id: 'post', type: 'model', title: 'Introducing GPT-8.2 Astra and Sol', summary: 'Short.', published: NOW });
  const note = entry({ id: 'note', source: 'openai-release-notes', type: 'model', title: 'GPT-8.2 Astra and Sol in ChatGPT Work and Codex', summary: 'A much longer text about where to find it.', published: NOW - 60 });
  assert.deepEqual(resolve([post, note]).map((e) => e.id), ['post']);
  const google = { lab: 'google', type: 'model', published: NOW - 7 * 86400 };
  assert.equal(resolve([entry({ ...google, source: 'google-models', title: 'Introducing Gemini 8 Live', published: NOW }), entry({ ...google, source: 'google-api', title: 'Gemini 8 Live (gemini-8-live)' })]).length, 1);
  const upload = entry({ lab: 'meta', source: 'meta-hub-meta-models', type: 'model', weights: 'open', title: 'Muse Spark Open 816B A42B weights on Hugging Face', published: NOW - 30 * 86400 });
  assert.equal(resolve([entry({ lab: 'meta', source: 'meta-research', type: 'model', title: 'Introducing Muse Spark Open, The Most Capable US Open-Weight Model', published: NOW }), upload]).length, 1);
});

test('an upload with a date in its name matches the update that gives the same date', () => {
  const at = (id, title, published, over = {}) => entry({ id, lab: 'deepseek', source: 'deepseek-updates', type: 'model', weights: 'open', title, published, ...over });
  const upload = at('u', 'DeepSeek V9 Flash 1214 weights on Hugging Face', NOW - 2 * 86400, { source: 'deepseek-hub-deepseek-ai' });
  assert.deepEqual(resolve([at('p', 'DeepSeek-V9-Flash-1214 Update', NOW), upload]).map((e) => e.id), ['p']);
});

test('a release note and a post about the same models are one announcement', () => {
  const pair = (post, note) =>
    resolve([
      entry({ id: 'post', lab: 'openai', source: 'openai-news', type: 'model', title: post, published: NOW - 100 }),
      entry({ id: 'note', lab: 'openai', source: 'openai-release-notes', type: 'model', title: note, published: NOW - 200 }),
    ]).map((e) => e.id);
  assert.deepEqual(pair('Introducing GPT-9 Sol and Luna', 'GPT-9 Sol and GPT-9 Luna'), ['post']);
  assert.deepEqual(pair('GPT-9.6: Frontier intelligence', 'Introducing the GPT-9.6 model family'), ['post']);
  assert.deepEqual(pair('Introducing GPT-9.3 Astra', 'GPT-9.3 Astra in ChatGPT, Codex, and the API'), ['post']);
  assert.deepEqual(pair('Introducing GPT-9 Sol', 'GPT-9 Luna in the API'), ['post', 'note']);
});
