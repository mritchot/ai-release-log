import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { accept, canonical, get, reworded, toEntry } from '../src/collect.ts';
import { datedBlocks, deepseekUpdates, firstSentence, googleChangelog, grokNotes, mintlifyUpdates, SOURCES } from '../src/sources.ts';

const NOW = Date.UTC(2026, 11, 17) / 1000;
const source = { id: 's', lab: 'openai', name: '', url: 'https://openai.com/x', parse: () => [], type: 'product', hosts: ['openai.com'] };
const raw = (over = {}) => ({ url: 'https://openai.com/a', title: 'A', summary: '', published: NOW - 86400, hasTime: false, tags: [], ...over });

test('identity: tracking parameters, www and a trailing slash do not count', () => {
  assert.equal(canonical('https://www.openai.com/a/?utm_source=rss'), canonical('https://openai.com/a'));
  assert.notEqual(canonical('https://qwen.ai/blog?id=a'), canonical('https://qwen.ai/blog?id=b'));
  assert.notEqual(canonical('https://x.test/log#a'), canonical('https://x.test/log#b'));
});

test('identity: five hundred addresses full of tracking parameters are read in under a second', () => {
  const query = Array.from({ length: 250 }, (_, i) => `utm_${i}=`).join('&');
  const began = performance.now();
  for (let i = 0; i < 500; i += 1) assert.equal(canonical(`https://openai.com/a?${query}&id=${i}&ref=x`), `https://openai.com/a?id=${i}`);
  assert.ok(performance.now() - began < 1000);
});

test('accept: other hosts, other schemes, future and old items go', () => {
  const ok = (over) => accept([raw(over)], source, NOW).length;
  assert.equal(ok({}), 1);
  assert.equal(ok({ url: 'https://news.openai.com/a' }), 1);
  assert.equal(ok({ url: 'https://notopenai.com/a' }), 0);
  assert.equal(ok({ url: 'http://openai.com/a' }), 0);
  assert.equal(ok({ published: NOW + 3 * 86400 }), 0);
  assert.equal(ok({ published: NOW - 400 * 86400 }), 0);
  assert.equal(accept([raw(), raw({ url: 'https://openai.com/a/' })], source, NOW).length, 1);
  assert.equal(accept([raw({ key: '1' }), raw({ key: '2' })], source, NOW).length, 2);
});

test('an upload that appears after the first collection is dated when seen', () => {
  const hub = { ...source, dateFirstSeen: true };
  assert.equal(toEntry(raw(), hub, NOW).published, NOW - 86400);
  assert.equal(toEntry(raw(), hub, NOW, NOW - 900).published, NOW);
  assert.equal(toEntry(raw(), source, NOW, NOW - 900).published, NOW - 86400);
  // the check failed for a week: the upload is not dated to the recovery
  assert.equal(toEntry(raw({ published: NOW - 5 * 86400 }), hub, NOW, NOW - 7 * 86400).published, NOW - 5 * 86400);
});

test('an announcement keeps 20 tags of 100 characters and a summary of 300; an address over 2,000 is dropped', () => {
  const entry = toEntry(raw({ summary: 's'.repeat(5000), tags: Array.from({ length: 50 }, (_, i) => `${i} `.repeat(500)) }), source, NOW);
  assert.deepEqual([entry.summary.length, entry.tags.length, Math.max(...entry.tags.map((t) => t.length))], [300, 20, 100]);
  const kept = (length) => accept([raw({ url: 'https://openai.com/'.padEnd(length, 'a') })], source, NOW).length;
  assert.deepEqual([kept(2000), kept(2001)], [1, 0]);
});

test('OpenAI release notes: the weekly lists of app fixes are left out', () => {
  const notes = SOURCES.find((s) => s.id === 'openai-release-notes');
  const note = (title, id) => raw({ url: `https://openai.com/products/release-notes#${id}`, title });
  const kept = accept([note('Codex app updates: terminal fixes', 'a'), note('ChatGPT for iOS updates: task links', 'b'), note('Chat and Work are now in one place', 'c'), note('Assistants API sunset', 'd')], notes, NOW);
  assert.deepEqual(kept.map((i) => i.title), ['Chat and Work are now in one place', 'Assistants API sunset']);
  assert.equal(firstSentence('Use GPT-6.1 in v1. Then stop.'), 'Use GPT-6.1 in v1');
});

