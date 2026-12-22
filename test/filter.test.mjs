import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify } from '../src/classify.ts';
import { FAMILIES, PRODUCTS, topics } from '../src/families.ts';
import { atom, feedItems, rss } from '../src/feeds.ts';
import { applyFilters, countOptions, countryOptions, labOptions, parseFilters, resolve, topicOptions, toQuery, unknownFilter, without } from '../src/filter.ts';
import { BAR, FRONTIER } from '../src/frontier.ts';
import { LABS, LAB_BY_ID, SOURCES } from '../src/labs.ts';
import { MAX_SHOW, renderChangelog, renderContact, renderFeeds, renderLabs } from '../src/render.ts';

const NOW = Date.UTC(2026, 11, 17) / 1000;
let n = 0;
const entry = (over = {}) => ({
  id: `e${(n += 1)}`, lab: 'openai', source: 'openai-news', url: 'https://openai.com/index/x', title: `Title ${n}`, summary: '',
  published: NOW - n * 3600, hasTime: true, type: 'product', stage: null, weights: null, tags: [], models: [], products: [], kind: null, seen: NOW, ...over,
});
const page = (matches, f, over = {}) => renderChangelog({ filters: f, matches, counts: countOptions(matches, f, NOW), topics: topicOptions(matches, f), show: 40, checked: NOW, ...over });
const filters = (q = '') => parseFilters(new URLSearchParams(q));

test('labs: unique ids, the reviewed frontier labs, every source belongs to a lab', () => {
  assert.equal(new Set(LABS.map((l) => l.id)).size, LABS.length);
  assert.deepEqual(LABS.filter((l) => l.frontier).map((l) => l.id), Object.keys(FRONTIER));
  const scores = Object.values(FRONTIER);
  assert.deepEqual(scores.map((s) => s.score), scores.map((s) => s.score).sort((a, b) => b - a));
  for (const [id, s] of Object.entries(FRONTIER)) assert.ok(s.low < s.score && s.score < s.high && (s.high >= BAR.score || s.missed === 1), id);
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
  assert.equal(filters('lab=cohere').scope, 'all');
  assert.equal(toQuery(without(filters('weights=open&type=model'), 'type', 'model')), '?weights=open');
});

