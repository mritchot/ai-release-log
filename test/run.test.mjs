/** Whole collection runs, against the real schema and made-up responses. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { database } from './db.mjs';
import { collectAll, RUN_SIZE } from '../src/collect.ts';
import { SOURCES } from '../src/sources.ts';

console.log = () => {};
console.warn = () => {};
const NOW = Math.floor(Date.UTC(2026, 11, 17) / 1000);


/** Answers the addresses given, and 404 for every other source. */
function serve(pages) {
  globalThis.fetch = async (url) => {
    const page = pages[url];
    if (page instanceof Error) throw page;
    return page === undefined ? new Response('', { status: 404 }) : new Response(typeof page === 'string' ? page : JSON.stringify(page));
  };
}

const HUB = SOURCES.find((s) => s.id === 'inclusionai-hub').url;
const upload = (name, day) => ({ id: `inclusionAI/${name}`, createdAt: `2026-${day}T00:00:00.000Z`, pipeline_tag: 'text-generation', tags: [] });

test('a release keeps its row when its first upload leaves the list', async () => {
  const env = database();
  serve({ [HUB]: [upload('Ling-9-flash', '12-01'), upload('Ling-9-flash-FP8', '12-03')] });
  await collectAll(env, NOW, Infinity);
  serve({ [HUB]: [upload('Ling-9-flash-FP8', '12-03'), upload('Ring-9-mini', '12-17')] });
  await collectAll(env, NOW + 900, Infinity);
  assert.deepEqual(env.rows('SELECT title, published FROM entries ORDER BY published'), [
    { title: 'Ling 9 flash weights on Hugging Face', published: Date.UTC(2026, 11, 1) / 1000 },
    { title: 'Ring 9 mini weights on Hugging Face', published: NOW + 900 },
  ]);
});

test('a new size of a known model appears, though its repository is older than the last check', async () => {
  const env = database();
  serve({ [HUB]: [upload('Ling-9-35B', '11-20')] });
  await collectAll(env, NOW, Infinity);
  serve({ [HUB]: [upload('Ling-9-400B-FP8', '12-16'), upload('Ling-9-35B', '11-20')] });
  await collectAll(env, NOW + 3600, Infinity);
  assert.deepEqual(env.rows('SELECT title, published FROM entries ORDER BY published'), [
    { title: 'Ling 9 35B weights on Hugging Face', published: Date.UTC(2026, 10, 20) / 1000 },
    { title: 'Ling 9 400B weights on Hugging Face', published: NOW + 3600 },
  ]);
});

test('two new sizes appear at once, though a release on the list has the name they share', async () => {
  const env = database();
  const first = [upload('Ling-9-70B', '11-20'), upload('Ling-9-35B', '11-20')];
  serve({ [HUB]: first });
  await collectAll(env, NOW, Infinity);
  serve({ [HUB]: [upload('Ling-9-400B', '12-16'), upload('Ling-9-2B', '12-16'), ...first] });
  await collectAll(env, NOW + 3600, Infinity);
  assert.deepEqual(env.rows('SELECT title, url, published FROM entries ORDER BY published'), [
    { title: 'Ling 9 weights on Hugging Face', url: 'https://huggingface.co/inclusionAI/Ling-9-70B', published: Date.UTC(2026, 10, 20) / 1000 },
    { title: 'Ling 9 weights on Hugging Face', url: 'https://huggingface.co/inclusionAI/Ling-9-2B', published: NOW + 3600 },
  ]);
});

test('the rest of a release stays out when its first uploads leave the list, however late they went public', async () => {
  const env = database();
  const ring = upload('Ring-9-mini', '12-10');
  const lists = [[ring], [ring, upload('Ling-9-70B', '12-03'), upload('Ling-9-35B', '12-01')], [ring, upload('Ling-9-70B', '12-03')], [upload('Ling-9-35B-GGUF', '12-16'), ring]];
  for (const [i, list] of lists.entries()) {
    serve({ [HUB]: list });
    await collectAll(env, NOW + i * 3600, Infinity);
  }
  assert.deepEqual(env.rows('SELECT title, published FROM entries ORDER BY published'), [
    { title: 'Ring 9 mini weights on Hugging Face', published: Date.UTC(2026, 11, 10) / 1000 },
    { title: 'Ling 9 weights on Hugging Face', published: NOW + 3600 },
  ]);
});