test('Keye: both accounts are read, without the older models that are on each', () => {
  const names = ['Keye-VL-8B-Preview', 'Thyme-SFT', 'Thyme-RL', 'Keye-VL-1_5-8B', 'Keye-VL-671B-A37B', 'VideoTemp-o3', 'Keye-VL-2.0-30B-A3B', 'Keye-VL-2.0-30B-A3B-GGUF', 'VideoRover', 'Keye-VL-3-8B'];
  const kept = (org) => {
    const s = SOURCES.find((x) => x.page === `https://huggingface.co/${org}`);
    const models = names.map((name, i) => ({ id: `${org}/${name}`, createdAt: new Date((NOW - (names.length - i) * 9 * 86400) * 1000) }));
    return accept(s.parse(JSON.stringify(models), s), s, NOW).map((i) => i.url);
  };
  assert.deepEqual(['Kling-Keye', 'Kling-Keye-Official'].flatMap(kept), [
    'https://huggingface.co/Kling-Keye/VideoRover',
    'https://huggingface.co/Kling-Keye/Keye-VL-3-8B',
    'https://huggingface.co/Kling-Keye-Official/VideoRover',
    'https://huggingface.co/Kling-Keye-Official/Keye-VL-3-8B',
  ]);
});

test('Markdown changelogs', () => {
  const g = googleChangelog('## December 16, 2026 {#12-16}\n\n* **Gemini Live 1**: Released.\n* Plain item. Rest.\n', { url: 'https://aistudio.google.com/docs/changelog.md' });
  assert.deepEqual(g.map((i) => [i.title, i.url]), [['Gemini Live 1', 'https://aistudio.google.com/docs/changelog#12-16'], ['Plain item', 'https://aistudio.google.com/docs/changelog#12-16']]);
  const d = deepseekUpdates('## Date: 2026-12-14\n### DeepSeek-V5 Release\nFast.\n\nMore.\n### New API\nText.\n');
  assert.deepEqual(d.map((i) => [i.title, i.summary]), [['DeepSeek-V5 Release', 'Fast.'], ['DeepSeek: New API', 'Text.']]);
  const m = mintlifyUpdates('<Update label="December 8, 2026">\n  ## qwen9\n  Text.\n</Update>', { url: 'https://docs.qwencloud.com/m.md' });
  assert.equal(m[0].url, 'https://docs.qwencloud.com/m#december-8-2026');
  assert.equal(datedBlocks('**2026-08-26**\n\nGLM-9\n\n* Good.\n', { url: 'https://docs.z.ai/n.md' })[0].title, 'GLM-9');
});

test('Grok release notes: the year comes from the headings', () => {
  const html = '<h2 id="j" class="x"><a>January</a></h2><div class="relative">January 5<span></span></div><h3 id="a">A</h3></span><p>Text</p><h2 id="d25"><a>December 2025</a></h2><div class="relative">December 9<span></span></div><h3 id="b">B</h3>';
  const items = grokNotes(html, { url: 'https://docs.grok.com/developers/release-notes' });
  assert.equal(new Date(items[1].published * 1000).toISOString().slice(0, 10), '2025-12-09');
  assert.deepEqual([items[0].summary, items[0].url], ['Text', 'https://docs.grok.com/developers/release-notes#a']);
});

test('Kimi: a post with a quotation mark in its title is read', () => {
  const s = SOURCES.find((x) => x.id === 'kimi-blog');
  const post = { id: 'a', title: 'Kimi "K4" \\ out', description: 'Our "best" yet.', href: '/en/blog/k4', date: '2026-12-16' };
  const items = s.parse(`self.__next_f.push([1,${JSON.stringify(JSON.stringify(post))}])`, s);
  assert.deepEqual(items.map((i) => [i.title, i.summary]), [['Kimi "K4" \\ out', 'Our "best" yet.']]);
});

