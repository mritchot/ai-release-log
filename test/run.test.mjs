/** Whole collection runs, against the real schema and made-up responses. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { collectAll } from '../src/collect.ts';

console.log = () => {};
console.warn = () => {};
const NOW = Math.floor(Date.UTC(2026, 11, 17) / 1000);

/** The part of D1 the collector uses. */
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  const statement = (sql, args = []) => {
    const named = Object.fromEntries(args.map((v, i) => [`?${i + 1}`, v]).filter(([k]) => new RegExp(`\\${k}(?!\\d)`).test(sql)));
    return { bind: (...a) => statement(sql, a), run: async () => db.prepare(sql).run(named), all: async () => ({ results: db.prepare(sql).all(named) }) };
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

const HUB = 'https://huggingface.co/api/models?author=inclusionAI&sort=createdAt&direction=-1&limit=40';
const upload = (name, day) => ({ id: `inclusionAI/${name}`, createdAt: `2026-${day}T00:00:00.000Z`, pipeline_tag: 'text-generation', tags: [] });

test('a release keeps its row when its first upload leaves the list', async () => {
  const env = database();
  serve({ [HUB]: [upload('Ling-9-flash', '12-01'), upload('Ling-9-flash-FP8', '12-03')] });
  await collectAll(env, NOW);
  serve({ [HUB]: [upload('Ling-9-flash-FP8', '12-03'), upload('Ring-9-mini', '12-17')] });
  await collectAll(env, NOW + 900);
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
  await collectAll(env, NOW);
  assert.deepEqual(state(), { ok: 1, error: null, last_ok: NOW });
  serve({ [OPENAI]: feed([['Introducing GPT-9', 'https://elsewhere.example/gpt-9', 'Product']]), [HUB]: [upload('Ling-9-flash', '12-16')] });
  await collectAll(env, NOW + 900);
  assert.deepEqual(state(), { ok: 0, error: 'no announcement passed the checks', last_ok: NOW });
  assert.equal(env.rows("SELECT count(*) AS n FROM entries WHERE source LIKE 'inclusionai%'")[0].n, 1);
});

test('a page that fails once is read again for its summary and date', async () => {
  const env = database();
  const post = 'https://deepmind.google/blog/gemini-9/';
  const list = { 'https://deepmind.google/blog/rss.xml': feed([['Introducing Gemini 9', post]]) };
  serve({ ...list, [post]: new Error('reset') });
  await collectAll(env, NOW);
  serve({ ...list, [post]: '<meta property="og:description" content="Our model."><script>{"datePublished":"2026-12-12T09:00:00Z"}</script>' });
  await collectAll(env, NOW + 900);
  assert.deepEqual(env.rows('SELECT summary, published FROM entries'), [{ summary: 'Our model.', published: Date.UTC(2026, 11, 12, 9) / 1000 }]);
});