test('a model that a lab later puts on its other account is not new again', async () => {
  const env = database();
  const list = (org) => SOURCES.find((s) => s.page === `https://huggingface.co/${org}`).url;
  const on = (org, name, day) => ({ ...upload(name, day), id: `${org}/${name}` });
  const rover = on('Kling-Keye-Official', 'VideoRover', '12-16');
  serve({ [list('Kling-Keye')]: [on('Kling-Keye', 'Keye-VL-8B-Preview', '11-23')], [list('Kling-Keye-Official')]: [rover] });
  await collectAll(env, NOW, Infinity);
  serve({ [list('Kling-Keye')]: [on('Kling-Keye', 'VideoRover', '12-30'), on('Kling-Keye', 'VideoRover-2', '12-30')], [list('Kling-Keye-Official')]: [rover] });
  await collectAll(env, NOW + 14 * 86400, Infinity);
  assert.deepEqual(env.rows('SELECT url FROM entries ORDER BY published').map((r) => r.url), ['https://huggingface.co/Kling-Keye-Official/VideoRover', 'https://huggingface.co/Kling-Keye/VideoRover-2']);
});

test('two changelog lines of one day that start alike are both kept, and a row under an older key stays', async () => {
  const env = database();
  const LOG = SOURCES.find((s) => s.id === 'google-api').url;
  const line = (name) => `* Released gemini-3.5-flash-preview-native-audio-${name}, a model for live audio.\n`;
  const read = async (hours, ...names) => {
    serve({ [LOG]: `## December 16, 2026\n\n${names.map(line).join('')}` });
    await collectAll(env, NOW + hours * 3600, Infinity);
    return env.rows('SELECT id, title FROM entries ORDER BY first_seen, title').map((r) => `${r.id === 'google-old' ? 'old ' : ''}${/audio-(\w+)/.exec(r.title)[1]}`);
  };
  assert.deepEqual(await read(0, 'dialog'), ['dialog']);
  env.rows("UPDATE entries SET id = 'google-old'");
  assert.deepEqual(await read(1, 'thinking', 'dialog'), ['old dialog', 'thinking']);
  assert.deepEqual(await read(2, 'dialog', 'thinking'), ['old dialog', 'thinking']);
});

test('a release links to its main repository, also after that leaves the list', async () => {
  const env = database();
  const lists = [['Ling-9-flash-FP8'], ['Ling-9-flash', 'Ling-9-flash-FP8'], ['Ling-9-flash-GGUF', 'Ling-9-flash'], ['Ling-9-flash-GGUF']];
  const links = [];
  for (const [i, names] of lists.entries()) {
    serve({ [HUB]: names.map((name) => upload(name, '12-16')) });
    await collectAll(env, NOW + i * 3600, Infinity);
    links.push(...env.rows('SELECT url FROM entries').map((r) => r.url.split('/').pop()));
  }
  assert.deepEqual(links, ['Ling-9-flash-FP8', 'Ling-9-flash', 'Ling-9-flash', 'Ling-9-flash']);
});

/** A feed whose entries have a day or a month as the title. */
const dated = (entries) => `<rss>${entries.map(([label, day, title]) => `<item><title>${label}</title><link>/a</link><pubDate>${day} Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<h2>${title}</h2><p>Text.</p>]]></description></item>`).join('')}</rss>`;