test('StepFun: escapes in a title or a text are read as JavaScript', () => {
  const s = SOURCES.find((x) => x.id === 'stepfun-news');
  const post = (slug, title, md) => `{slug:"${slug}",date:"2026-12-16",dateLabel:"a",title:"${title}",blocks:[{t:"p",md:${md}}]},`;
  const items = s.parse(post('a', String.raw`Step \u201c6\u201d\xa0is \"out\" \u{1f600}`, String.raw`"One\nTwo\'s"`) + post('b', 'B', '`Run \\`step\\` for \\${5}`'), s);
  assert.deepEqual(items.map((i) => [i.title, i.summary]), [['Step “6” is "out" \u{1f600}', "One Two's"], ['B', 'Run step for ${5}']]);
});

test('redirects: followed on the same host, refused off it, off https, past five, or with a body to another host', async () => {
  const real = globalThis.fetch;
  const calls = [];
  const serve = (route) => {
    calls.length = 0;
    globalThis.fetch = async (url, init) => {
      calls.push([url, init.method ?? 'GET', init.body, init.redirect]);
      const [status, location] = route(new URL(url));
      return new Response(status === 200 ? 'list' : null, { status, headers: location ? { location } : {} });
    };
  };
  try {
    serve((u) => (u.pathname === '/x' ? [301, '/y'] : [200]));
    assert.equal(await (await get('https://openai.com/x', source)).text(), 'list');
    assert.deepEqual(calls.map((c) => [c[0], c[3]]), [['https://openai.com/x', 'manual'], ['https://openai.com/y', 'manual']]);
    serve(() => [302, 'https://elsewhere.test/x']);
    await assert.rejects(get('https://openai.com/x', source), /redirected to elsewhere\.test/);
    serve(() => [301, 'http://openai.com/y']);
    await assert.rejects(get('https://openai.com/x', source), /not https/);
    serve(() => [302, '/x']);
    await assert.rejects(get('https://openai.com/x', source), /more than 5 redirects/);
    assert.equal(calls.length, 6);
    const post = { ...source, post: '{"page":1}' };
    serve((u) => (u.pathname === '/x' ? [307, 'https://news.openai.com/x'] : [200]));
    await assert.rejects(get('https://openai.com/x', post), /307 to news\.openai\.com would send the request body/);
    serve((u) => (u.pathname === '/x' ? [308, '/y'] : [200]));
    await get('https://openai.com/x', post);
    assert.deepEqual(calls.map((c) => [c[1], c[2]]), [['POST', '{"page":1}'], ['POST', '{"page":1}']]);
    serve((u) => (u.pathname === '/x' ? [303, 'https://news.openai.com/y'] : [200]));
    await get('https://openai.com/x', post);
    assert.deepEqual(calls.map((c) => [c[1], c[2]]), [['POST', '{"page":1}'], ['GET', undefined]]);
  } finally {
    globalThis.fetch = real;
  }
});

test('ports: a redirect to another port on the same host and a first address with a port are refused; ":443" is the default', async () => {
  const real = globalThis.fetch;
  const asked = [];
  const serve = (route) => {
    asked.length = 0;
    globalThis.fetch = async (url) => {
      asked.push(url);
      const [status, location] = route(new URL(url));
      return new Response(status === 200 ? 'list' : null, { status, headers: location ? { location } : {} });
    };
  };
  try {
    serve((u) => (u.pathname === '/x' ? [301, 'https://openai.com:8443/y'] : [200]));
    await assert.rejects(get('https://openai.com/x', source), /redirected to openai\.com:8443, not the default port/);
    assert.deepEqual(asked, ['https://openai.com/x']);
    serve((u) => (u.pathname === '/x' ? [301, 'https://openai.com:443/y'] : [200]));
    assert.equal(await (await get('https://openai.com/x', source)).text(), 'list');
    assert.deepEqual(asked, ['https://openai.com/x', 'https://openai.com/y']);
    serve(() => [200]);
    await assert.rejects(get('https://openai.com:8443/x', source), /openai\.com:8443 is not on the default port/);
    assert.deepEqual(asked, []);
  } finally {
    globalThis.fetch = real;
  }
});