test('filters: any value within a group, every group, all search words', () => {
  const list = [
    entry({ id: 'a', type: 'model', weights: 'open', lab: 'deepseek', title: 'DeepSeek V5' }),
    entry({ id: 'b', type: 'model', weights: 'closed', title: 'GPT-7', published: NOW - 40 * 86400 }),
    entry({ id: 'c', lab: 'cohere', type: 'model', weights: 'open' }),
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

test('every lab and country in the filters has a label', () => {
  for (const scope of ['frontier', 'all']) for (const o of [...labOptions(scope), ...countryOptions(scope)]) assert.ok(o.value && o.label, `${scope} ${JSON.stringify(o)}`);
  assert.deepEqual(countryOptions('frontier').map((o) => o.label), ['China', 'France', 'United States']);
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
  // a title can name a sibling before the model itself
  const both = entry({ id: 'both', lab: 'minimax', source: 'minimax-models', type: 'model', title: 'MiniMax M6 Flash and MiniMax M6', published: NOW });
  const h6 = entry({ ...hub, id: 'h6', title: 'MiniMax M6 weights on Hugging Face', published: NOW - 2 * 86400 });
  assert.deepEqual(resolve([both, h6]).map((e) => `${e.id}:${e.weights}`), ['both:open']);
});

test('feeds and pages escape what a source sends', () => {
  const bad = entry({ title: '<script>alert(1)</script> & "co"', summary: 'a ]]> b\u0007 <b>', url: 'https://openai.com/?a=1&b="2' });
  const f = filters('q=%3Cb%3E%22');
  const view = { entries: [bad], filters: f, origin: 'https://x.test', checked: NOW };
  for (const xml of [rss(view), atom(view)]) {
    assert.ok(!/<script|\u0007|<b>/.test(xml));
    assert.ok(!/&(?!(?:amp|lt|gt|quot|#39);)/.test(xml));
  }
  const html = page([bad], f);
  assert.ok(!html.includes('<script>alert') && !html.includes('value="<b>"'));
  assert.match(html, /\/feed\.xml\?q=%3Cb%3E%22/);
  // every lab renders, the ones without a country or a source included
  assert.match(renderLabs(new Map(), new Map()), /AI9Stars/);
  assert.match(renderFeeds([]), /\/atom\.xml\?lab=deepseek/);
  assert.match(renderContact(), /mailto:/);
});

test('a merged announcement keeps the feed id it was first sent with', () => {
  const line = entry({ id: 'line', source: 'google-api', type: 'model', title: 'Released GPT-8 Sol, a new model', published: NOW - 900, seen: NOW - 800 });
  const post = entry({ id: 'post', type: 'model', title: 'Introducing GPT-8 Sol', published: NOW - 600, seen: NOW - 100 });
  const guid = (list) => /<guid[^>]*>([^<]*)/.exec(rss({ entries: resolve(list), filters: filters(), origin: 'https://x.test', checked: NOW }))[1];
  assert.equal(guid([line]), 'line');
  assert.equal(guid([post, line]), 'line');
  assert.equal(resolve([post, line])[0].title, 'Introducing GPT-8 Sol');
  // a third source, collected between the two, does not take its place
  const note = entry({ id: 'note', source: 'openai-release-notes', type: 'model', title: 'GPT-8 Sol', published: NOW - 1200, seen: NOW - 500 });
  assert.equal(guid([line, note]), 'line');
  assert.equal(guid([post, line, note]), 'line');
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
  assert.equal(wrong('lab=openai,xai'), 'lab');
  assert.equal(wrong('scope=frontier&lab=cohere'), 'lab');
  assert.equal(wrong('lab=openai&show=80'), null);
  assert.equal(wrong('weights='), null);
  assert.equal(wrong('models=claude-opus'), 'models');
  assert.equal(wrong('model=claude-opus&stage=retired&utm_source=x'), null);
  assert.equal(wrong('days=8'), 'days');
  assert.equal(wrong('scope=al'), 'scope');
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

test('uploads under another name and with a stage merge into the post that names them', () => {
  const hub = (title) => entry({ lab: 'mistral', source: 'mistral-hub-mistralai', type: 'model', weights: 'open', stage: 'preview', title: `${title} weights on Hugging Face`, published: NOW - 7 * 3600 });
  const post = entry({ lab: 'mistral', source: 'mistral-news', type: 'model', title: 'Mistral 5. Nano and Flash', published: NOW });
  const r = resolve([post, hub('NemoChonk Nano 95B A7B Preview'), hub('NemoChonk Flash 422B A24B Preview')]);
  assert.deepEqual(r.map((e) => [e.title, e.weights]), [['Mistral 5. Nano and Flash', 'open']]);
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
  const html = page(list, filters(), { show: MAX_SHOW });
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

test('families: unique ids, a known lab, and an id that fits in an address', () => {
  const all = [...FAMILIES, ...PRODUCTS];
  assert.equal(new Set(FAMILIES.map((f) => f.id)).size, FAMILIES.length);
  assert.equal(new Set(PRODUCTS.map((p) => p.id)).size, PRODUCTS.length);
  for (const t of all) {
    assert.ok(LAB_BY_ID.has(t.lab), t.id);
    assert.match(t.id, /^[a-z0-9][a-z0-9.-]*$/);
    assert.ok(!t.pattern.global, t.id);
  }
});

test('an announcement is about the models its labels and title name, then its summary', () => {
  const about = (title, summary = '', tags = [], lab = 'anthropic') => topics({ lab, title, summary, tags });
  assert.deepEqual(about('Claude Opus 5.5', 'Faster than Claude Sonnet 5.').models, ['claude-opus']);
  assert.deepEqual(about('Fast mode on Google Cloud', '', ['claude code', 'model:claude fable']), { models: ['claude-fable'], products: ['claude-code'] });
  assert.deepEqual(about('Longer context', 'Now in Claude Sonnet 5.').models, ['claude-sonnet']);
  assert.deepEqual(about('Grok 4.6 against Claude Opus 5', '', [], 'spacexsi').models, ['grok-4']);
});

test('filter by model and product, with the lab they belong to', () => {
  const list = [
    entry({ id: 'a', lab: 'anthropic', models: ['claude-opus', 'claude-sonnet'], products: ['claude-code'] }),
    entry({ id: 'b', lab: 'anthropic', models: ['claude-sonnet'] }),
    entry({ id: 'c', models: ['gpt-6'], products: ['codex'] }),
    entry({ id: 'd', lab: 'cohere', models: ['rerank'] }),
  ];
  const ids = (q) => applyFilters(list, filters(q), NOW).map((e) => e.id).join('');
  assert.equal(ids('model=claude-sonnet'), 'ab');
  assert.equal(ids('model=claude-opus&model=gpt-6'), 'ac');
  assert.equal(ids('product=claude-code'), 'a');
  assert.equal(filters('model=rerank').scope, 'all');
  assert.deepEqual(filters('scope=frontier&model=rerank&model=gpt-6').model, ['gpt-6']);
  assert.deepEqual(topicOptions(list, filters()).model.map((o) => o.value), ['claude-sonnet', 'claude-opus', 'gpt-6']);
  assert.deepEqual(topicOptions(list, filters('lab=openai')).product.map((o) => o.value), ['codex']);
  assert.match(page(list, filters('lab=openai&model=claude-opus')), /value="claude-opus" checked/);
  assert.match(rss({ entries: list, filters: filters('model=gpt-6'), origin: 'https://x.test', checked: NOW }), /<category>Claude Opus<\/category>/);
});

test('titles match within three days, releases of one model within eight, and a merged entry by its own title and date', () => {
  const at = (days, source, title, type = 'product') => entry({ lab: 'google', source, type, title, published: NOW - days * 86400 });
  const titles = (...list) => resolve(list).map((e) => e.title);
  for (const [days, shown] of [[8, 1], [9, 2]]) assert.equal(titles(at(0, 'google-models', 'Introducing Gemini 9 Live', 'model'), at(days, 'google-api', 'Gemini 9 Live, in preview', 'model')).length, shown, `${days} days`);
  for (const [days, shown] of [[3, 1], [4, 2]]) assert.equal(titles(at(0, 'google-models', 'Harbor: a new app'), at(days, 'google-models', 'Harbor')).length, shown, `${days} days`);
  // the post takes the place of the note, and only the post is near the third
  assert.deepEqual(titles(at(0, 'google-app', 'Harbor'), at(1, 'google-models', 'Pebble'), at(2, 'google-models', 'Introducing Harbor'), at(5, 'google-api', 'Harbor')), ['Pebble', 'Introducing Harbor']);
});

test('only a source of uploads lists uploads', () => {
  const post = entry({ type: 'model', title: 'Introducing Foo 3', published: NOW });
  const upload = (source) => entry({ source, type: 'model', title: 'Foo 3 weights on Hugging Face', published: NOW - 3600 });
  const labels = (source) => resolve([post, upload(source)]).map((e) => [e.title, e.weights]);
  assert.deepEqual(labels('openai-hub'), [['Introducing Foo 3', 'open']]);
  assert.deepEqual(labels('openai-news'), [['Introducing Foo 3', null], ['Foo 3 weights on Hugging Face', null]]);
});

test('two thousand entries of one lab in two days are merged in under a second', () => {
  const list = (f) => Array.from({ length: 2000 }, (_, i) => entry({ lab: 'mistral', source: 'mistral-hub-mistralai', type: 'model', published: NOW, ...f(i, i.toString(36)) })).sort((a, b) => b.published - a.published);
  const hub = ' weights on Hugging Face';
  const lists = {
    'titles that differ': (i, w) => ({ source: 'mistral-news', title: `Introducing Foo ${i}.${i % 9} ${`for ${w} `.repeat(40)}` }),
    'titles in many parts, and upload titles from the same source': (i, w) => ({ source: 'mistral-news', title: i % 2 ? `Foo ${w}${hub}` : `${w}:`.repeat(60) }),
    'posts that all name one upload, and uploads that all have that name': (i, w) => ({ title: i % 2 ? `Foo 3${'!'.repeat(i % 99)}${hub}` : `Foo 3: ${w}` }),
    'uploads of one name, and longer names from another day': (i, w) => ({ title: `Foo${i % 2 ? '!'.repeat(i % 99) : ` ${w}`}${hub}`, published: NOW - (i % 2) * 2 * 86400 }),
  };
  for (const [name, f] of Object.entries(lists)) {
    const entries = list(f);
    const began = performance.now();
    resolve(entries);
    assert.ok(performance.now() - began < 1000, name);
  }
});

test('a merged announcement is about everything its two sources name', () => {
  const [e] = resolve([
    entry({ type: 'model', title: 'Introducing GPT-9 Sol', models: ['gpt-9'], published: NOW }),
    entry({ source: 'openai-release-notes', type: 'model', title: 'GPT-9 Sol', models: ['gpt-9'], products: ['codex'], published: NOW - 60 }),
  ]);
  assert.deepEqual([e.models, e.products], [['gpt-9'], ['codex']]);
});

test('a later merge keeps what an upload or an earlier merge settled', () => {
  const at = (minutes, source, title, over = {}) => entry({ lab: 'meta', source, title, published: NOW - minutes * 60, ...over });
  const upload = at(600, 'meta-hub-meta-models', 'Muse Pebble weights on Hugging Face', { type: 'model', weights: 'open' });
  const labels = (...list) => resolve(list).map((e) => [e.type, e.weights, e.stage, e.products]);
  const post = at(3, 'meta-research', 'Introducing Muse Pebble', { type: 'research', summary: 'The longest text, so this is the post that stays.' });
  assert.deepEqual(labels(at(1, 'meta-newsroom', 'Introducing Muse Pebble'), post, upload), [['model', 'open', null, []]]);
  // two notes that say closed are merged before the post, which the upload names, joins them
  const note = (minutes, source, over) => at(minutes, source, 'Introducing Muse Pebble (Preview)', { type: 'model', weights: 'closed', ...over });
  assert.deepEqual(labels(note(1, 'meta-newsroom', { stage: 'preview' }), note(2, 'meta-engineering', { products: ['muse-app'] }), post, upload), [['model', 'open', 'preview', ['muse-app']]]);
});

test('the kind of a new model: its family, its task, the words, then the lab', () => {
  const kind = (title, summary = '', lab = 'openai', type = 'model') => {
    const e = entry({ lab, title, summary, type });
    return resolve([{ ...e, ...topics(e) }])[0].kind;
  };
  assert.equal(kind('Introducing Veo 5', '', 'google'), 'video');
  assert.equal(kind('Foo 3 weights on Hugging Face', 'Image editing model with downloadable weights. MIT license.', 'mistral'), 'image');
  assert.equal(kind('Scribe 9', '', 'elevenlabs'), 'audio');
  assert.equal(kind('A new robotics foundation model'), 'other');
  assert.equal(kind('Introducing Veo 5', '', 'google', 'product'), null);
});

test('an entry that does not say its kind takes it from the uploads merged into it', () => {
  const hub = (name, task) => entry({ lab: 'meta', source: 'meta-hub-meta-models', type: 'model', weights: 'open', title: `${name} weights on Hugging Face`, summary: `${task} with downloadable weights.`, published: NOW - 3600 });
  const post = (source) => entry({ lab: 'meta', source, title: 'Introducing Muse Pebble', published: NOW });
  const kinds = (...list) => resolve(list).map((e) => [e.title, e.kind]);
  assert.deepEqual(kinds(post('meta-research'), hub('Muse Pebble', 'Image model')), [['Introducing Muse Pebble', 'image']]);
  assert.deepEqual(kinds(post('meta-newsroom'), post('meta-research'), hub('Muse Pebble', 'Image model')), [['Introducing Muse Pebble', 'image']]);
  assert.deepEqual(kinds(hub('Muse Pebble Turbo', 'Image model'), hub('Muse Pebble Base', 'Image model'), hub('Muse Pebble', 'Model')), [['Muse Pebble weights on Hugging Face', 'image']]);
});

test('search treats hyphens and spaces alike, and finds a family by name', () => {
  const list = [entry({ id: 'g', title: 'GPT-6.3 Astra' }), entry({ id: 'h', title: 'Six GPT tips for 2026' })];
  for (const q of ['gpt-6', 'gpt%206.3', 'GPT_6']) assert.deepEqual(applyFilters(list, filters(`q=${q}`), NOW).map((e) => e.id), ['g'], q);
});

test('a launch post and the note that it is available are one announcement', () => {
  const both = (a, b) => resolve([entry({ lab: 'anthropic', source: 'anthropic-articles', title: a, published: NOW }), entry({ lab: 'anthropic', source: 'anthropic-changelog', title: b, published: NOW - 3600 })]).length;
  assert.equal(both('Introducing Claude Harbor', 'Claude Harbor is now available in beta'), 1);
  assert.equal(both('Introducing Claude Harbor', 'Claude Harbor connectors are now available'), 2);
});

test("a launch that is also on the lab's own platform is one new model", () => {
  // newest first, each with the type that the site gives it
  const listed = (...list) => resolve(list.map(([id, title, days]) => {
    const source = SOURCES.find((s) => s.id === id);
    const e = entry({ lab: source.lab, source: id, title, published: NOW - days * 86400 });
    return { ...e, ...classify(e, source) };
  })).map((e) => `${e.type}: ${e.title}`);
  const google = (second, first) => listed(['google-models', second, 0], ['google-models', first, 2]);
  assert.deepEqual(google('Introducing Gemini 5 Flash on Vertex AI', 'Introducing Gemini 5 Flash'), ['model: Introducing Gemini 5 Flash']);
  assert.deepEqual(google('Introducing Gemini Titanium, now available on Vertex AI', 'Introducing Gemini Titanium'), ['model: Introducing Gemini Titanium']);
  assert.deepEqual(google('Introducing Gemini Titanium, generally available on Vertex AI', 'Introducing Gemini Titanium'), ['model: Introducing Gemini Titanium']);
  assert.deepEqual(google('Introducing Gemini 5 Flash (now available on Vertex AI)', 'Introducing Gemini 5 Flash'), ['model: Introducing Gemini 5 Flash']);
  assert.equal(google('Gemini 5 Flash: Fast and cheap, now on Vertex AI', 'Introducing Gemini 5 Flash').length, 1);
  assert.deepEqual(listed(['mistral-news', 'Introducing Mistral Small 5 on Mistral Cloud', 0], ['mistral-hub-mistralai', 'Mistral Small 5 weights on Hugging Face', 40]), ['model: Introducing Mistral Small 5 on Mistral Cloud']);
  // another source's line about the launch is part of it, whichever came first
  const launch = ['cursor-blog', 'Introducing Composer 3 in Cursor'];
  const line = ['cursor-changelog', 'Composer 3 in Cursor'];
  assert.deepEqual(listed([...launch, 0], [...line, 2]), ['model: Introducing Composer 3 in Cursor']);
  assert.deepEqual(listed([...line, 0], [...launch, 2]), ['model: Composer 3 in Cursor']);
  const same = 'Introducing Phi-5 with fast mode in Microsoft Foundry';
  assert.deepEqual(listed(['microsoft-foundry', same, 0], ['microsoft-source', same, 0]), [`model: ${same}`]);
  const three = [['google-models', 'Introducing Gemini 5 Flash'], ['google-models', 'Introducing Gemini 5 Flash on Vertex AI'], ['google-keyword-developers', 'Gemini 5 Flash on Vertex AI']];
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    assert.deepEqual(listed(...order.map((i, days) => [...three[i], days])), ['model: Introducing Gemini 5 Flash'], order.join());
  }
  // where to find the model stays news of its own, of another type
  assert.deepEqual(google('Gemini 5 Flash is now available on Vertex AI', 'Introducing Gemini 5 Flash'), ['api: Gemini 5 Flash is now available on Vertex AI', 'model: Introducing Gemini 5 Flash']);
});

test('variants uploaded on one day are one release that lists them', () => {
  const up = (name, published = NOW) => entry({ lab: 'tencent', source: 'tencent-hub', type: 'model', weights: 'open', title: `${name} weights on Hugging Face`, summary: 'Robotics.', published });
  const r = resolve([up('Heron 1.0 m'), up('Heron 1.0 s'), up('Heron 1.0'), up('Egret 2 Turbo'), up('Egret 2')]);
  assert.deepEqual(r.map((e) => e.title.replace(' weights on Hugging Face', '')), ['Heron 1.0', 'Egret 2 Turbo', 'Egret 2']);
  assert.match(r[0].summary, /Also released: Heron 1\.0 m, Heron 1\.0 s\.$/);
});

test('a search word is found at the start of a word or a number', () => {
  const list = ['Introducing GPT-6 Sol', 'Introducing GPT-5.6 Sol', 'Gemini 3.8 Flash', 'A string of releases', 'Ring 3'].map((title) => entry({ title, published: NOW }));
  const found = (q) => applyFilters(list, parseFilters(new URLSearchParams({ q })), NOW).map((e) => e.title);
  assert.deepEqual(found('gpt 6'), ['Introducing GPT-6 Sol']);
  assert.deepEqual(found('gpt-6'), ['Introducing GPT-6 Sol']);
  assert.deepEqual(found('gemini, flash'), ['Gemini 3.8 Flash']);
  assert.deepEqual(found('ring'), ['Ring 3']);
  assert.deepEqual(found('c++ ('), []);
});

test('a search word given forty times is looked for once', () => {
  // every text is read to its end, where the word is
  const list = Array.from({ length: 2000 }, () => entry({ summary: `${'ba '.repeat(800)}a`, published: NOW }));
  const f = filters(`q=${Array(40).fill('a').join('+')}`);
  const began = performance.now();
  assert.equal(applyFilters(list, f, NOW).length, 2000);
  assert.equal(countOptions(list, f, NOW).lab.get('openai'), 2000);
  assert.ok(performance.now() - began < 1000);
  assert.match(toQuery(f), /^\?q=a(?:\+a){39}$/);
});
