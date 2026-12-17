import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accept, canonical, reworded, toEntry } from '../src/collect.ts';
import { datedBlocks, deepseekUpdates, firstSentence, googleChangelog, grokNotes, mintlifyUpdates, openaiChangelog, openaiHelp } from '../src/sources.ts';

const NOW = Date.UTC(2026, 11, 17) / 1000;
const source = { id: 's', lab: 'openai', name: '', url: 'https://openai.com/x', parse: () => [], type: 'product', hosts: ['openai.com'] };
const raw = (over = {}) => ({ url: 'https://openai.com/a', title: 'A', summary: '', published: NOW - 86400, hasTime: false, tags: [], ...over });

test('identity: tracking parameters, www and a trailing slash do not count', () => {
  assert.equal(canonical('https://www.openai.com/a/?utm_source=rss'), canonical('https://openai.com/a'));
  assert.notEqual(canonical('https://qwen.ai/blog?id=a'), canonical('https://qwen.ai/blog?id=b'));
  assert.notEqual(canonical('https://x.test/log#a'), canonical('https://x.test/log#b'));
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

test('OpenAI API changelog: the first sentence is the title', () => {
  const [a, b] = openaiChangelog('## December, 2026\n\n### Dec 15\n\nFeature · v1/models\n\nThe API shut down. You can [move](https://x.test).\n\n### Dec 11\n\nFeature · Model: gpt-6.3\n\nGPT-6.3 Astra is out.\n', { url: 'https://developers.openai.com/api/docs/changelog.md' });
  assert.equal(a.title, 'The API shut down');
  assert.equal(a.summary, 'You can move.');
  assert.equal(b.title, 'GPT-6.3 Astra is out');
  assert.ok(a.url.startsWith('https://developers.openai.com/api/docs/changelog#:~:text=The%20API'));
  assert.notEqual(a.key, b.key);
  assert.equal(firstSentence('Use GPT-6.1 in v1. Then stop.'), 'Use GPT-6.1 in v1');
});

test('help center and Markdown changelogs', () => {
  const help = openaiHelp('<h1 class="heading-2xl">Notes</h1><h1>December 15, 2026</h1><h2>One</h2><p>Text.</p><h2>Two</h2><p>More.</p><h1>December 1, 2026</h1><h2>Three</h2></article>', { url: 'https://help.openai.com/n' });
  assert.deepEqual(help.map((i) => i.title), ['One', 'Two', 'Three']);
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

test('a reworded changelog line keeps its stored id', () => {
  const e = (id, title, published = NOW) => ({ id, title, published });
  const stored = [e('a', 'Added video input to the Responses API'), e('b', 'New billing page')];
  const ids = (list) => reworded(list, stored).map((x) => x.id);
  assert.deepEqual(ids([e('n', 'Added video and audio input to the Responses API'), e('b', 'New billing page')]), ['a', 'b']);
  assert.deepEqual(ids([e('n', 'A different announcement'), e('b', 'New billing page')]), ['n', 'b']);
  assert.deepEqual(ids([e('n', 'Added video and audio input to the Responses API', NOW - 86400)]), ['n']);
  assert.deepEqual(ids([e('a', 'Added video input to the Responses API'), e('n', 'Added video and audio input to the Responses API')]), ['a', 'n']);
});