/** Milliseconds a source's parser takes over 20,000 openers that never
 *  close, between `before` and `after` when they are given. */
const unclosed = (id, opener, [before, after] = ['', '']) => {
  const s = SOURCES.find((x) => x.id === id);
  const began = performance.now();
  s.parse(before + opener.repeat(20_000) + after, s);
  return performance.now() - began;
};

test('try-sources reads a followed address with the collector\'s status and redirect checks', () => {
  const list = 'https://docs.cartesia.ai/changelog/2026/rss.xml';
  const feed = `<rss><channel><item><title>Sonic-3 is generally available</title><link>https://docs.cartesia.ai/changelog/2026#sonic-3</link><pubDate>${new Date(Date.now() - 2 * 86400000).toUTCString()}</pubDate></item></channel></rss>`;
  const run = (routes) => {
    const all = { 'https://docs.cartesia.ai/llms.txt': { body: 'https://docs.cartesia.ai/changelog/2026' }, ...routes };
    const stub = `const routes = ${JSON.stringify(all)}; globalThis.fetch = async (url) => { const r = routes[url] ?? { status: 404 }; return new Response(r.body ?? null, { status: r.status ?? 200, headers: r.location ? { location: r.location } : {} }); };`;
    const args = ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--import', `data:text/javascript,${encodeURIComponent(stub)}`, 'scripts/try-sources.mjs', 'cartesia-changelog'];
    return spawnSync(process.execPath, args, { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8' }).stdout;
  };
  assert.match(run({ [list]: { status: 301, location: 'https://docs.cartesia.ai/changelog/2026/feed.xml' }, 'https://docs.cartesia.ai/changelog/2026/feed.xml': { body: feed } }), /^ok cartesia-changelog: 1 parsed, 1 kept/m);
  assert.match(run({ [list]: { status: 302, location: 'https://elsewhere.test/rss.xml' } }), /^FAIL cartesia-changelog: redirected to elsewhere\.test/m);
  assert.match(run({ [list]: { status: 404 } }), /^FAIL cartesia-changelog: HTTP 404 for the list/m);
});

test('OpenAI safety and alignment: 20,000 unclosed links are read in under a second', () => {
  assert.ok(unclosed('openai-alignment', '<a href="/safety-alignment/a/">') < 1000);
  assert.ok(unclosed('openai-alignment', '<time dateTime="2026-12-01">', ['<a href="/safety-alignment/a/">', '</a>']) < 1000);
  // one tag that never ends, with an address in every attribute
  assert.ok(unclosed('openai-alignment', 'href="/safety-alignment/a/" ', ['<a ', '']) < 1000);
});

test('SpaceXSI news: 20,000 unclosed rows or cards are read in under a second', () => {
  assert.ok(unclosed('spacexsi-news', '<a data-track="news.previous" href="/news/a">') < 1000);
  assert.ok(unclosed('spacexsi-news', '<a data-track="news.card" href="/news/a">') < 1000);
  assert.ok(unclosed('spacexsi-news', '<span class="text-pretty text-lg font-medium">A title that runs on for a while', ['<a data-track="news.previous" href="/news/a">', '</a>']) < 1000);
  assert.ok(unclosed('spacexsi-news', '<span class="sr-only">: A title that runs on for a while, as titles do', ['<a data-track="news.card" href="/news/a">', '</a>']) < 1000);
  // each card is dated by the time element before it, found without rereading the page
  assert.ok(unclosed('spacexsi-news', '<time dateTime="2026-12-01"><a data-track="news.card" href="/news/a"></a>') < 1000);
  // one tag that never ends, and fields that never end inside a row
  assert.ok(unclosed('spacexsi-news', ' href="/news/a"', ['<a data-track="news.previous"', '']) < 1000);
  assert.ok(unclosed('spacexsi-news', ' href="/news/a"', ['<a data-track="news.card"', '']) < 1000);
  assert.ok(unclosed('spacexsi-news', 'text-pretty ', ['<a data-track="news.previous" href="/news/a">', '</a>']) < 1000);
  assert.ok(unclosed('spacexsi-news', 'md:pr-4">', ['<a data-track="news.previous" href="/news/a">', '</a>']) < 1000);
});

test('Gemini app release notes: 20,000 unclosed summaries are read in under a second', () => {
  assert.ok(unclosed('google-app', '<p><b>What:</b> A change described at some length', ['<h2 class="_releaseNoteCardTitle">2026.12.01<h3 class="_featureTitle">T</h3>', '']) < 1000);
});

test('Grok news: 20,000 unclosed links are read in under a second', () => {
  assert.ok(unclosed('spacexsi-grok', '<a data-track="news.list.x" href="/news/a">') < 1000);
  assert.ok(unclosed('spacexsi-grok', ' href="', ['<a data-track="news.list.x"', '']) < 1000);
  assert.ok(unclosed('spacexsi-grok', ' href="/news/a"', ['<a data-track="news.list.x"', '']) < 1000);
});

test('MiniMax news: 20,000 unclosed cards are read in under a second', () => {
  assert.ok(unclosed('minimax-news', '<a aria-label="A" href="https://www.minimax.io/news/a"><article>') < 1000);
  assert.ok(unclosed('minimax-news', '<p class="summary">A summary that runs on for a while, as summaries do', ['<a aria-label="A" href="https://www.minimax.io/news/a"><article>', '</article>']) < 1000);
  assert.ok(unclosed('minimax-news', 'aria-label="A" ', ['<a ', '']) < 1000);
  assert.ok(unclosed('minimax-news', 'aria-label="A" href="https://www.minimax.io/news/a" ', ['<a ', '']) < 1000);
});

test('MiniMax model notes: 20,000 unclosed link addresses are read in under a second', () => {
  assert.ok(unclosed('minimax-models', '#### December 1, 2026\n\n> [card] [A](https://www.minimax.io/a\n') < 1000);
});

test('Kimi lists: 20,000 addresses in one object without a date are read in under a second', () => {
  const object = ['<script>self.__next_f.push([1,"{\\"id\\":\\"a\\",\\"title\\":\\"T\\",\\"description\\":\\"D\\"', '"])</script>'];
  assert.ok(unclosed('kimi-blog', ',\\"href\\":\\"/a\\"', object) < 1000);
  assert.ok(unclosed('kimi-news', ',\\"href\\":\\"/a\\"', object) < 1000);
});

test('PixVerse and Cartesia: 20,000 posts without an address or a date are read in under a second', () => {
  const island = ['<astro-island props="', '"></astro-island>'];
  assert.ok(unclosed('pixverse-news', '&quot;date&quot;:&quot;Dec. 1, 2026&quot;,&quot;title&quot;:&quot;T&quot;,', island) < 1000);
  assert.ok(unclosed('cartesia-blog', '&quot;href&quot;:&quot;/blog/a&quot;,&quot;title&quot;:&quot;T&quot;,&quot;excerpt&quot;:&quot;E&quot;,', island) < 1000);
});

/** Milliseconds a source's parser takes over 4 MB, the most the collector
 *  reads, of 12,000-character cards: `start`, then `opener` repeated without
 *  a close, then `end`. A card's length bounds each search, so only a whole
 *  page shows the cost. */
const filled = (id, start, opener, end = '') => {
  const s = SOURCES.find((x) => x.id === id);
  const card = start + opener.repeat(Math.floor((12_000 - start.length - end.length) / opener.length)) + end;
  const page = card.repeat(Math.floor(4_000_000 / card.length));
  const began = performance.now();
  s.parse(page, s);
  return performance.now() - began;
};

/** For each card list, where a card starts and a field's opener that never
 *  closes: a tag that never ends, or an element that never ends. */
const FIELDS = [
  ['celeris-blog', '<a class="post-row" href="/a">', '<h1>'],
  ['assemblyai-changelog', '<article id="a" href="#a">', '<h2></span>'],
  ['assemblyai-changelog', '<article id="a" href="#a">', 'class="changelog-summary-line '],
  ['assemblyai-changelog', '<article id="a" href="#a">', 'class="changelog-summary-line">'],
  ['periodic-labs-news', '<a href="./news/a">', '<p>'],
  ['periodic-labs-news', '<a href="./news/a">', '</p>'],
  ['odyssey-writing', '<a href="./a">', '<p>'],
  ['deep-cogito-research', '<a href="/research/a">', '_date__ '],
  ['deep-cogito-research', '<a href="/research/a">', 'blogTitle '],
  ['deep-cogito-research', '<a href="/research/a">', 'blogSubTitle '],
  ['resemble-ai-blog', '<a data-category="a" href="/a">', 'text-xl '],
  ['sensetime-news', '<a class="NewsCenter_card__a" href="/a">', '_cardTitle__ '],
  ['sensetime-news', '<a class="NewsCenter_card__a" href="/a">', '_cardSummary__ '],
  ['soket-ai-news', '<a class="BlogIndex_a" href="/a">', 'blog_description '],
  ['twelve-labs-releases', '<p class="gal-card__meta" href="/a">', 'class="gal-card__sum" '],
  ['twelve-labs-releases', '<p class="gal-card__meta" href="/a">', 'class="gal-card__sum">'],
  ['humans-blog', '<a class="post" href="/a">', '<p>'],
  ['pleias-blog', '<a class="pcard" href="/a">', '<b>'],
  ['boson-ai-blog', '<article href="/blog/a">', '</h1><p>'],
  ['openbmb-news', '<li><time href="/a">', '<strong>'],
  ['apodex-blog', '<time datetime="2026-12-01" href="./blog/a">', '<h2>'],
];

for (const [id, start, opener] of FIELDS) {
  test(`${id}: a 4 MB page of cards full of ${JSON.stringify(opener.trim())} is read in under a second`, () => {
    assert.ok(filled(id, start, opener) < 1000);
  });
}

/** Card fields read from an opener to the first close after it: where a card
 *  starts, and the opener. Read on from every opener instead, a 4 MB page
 *  took 0.15 to 2.7 s. The limit is a second at the size the collector reads,
 *  far above what these take, so a slow build passes. */
const BETWEEN = [
  ['generalist-ai-blog', '<a class="blog-entry" href="/a">', 'blog-entry-excerpt">'],
  ['celeris-blog', '<a class="post-row" href="/a">', '<p class="dek">'],
  ['bharatgen-blog', '<a class="bcard" href="/a">', 'class="bsum">'],
  ['pleias-blog', '<a class="pcard" href="/a">', 'class="ex">'],
  ['elorian-blog', '<article class="post-card" href="/a">', 'class="post-card-dek">'],
  ['core-automation-blog', '<article class="post-list__entry" href="/a">', 'post-list__subtitle">'],
  ['skild-ai-blog', '<a class="blog-post" href="/a">', '-excerpt">'],
  ['recraft-blog', '<a href="/blog/a" class="link-block-10">', '<p class="paragraph-2 blog">'],
  ['soniox-blog', '<a class="group x" href="/blog/a">', '<p class="leading-[130%]">'],
  ['boson-ai-blog', '<article href="/blog/a">', '<h2>'],
];

for (const [id, start, opener] of BETWEEN) {
  test(`${id}: a 4 MB page of cards full of ${JSON.stringify(opener)} with no close is read in under a second`, () => {
    assert.ok(filled(id, start, opener) < 1000);
  });
}

test('NVIDIA Nemotron: a 4 MB page of cards whose title tag never ends is read in under a second', () => {
  assert.ok(filled('nvidia-nemotron', '<article href="/a"><a ', 'rel="permalink" ') < 1000);
});

test('Meta research: a 4 MB page of cards with unclosed links or headings is read in under a second', () => {
  assert.ok(filled('meta-research', '<a ', 'href="/blog/a" ', '</a>') < 1000);
  assert.ok(filled('meta-research', '<a href="/blog/a"><div class="metadata"><time dateTime="2026-12-01">x</time>', '<h2>', '</a>') < 1000);
});

test('Meta research: a 4 MB page of cards full of links and dates with no heading is read in under a second', () => {
  const head = '<a href="/blog/a"><div class="metadata"><time dateTime="2026-12-01">x</time>';
  assert.ok(filled('meta-research', head, head, '</a>') < 1000);
});

test('Smallest AI changelog: a title of 20,000 model names with no release word is judged in under a second', () => {
  const s = SOURCES.find((x) => x.id === 'smallest-ai-changelog');
  const began = performance.now();
  assert.equal(s.keep(raw({ title: 'Lightning 2 '.repeat(20_000) })), false);
  assert.ok(performance.now() - began < 1000);
});

/** `unit` repeated to 20,000 characters, the most plain() keeps of a title,
 *  after `head`. */
const longTitle = (unit, head = '') => head + unit.repeat(Math.floor((20_000 - head.length) / unit.length));

/** For each keep rule, a title it reads on from every repeat of `unit`. */
const KEEPS = [
  ['salesforce-ai-research-blog', 'A'],
  ['fish-audio-changelog', 's1-'],
];

for (const [id, unit] of KEEPS) {
  test(`${id}: fifty titles of ${JSON.stringify(unit)} repeated to 20,000 characters are judged in under a second`, () => {
    const s = SOURCES.find((x) => x.id === id);
    const title = longTitle(unit);
    const began = performance.now();
    const kept = Array.from({ length: 50 }, () => s.keep(raw({ title })));
    assert.ok(performance.now() - began < 1000);
    assert.deepEqual(kept, Array(50).fill(false));
  });
}

/** For each feed that tags a title, a word its rule reads on from at every
 *  repeat, and the feed's host. */
const TAGGED = [
  ['llm-jp-blog', 'released ', 'https://llmc.nii.ac.jp/a'],
  ['gradium-blog', 'phonon ', 'https://gradium.ai/a'],
];

for (const [id, word, link] of TAGGED) {
  test(`${id}: a feed of fifty titles of ${JSON.stringify(word.trim())} repeated to 20,000 characters is read in under a second`, () => {
    const s = SOURCES.find((x) => x.id === id);
    const items = Array.from({ length: 50 }, (_, i) => `<item><title>${longTitle(word)}</title><link>${link}${i}</link><pubDate>Mon, 14 Dec 2026 00:00:00 GMT</pubDate></item>`);
    const began = performance.now();
    const out = s.parse(`<rss><channel>${items.join('')}</channel></rss>`, s);
    assert.ok(performance.now() - began < 1000);
    assert.deepEqual(out.map((i) => i.tags), Array(50).fill([]));
  });
}

test('Grok release notes: a 4 MB page of unclosed notes is read in under a second', () => {
  assert.ok(filled('spacexsi-api', '', '<h3 id="a"></h3><p>') < 1000);
});

/** For each changelog that dates or links its entries by the line above them,
 *  a line of 50,000 characters, an entry, and the end of the page. */
const HEADS = [
  ['google-api', `## December 16, 2026 {#${'a'.repeat(50_000)}}\n\n`, '* a\n'],
  ['google-api', `## D${'e'.repeat(50_000)} 16, 2026\n\n`, '* a\n'],
  ['inworld-tts', `<Update label="${'a '.repeat(25_000)}">\n`, '## a\n', '</Update>'],
  ['spacexsi-news', `<time dateTime="${'2'.repeat(50_000)}">`, '<a data-track="news.card" href="/news/a"></a>'],
  ['spacexsi-api', `<div class="relative">D${'e'.repeat(50_000)} 9`, '<h3 id="a">A</h3>'],
  ['anthropic-platform', `<item><title>x — December 16, 2026</title><link>/${'a'.repeat(50_000)}</link><description>`, '<p>a</p>', '</description></item>'],
  ['decart-changelog', `<item><title>December 16, 2026</title><link>/${'a'.repeat(50_000)}</link><description>`, '<h2>a</h2><p>b</p>', '</description></item>'],
];

for (const [id, head, entry, end = ''] of HEADS) {
  test(`${id}: 20,000 entries below ${JSON.stringify(head.slice(0, 27))} and 50,000 characters are read in under a second`, () => {
    assert.ok(unclosed(id, entry, [head, end]) < 1000);
  });
}

/** For each changelog whose entries can be a few characters long, one entry,
 *  and what stands before and after the entries. */
const SHORT = [
  ['google-api', '* a\n', '## December 16, 2026\n'],
  ['inworld-tts', '## a\n', '<Update label="December 16, 2026">\n', '</Update>'],
  ['deepseek-updates', '### a\n', '## Date: 2026-12-16\n'],
  ['zai-api', '**2026-12-16**\n\na\n\nb\n'],
  ['krea-changelog', '## a\n', 'December 16, 2026\n'],
  ['pixverse-api', '|2026-12-16|a|\n'],
  ['google-app', '<h3 class="_featureTitle">a</h3>', '<h2 class="_releaseNoteCardTitle">2026.12.16'],
  ['spacexsi-api', '<h3 id="a">A</h3>', '<div class="relative">December 9'],
  ['xiaomi-platform', '## 2026-12-16 a\n'],
  ['typesafe-ai-changelog', '**a**\n\nMay 1, 2026\n\n'],
  ['anthropic-platform', '<p>a</p>', '<item><title>x — December 16, 2026</title><link>/a</link><description>', '</description></item>'],
];

for (const [id, entry, before = '', after = ''] of SHORT) {
  test(`${id}: a page of 20,000 entries of ${JSON.stringify(entry)} gives 2,000 at most`, () => {
    const s = SOURCES.find((x) => x.id === id);
    const n = s.parse(before + entry.repeat(20_000) + after, s).length;
    assert.ok(n > 0 && n <= 2000, `${n} items`);
  });
}

test('alibaba-models: a table of 20,000 releases gives 2,000', () => {
  const s = SOURCES.find((x) => x.id === 'alibaba-models');
  const releases = Array.from({ length: 20_000 }, (_, i) => `<div className="font-semibold">qwen-${i}</div>`).join('');
  assert.equal(s.parse(`<Tab title="All"><tr><td id="december-16-2026">2026-12-16</td><td>${releases}</td>`, s).length, 2000);
});

test('two thousand new lines are compared with five hundred stored ones in under a second', () => {
  const line = (id, title) => ({ id, title, published: NOW });
  const stored = Array.from({ length: 500 }, (_, i) => line(`old${i}`, `${'word '.repeat(50)}${i}`));
  const began = performance.now();
  assert.equal(reworded(Array.from({ length: 2000 }, (_, i) => line(`new${i}`, `n${i}`)), stored).filter((e) => e.id.startsWith('new')).length, 2000);
  assert.ok(performance.now() - began < 1000);
});

test('a reworded changelog line keeps its stored id', () => {
  const e = (id, title, published = NOW) => ({ id, title, published });
  const stored = [e('a', 'Added video input to the Responses API'), e('b', 'New billing page')];
  const ids = (list) => reworded(list, stored).map((x) => x.id);
  assert.deepEqual(ids([e('n', 'Added video and audio input to the Responses API'), e('b', 'New billing page')]), ['a', 'b']);
  assert.deepEqual(ids([e('n', 'A different announcement'), e('b', 'New billing page')]), ['n', 'b']);
  assert.deepEqual(ids([e('n', 'Added video and audio input to the Responses API', NOW - 86400)]), ['n']);
  assert.deepEqual(ids([e('a', 'Added video input to the Responses API'), e('n', 'Added video and audio input to the Responses API')]), ['a', 'n']);
  // a new line that is much like a reworded one does not take its row
  assert.deepEqual(ids([e('n', 'Added image input to the Responses API'), e('m', 'Added video input to the Responses API (beta)')]), ['n', 'a']);
});
