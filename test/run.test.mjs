/** Whole collection runs, against the real schema and made-up responses. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { collectAll, RUN_SIZE } from '../src/collect.ts';
import { SOURCES } from '../src/sources.ts';

console.log = () => {};
console.warn = () => {};
const NOW = Math.floor(Date.UTC(2026, 11, 17) / 1000);

/** The part of D1 the collector uses. */
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  const statement = (sql, args = []) => {
    const named = Object.fromEntries(args.map((v, i) => [`?${i + 1}`, v]).filter(([k]) => new RegExp(`\\${k}(?!\\d)`).test(sql)));
    return { bind: (...a) => statement(sql, a), run: async () => db.prepare(sql).run(named), all: async () => ({ results: db.prepare(sql).all(named) }), first: async () => db.prepare(sql).get(named) ?? null };
  };
  return { DB: { prepare: (sql) => statement(sql), batch: async (list) => { for (const s of list) await s.run(); } }, rows: (sql) => db.prepare(sql).all().map((r) => ({ ...r })) };
}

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