test('a reworded title keeps its row in a changelog dated by when an entry was first seen', async () => {
  const env = database();
  const read = async (day, entries) => {
    serve({ 'https://docs.poolside.ai/release-notes/models/rss.xml': dated(entries) });
    await collectAll(env, NOW + (day - 17) * 86400, Infinity);
    return env.rows('SELECT title, published FROM entries ORDER BY published, title').map((r) => `${r.title}: ${new Date(r.published * 1000).getUTCDate()}`);
  };
  const m2 = ['December 1, 2026', 1, 'Laguna M.2 is now available in the API'];
  await read(7, [['December 1, 2026', 1, 'Laguna M.2 is available in the API']]);
  assert.deepEqual(await read(8, [m2]), ['Laguna M.2 is now available in the API: 1']);
  // one entry is older than the day it was first seen; the other is under a
  // month, and the feed gives it the day of its last edit
  await read(9, [['December 2026', 9, 'Laguna S.3 is here'], ['December 3, 2026', 3, 'Laguna XS.3 is open'], m2]);
  const rest = [['December 2026', 16, 'Laguna S.3 is here in preview'], ['December 3, 2026', 3, 'Laguna XS.3 is now open'], m2];
  assert.deepEqual(await read(16, rest), ['Laguna M.2 is now available in the API: 1', 'Laguna XS.3 is now open: 8', 'Laguna S.3 is here in preview: 9']);
  assert.match(env.rows("SELECT url FROM entries WHERE title LIKE 'Laguna S.3%'")[0].url, /#:~:text=.*in%20preview$/);
  // a title used before is a new entry when both are listed
  assert.equal((await read(17, [['December 17, 2026', 17, m2[2]], ...rest])).length, 4);
});

test('a reworded line of the Gemma changelog keeps its row', async () => {
  const env = database();
  for (const [i, size] of ['E4B parameter size', 'E4B and 26B parameter sizes'].entries()) {
    serve({ [SOURCES.find((s) => s.id === 'google-gemma').url]: `## December 16, 2026\n\n- Release of [CellGemma](cellgemma.md) in ${size}.\n` });
    await collectAll(env, NOW + i * 3600, Infinity);
  }
  assert.deepEqual(env.rows('SELECT title FROM entries'), [{ title: 'CellGemma in E4B and 26B parameter sizes' }]);
});

test('Shanghai Innovation Institute: an article keeps its row when its topic, and so its address, changes', async () => {
  const env = database();
  const list = SOURCES.find((s) => s.id === 'shanghai-innovation-institute-news').url;
  const card = (topic) => `<div class="xn-card" data-img="/a.png"><div class="xn-title"><a href='/2026/1214/c${topic}a1475/page.htm' target='_blank' title='DModel 发布'>DModel 发布</a></div><div class="xn-meta"><span class="xn-date">2026.12.11</span><a class="xn-detail" href="/2026/1214/c${topic}a1475/page.htm" target="_blank">查看详情</a></div></div>`;
  const read = async (hours, topic) => {
    serve({ [list]: card(topic) });
    await collectAll(env, NOW + hours * 3600, Infinity);
    return env.rows('SELECT id, url, published FROM entries');
  };
  const row = (id, topic) => [{ id, url: `https://www.sii.edu.cn/2026/1214/c${topic}a1475/page.htm`, published: Date.UTC(2026, 11, 11) / 1000 }];
  const [{ id }] = await read(0, 114);
  assert.deepEqual(await read(1, 110), row(id, 110));
  // a row stored before the articles had keys
  env.rows("UPDATE entries SET id = 'sii-old'");
  assert.deepEqual(await read(2, 114), row('sii-old', 114));
});

const feed = (items) => `<rss>${items.map(([title, url, tag]) => `<item><title>${title}</title><link>${url}</link><pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate>${tag ? `<category>${tag}</category>` : ''}</item>`).join('')}</rss>`;
const OPENAI = 'https://openai.com/news/rss.xml';

test('a list whose items all stop passing is reported, and others go on', async () => {
  const env = database();
  const state = () => env.rows("SELECT ok, error, last_ok FROM source_state WHERE source = 'openai-news'")[0];
  serve({ [OPENAI]: feed([['Introducing GPT-9', 'https://openai.com/index/gpt-9', 'Product']]) });
  await collectAll(env, NOW, Infinity);
  assert.deepEqual(state(), { ok: 1, error: null, last_ok: NOW });
  serve({ [OPENAI]: feed([['Introducing GPT-9', 'https://elsewhere.example/gpt-9', 'Product']]), [HUB]: [upload('Ling-9-flash', '12-16')] });
  await collectAll(env, NOW + 900, Infinity);
  assert.deepEqual(state(), { ok: 0, error: 'no announcement passed the checks', last_ok: NOW });
  assert.equal(env.rows("SELECT count(*) AS n FROM entries WHERE source LIKE 'inclusionai%'")[0].n, 1);
});

test('a page that fails once is read again for its summary and date', async () => {
  const env = database();
  const post = 'https://deepmind.google/blog/gemini-9/';
  const list = { 'https://deepmind.google/blog/rss.xml': feed([['Introducing Gemini 9', post]]) };
  serve({ ...list, [post]: new Error('reset') });
  await collectAll(env, NOW, Infinity);
  serve({ ...list, [post]: '<meta property="og:description" content="Our model."><script>{"datePublished":"2026-12-12T09:00:00Z"}</script>' });
  await collectAll(env, NOW + 900, Infinity);
  assert.deepEqual(env.rows('SELECT summary, published FROM entries'), [{ summary: 'Our model.', published: Date.UTC(2026, 11, 12, 9) / 1000 }]);
});

test('Mistral: the docs index gives the release notes, and the text copy of each gives its summary', async () => {
  const env = database();
  const at = 'https://docs.mistral.ai/resources/release-notes';
  serve({
    'https://docs.mistral.ai/llms.txt': `- [Release notes](/resources/release-notes.md): The latest updates.
  - [Foo 9](/resources/release-notes/2026-12-16-foo-9.md): 2026-12-16 · What's new · Major release, Models
  - [Bar [beta]](/resources/release-notes/bar.md): 2026-12-15
  - [Baz](/resources/release-notes/2026-11-05-baz.md)
`,
    [`${at}/2026-12-16-foo-9.md`]: "# Foo 9\n\nSource: /resources/release-notes/2026-12-16-foo-9\n\n> 2026-12-16 · What's new · Models\n\n*Public Preview · Open Weights*\n\n**Foo 9** (`foo-9`) is out. See the\n[model page](/models/foo-9).\n\n## Key capabilities\n\n- Fast.\n",
    [`${at}/bar.md`]: '# Bar\n\n> 2026-12-15\n\n## What’s new\n\n- A list.\n\nBar is here.',
    [`${at}/2026-11-05-baz.md`]: '<!DOCTYPE html><title>Docs</title><p>All our documentation</p>',
    [`${at}/2026-12-16-foo-9`]: '<p>',
    [`${at}/bar`]: '<p>',
    [`${at}/2026-11-05-baz`]: '<p>',
  });
  await collectAll(env, NOW, Infinity);
  assert.deepEqual(env.rows('SELECT title, url, published, summary, tags FROM entries ORDER BY published DESC'), [
    { title: 'Foo 9', url: `${at}/2026-12-16-foo-9`, published: Date.UTC(2026, 11, 16) / 1000, summary: 'Foo 9 (foo-9) is out. See the model page.', tags: '["what\'s new","major release","models"]' },
    { title: 'Bar [beta]', url: `${at}/bar`, published: Date.UTC(2026, 11, 15) / 1000, summary: 'Bar is here.', tags: '[]' },
    { title: 'Baz', url: `${at}/2026-11-05-baz`, published: Date.UTC(2026, 10, 5) / 1000, summary: '', tags: '[]' },
  ]);
});

test('Mistral: a note links to its text copy until its page is up, and a draft waits for its page', async () => {
  const env = database();
  const at = 'https://docs.mistral.ai/resources/release-notes';
  const pages = {
    'https://docs.mistral.ai/llms.txt': '- [Foo 9](/resources/release-notes/foo-9.md): 2026-12-16\n- [Bar](/resources/release-notes/bar.md): 2026-12-15\n',
    [`${at}/foo-9.md`]: '# Foo 9\n\nFoo is out.',
    [`${at}/bar.md`]: '# Bar\n\n*Bar [TBD: name]*\n\nBar is out.',
  };
  const rows = () => env.rows('SELECT url, summary FROM entries ORDER BY published DESC');
  serve(pages);
  await collectAll(env, NOW, Infinity);
  await collectAll(env, NOW + 900, Infinity);
  assert.deepEqual(rows(), [{ url: `${at}/foo-9.md`, summary: 'Foo is out.' }]);
  serve({ ...pages, [`${at}/foo-9`]: '<p>', [`${at}/bar`]: '<p>' });
  await collectAll(env, NOW + 1800, Infinity);
  assert.deepEqual(rows(), [{ url: `${at}/foo-9`, summary: 'Foo is out.' }, { url: `${at}/bar`, summary: 'Bar is out.' }]);
});

test('an announcement keeps its tags when its source stops giving them', async () => {
  const env = database();
  const url = 'https://openai.com/index/gpt-9';
  for (const [i, tag] of ['Product', '', 'Research'].entries()) {
    serve({ [OPENAI]: feed([['Introducing GPT-9', url, tag]]) });
    await collectAll(env, NOW + i * 900, Infinity);
    assert.equal(env.rows('SELECT tags FROM entries')[0].tags, ['["product"]', '["product"]', '["research"]'][i]);
  }
});

/** Answers like a server that sends an ETag and a date, and 304 to a request that has both. */
function tagged(pages) {
  const asked = [];
  globalThis.fetch = async (url, init) => {
    if (pages[url] === undefined) return new Response('', { status: 404 });
    const sent = { etag: `"${pages[url].length}"`, 'last-modified': 'Wed, 16 Dec 2026 12:00:00 GMT' };
    const same = init.headers['if-none-match'] === sent.etag && init.headers['if-modified-since'] === sent['last-modified'];
    asked.push([url, same ? 304 : 200]);
    return new Response(same ? null : pages[url], { status: same ? 304 : 200, headers: sent });
  };
  return asked;
}

test('a list that has not changed answers 304, which is a good read and changes no row', async () => {
  const env = database();
  const asked = tagged({ [OPENAI]: feed([['Introducing GPT-9', 'https://openai.com/index/gpt-9', 'Product']]) });
  await collectAll(env, NOW, Infinity);
  const rows = env.rows('SELECT * FROM entries');
  await collectAll(env, NOW + 3600, Infinity);
  assert.deepEqual(asked, [[OPENAI, 200], [OPENAI, 304]]);
  assert.equal(rows.length, 1);
  assert.deepEqual(env.rows('SELECT * FROM entries'), rows);
  assert.deepEqual(env.rows("SELECT checked, ok, last_ok, error, items FROM source_state WHERE source = 'openai-news'"), [{ checked: NOW + 3600, ok: 1, last_ok: NOW + 3600, error: null, items: 1 }]);
});

test('a list with an announcement dated ahead is read again in full until that day', async () => {
  const env = database();
  const asked = tagged({ [OPENAI]: feed([['Introducing GPT-9', 'https://openai.com/index/gpt-9', 'Product']]).replace('16 Dec', '19 Dec') });
  const counts = [];
  for (const hours of [0, 1, 48, 49]) {
    await collectAll(env, NOW + hours * 3600, Infinity);
    counts.push(env.rows('SELECT count(*) AS n FROM entries')[0].n);
  }
  assert.deepEqual(asked.map(([, status]) => status), [200, 200, 200, 304]);
  assert.deepEqual(counts, [0, 0, 1, 1]);
});

test('a list that changes behind an unchanged index is read again', async () => {
  const env = database();
  const index = 'https://docs.cartesia.ai/llms.txt';
  const list = 'https://docs.cartesia.ai/changelog/2026/rss.xml';
  const page = (titles) => dated(titles.map((t) => ['December 2026', 16, t]));
  tagged({ [index]: 'https://docs.cartesia.ai/changelog/2026', [list]: page(['Sonic-3 is generally available']) });
  await collectAll(env, NOW, Infinity);
  const asked = tagged({ [index]: 'https://docs.cartesia.ai/changelog/2026', [list]: page(['Sonic-4 is generally available', 'Sonic-3 is generally available']) });
  await collectAll(env, NOW + 3600, Infinity);
  assert.deepEqual(asked, [[index, 200], [list, 200]]);
  assert.deepEqual(env.rows('SELECT title FROM entries ORDER BY title').map((r) => r.title), ['Sonic-3 is generally available', 'Sonic-4 is generally available']);
});

test('an unchanged list is read again in full by a new version of the Worker', async () => {
  const env = database();
  const page = feed([['Introducing GPT-9', 'https://openai.com/index/gpt-9', 'Product']]);
  const asked = tagged({ [OPENAI]: page });
  for (const [i, id] of ['one', 'one', 'two', 'two'].entries()) await collectAll({ ...env, VERSION: { id } }, NOW + i * 3600, Infinity);
  assert.deepEqual(asked.map(([, status]) => status), [200, 304, 200, 304]);
});

test('three runs read every source once, and a shared address once', async () => {
  const env = database();
  const asked = new Map();
  globalThis.fetch = async (url) => {
    asked.set(url, (asked.get(url) ?? 0) + 1);
    return new Response('', { status: 404 });
  };
  for (const i of [0, 1, 2]) await collectAll(env, NOW + i * 300);
  assert.ok(RUN_SIZE < 150);
  assert.equal(env.rows('SELECT count(*) AS n FROM source_state')[0].n, SOURCES.length);
  assert.ok([...asked.values()].every((n) => n <= 2));
  assert.ok(asked.get('https://huggingface.co/blog/feed.xml') <= 2);
});

test('a quiet list, whose items are only filtered out, is not a failure', async () => {
  const env = database();
  const post = (title) => feed([[title, 'https://elevenlabs.io/blog/x', '']]);
  serve({ 'https://elevenlabs.io/blog/rss.xml': post('Introducing Eleven v9') });
  await collectAll(env, NOW, Infinity);
  serve({ 'https://elevenlabs.io/blog/rss.xml': post('A guide to voices') });
  await collectAll(env, NOW + 900, Infinity);
  assert.equal(env.rows("SELECT ok FROM source_state WHERE source = 'elevenlabs-blog'")[0].ok, 1);
});

test('an archive republished under new addresses is refused', async () => {
  const env = database();
  const list = (n, name) => feed(Array.from({ length: n }, (_, i) => [`Introducing ${name} ${i}`, `https://openai.com/index/${name}-${i}`, 'Product']));
  serve({ [OPENAI]: list(3, 'alpha') });
  await collectAll(env, NOW, Infinity);
  serve({ [OPENAI]: list(60, 'beta') });
  await collectAll(env, NOW + 900, Infinity);
  assert.equal(env.rows("SELECT error FROM source_state WHERE source = 'openai-news'")[0].error, '60 new entries at once');
  assert.equal(env.rows('SELECT count(*) AS n FROM entries')[0].n, 3);
  serve({ [OPENAI]: list(20, 'gamma') });
  await collectAll(env, NOW + 1800, Infinity);
  assert.equal(env.rows('SELECT count(*) AS n FROM entries')[0].n, 23);
});

/** `n` announcements that the OpenAI news feed keeps. */
const launches = (n, name) => Array.from({ length: n }, (_, i) => [`Introducing ${name} ${i}`, `https://openai.com/index/${name}-${i}`, 'Product']);

test('a source adds 60 announcements in any 24 hours, however many reads it takes', async () => {
  const env = database();
  const read = async (hours, list) => {
    serve({ [OPENAI]: feed(list) });
    await collectAll(env, NOW + hours * 3600, Infinity);
    return [env.rows('SELECT count(*) AS n FROM entries')[0].n, env.rows("SELECT error FROM source_state WHERE source = 'openai-news'")[0].error];
  };
  // the first read does not count
  assert.deepEqual(await read(0, launches(100, 'alpha')), [100, null]);
  assert.deepEqual(await read(1, launches(35, 'beta')), [135, null]);
  assert.deepEqual(await read(2, launches(25, 'gamma')), [160, null]);
  assert.deepEqual(await read(3, launches(1, 'delta')), [160, '61 new entries in 24 hours']);
  assert.deepEqual(await read(4, launches(25, 'gamma')), [160, null]);
  assert.deepEqual(await read(25, launches(35, 'delta')), [195, null]);
  // ten days without a good read let 50 more through, and the next read goes on
  serve({});
  await collectAll(env, NOW + 2 * 86400, Infinity);
  assert.deepEqual(await read(11 * 24 + 1, launches(85, 'epsilon')), [280, null]);
  assert.deepEqual(await read(11 * 24 + 2, launches(10, 'zeta')), [290, null]);
  // two days let 10 more through, and all of them count
  assert.deepEqual(await read(13 * 24 + 2, launches(50, 'eta')), [340, null]);
  assert.deepEqual(await read(13 * 24 + 3, launches(11, 'theta')), [340, '61 new entries in 24 hours']);
});

test('two sources of one lab cannot pass announcements on to get round the limit', async () => {
  const env = database();
  const NOTES = 'https://openai.com/products/release-notes/rss.xml';
  serve({ [OPENAI]: feed(launches(1, 'alpha')), [NOTES]: feed(launches(1, 'alpha')) });
  await collectAll(env, NOW, Infinity);
  for (let i = 1; i <= 10; i += 1) {
    serve({ [NOTES]: feed(launches(30, `beta${i}`)) });
    await collectAll(env, NOW + i * 7200, Infinity);
    serve({ [OPENAI]: feed(launches(30, `beta${i}`)) });
    await collectAll(env, NOW + i * 7200 + 3600, Infinity);
  }
  assert.ok(env.rows('SELECT count(*) AS n FROM entries')[0].n <= 1 + 2 * 60);
});

test('a first read keeps the newest 500 announcements, and the rest do not come later', async () => {
  const env = database();
  const list = launches(600, 'alpha');
  serve({ [OPENAI]: feed(list) });
  await collectAll(env, NOW, Infinity);
  assert.equal(env.rows('SELECT count(*) AS n FROM entries')[0].n, 500);
  serve({ [OPENAI]: feed([...launches(1, 'beta'), ...list]) });
  await collectAll(env, NOW + 3600, Infinity);
  assert.deepEqual(env.rows("SELECT ok, (SELECT count(*) FROM entries) AS n FROM source_state WHERE source = 'openai-news'"), [{ ok: 1, n: 501 }]);
});

test('a page gives its newest 2,000 items', async () => {
  const env = database();
  const stories = Array.from({ length: 2000 }, (_, i) => [`Story ${i}`, `https://openai.com/index/story-${i}`, 'Customer stories']);
  const older = feed([['Introducing GPT-9', 'https://openai.com/index/gpt-9', 'Product']]).replace('16 Dec', '15 Dec');
  serve({ [OPENAI]: older + feed(stories) });
  await collectAll(env, NOW, Infinity);
  assert.deepEqual(env.rows("SELECT ok, items FROM source_state WHERE source = 'openai-news'"), [{ ok: 1, items: 0 }]);
  serve({ [OPENAI]: older + feed(stories.slice(1)) });
  await collectAll(env, NOW + 3600, Infinity);
  assert.deepEqual(env.rows("SELECT ok, items FROM source_state WHERE source = 'openai-news'"), [{ ok: 1, items: 1 }]);
});

test('broken pages are read in good time', () => {
  const long = (part) => part.repeat(Math.ceil(2_000_000 / part.length));
  const pages = ['<item><title>', '<entry><title>a', '<!--', '<script ', '<a href="/blog/a"><div class="metadata"><time dateTime="2026-12-01">', '<a href="/a" class="b"><div>', '{"title":"a",', '{"_id":"a",', '<Update label="a">', '<h2 id="a">', '## a\n'].map(long);
  for (const s of SOURCES) {
    const began = performance.now();
    for (const page of pages) {
      try {
        s.parse(page, s);
      } catch {
        // a page that cannot be read is an error, not a wait
      }
    }
    assert.ok(performance.now() - began < 8000, `${s.id} took ${Math.round(performance.now() - began)} ms`);
  }
});

test('a list that answers only to POST gets its request, and its day is the one in Beijing', async () => {
  const env = database();
  const source = SOURCES.find((s) => s.id === 'tencent-research');
  const sent = [];
  globalThis.fetch = async (url, init) => {
    if (url !== source.url) return new Response('', { status: 404 });
    sent.push([init.method, init.body]);
    return new Response(JSON.stringify({ data: { list: [{ id: 7, title: 'Introducing Hy9', customUrl: 'hy9', displayPublishTime: Date.UTC(2026, 11, 14, 16) / 1000 }] } }));
  };
  await collectAll(env, NOW, Infinity);
  assert.deepEqual(sent, [['POST', source.post]]);
  assert.deepEqual(env.rows('SELECT url, published FROM entries'), [{ url: 'https://hy.tencent.com/research/hy9?langVersion=en', published: Date.UTC(2026, 11, 15) / 1000 }]);
});
