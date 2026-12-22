import assert from 'node:assert/strict';
import { test } from 'node:test';
import { familyOf, flight, objects, parseDescription, parseFeed, parseHub, parsePattern, parsePublished } from '../src/parse.ts';
import { firstListing } from '../src/sources.ts';
import { clip, escXml, parseDate, plain } from '../src/util.ts';

const day = (s) => Date.parse(`${s}T00:00:00Z`) / 1000;

test('dates: the forms the sources use', () => {
  for (const s of ['2026-12-14', 'December 14, 2026', 'Dec 14, 2026', '14 December 2026', 'Dec. 14th, 2026', '2026年12月14日']) {
    assert.deepEqual(parseDate(s), { published: day('2026-12-14'), hasTime: false }, s);
  }
  assert.deepEqual(parseDate('Tue, 15 Dec 2026 21:50:01 GMT'), { published: Date.UTC(2026, 11, 15, 21, 50, 1) / 1000, hasTime: true });
  assert.equal(parseDate('2026-12-15T09:00:00+09:00').published, Date.UTC(2026, 11, 15) / 1000);
  assert.equal(parseDate('2026-02-30'), null);
  assert.equal(parseDate('soon'), null);
  assert.equal(parseDate(''), null);
});

test('dates: a thousand looks at two million digits take under a second', () => {
  const digits = '2'.repeat(2_000_000);
  const began = performance.now();
  for (let i = 0; i < 1000; i += 1) assert.equal(parseDate(digits), null);
  assert.ok(performance.now() - began < 1000);
  assert.equal(parseDate(`  Tue, 15 Dec 2026 21:50:01 +0000${' '.repeat(50)}`).published, Date.UTC(2026, 11, 15, 21, 50, 1) / 1000);
});

test('RSS: CDATA, entities, categories and a missing description', () => {
  const items = parseFeed(
    `<rss><channel><title>Feed</title>
    <item><title><![CDATA[A & B <b>ship</b>]]></title><link>https://x.test/a?x=1&amp;y=2</link><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate>
      <category><![CDATA[Research]]></category><description>&lt;p&gt;One &amp;amp; two.&lt;/p&gt;</description></item>
    <item><title>No date</title><link>https://x.test/b</link></item>
    <item><title>C</title><link>/c</link><pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`,
    { url: 'https://x.test/feed' },
  );
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'A & B ship');
  assert.equal(items[0].url, 'https://x.test/a?x=1&y=2');
  assert.equal(items[0].summary, 'One & two.');
  assert.deepEqual(items[0].tags, ['research']);
  assert.equal(items[1].url, 'https://x.test/c');
  assert.equal(items[1].summary, '');
});

test('RSS: 20,000 unclosed categories are read in under a second', () => {
  const began = performance.now();
  const [item] = parseFeed(`<rss><item><title>T</title><link>https://x.test/a</link><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate><category term="a"/>${'<category domain="https://x.test/">'.repeat(20_000)}</item></rss>`, { url: 'https://x.test/feed' });
  assert.ok(performance.now() - began < 1000);
  assert.deepEqual(item.tags, ['a']);
});

test('Atom: the alternate link, not the edit or self link', () => {
  const [item] = parseFeed(
    `<feed><entry><title>T</title><link rel="self" href="https://x.test/self"/><link rel="alternate" href="https://x.test/post"/>
     <published>2026-12-01T08:00:00Z</published><updated>2026-12-03T08:00:00Z</updated><summary>S</summary><category term="Safety"/></entry></feed>`,
    { url: 'https://x.test/atom' },
  );
  assert.equal(item.url, 'https://x.test/post');
  assert.equal(item.published, Date.UTC(2026, 11, 1, 8) / 1000);
  assert.deepEqual(item.tags, ['safety']);
});

test('a script address in a feed is dropped', () => {
  assert.deepEqual(parseFeed('<item><title>X</title><link>javascript:alert(1)</link><pubDate>2026-12-01</pubDate></item>', { url: 'https://x.test/' }), []);
});

test('plain text and clipping', () => {
  assert.equal(plain('<p>Hi<script>evil()</script> there</p> .'), 'Hi there.');
  assert.equal(clip('One sentence that is long enough here. Another one follows.', 45), 'One sentence that is long enough here.');
  assert.ok(clip('word '.repeat(100), 50).length <= 51);
  assert.equal(escXml('a\u0000<b>'), 'a&lt;b&gt;');
});

test('a page description comes from its meta tags', () => {
  assert.equal(parseDescription('<meta name="description" content="Plain"><meta property="og:description" content="It&#x27;s &amp; good">'), "It's & good");
  assert.equal(parseDescription('<p>none</p>'), '');
});

test('Next.js page data', () => {
  const html = '<script>self.__next_f.push([1,"{\\"title\\":\\"K3 \\\\\\"Pro\\\\\\"\\",\\"href\\":\\"/b/k3\\","])</script><script>self.__next_f.push([1,"\\"date\\":\\"2026-07-16\\"}"])</script>';
  const items = parsePattern(flight(html), 'https://k.test/en/', /\{"title":"(?<title>(?:[^"\\]|\\.)*)","href":"(?<url>[^"]+)","date":"(?<date>[^"]+)"/g, { json: true });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'K3 "Pro"');
  assert.equal(items[0].url, 'https://k.test/b/k3');
});

test('JSON objects in a page: those inside another are left out on request', () => {
  const ids = (outer) => objects('x{"id":1,"more":{"id":2}}y{"id":3}z{"id":4', /\{"id":/g, outer).map((o) => o.id);
  assert.deepEqual([ids(false), ids(true)], [[1, 2, 3], [1, 3]]);
});

test('Hugging Face: variants of a release become one entry', () => {
  assert.equal(familyOf('Qwen4-35B-A3B-Instruct-FP8'), 'Qwen4');
  assert.equal(familyOf('gemma-4-12b-it-qat-q4_0-gguf'), 'gemma-4');
  assert.equal(familyOf('DeepSeek-V4.1-Flash'), 'DeepSeek-V4.1-Flash');
  const m = (id, createdAt, extra = {}) => ({ id, createdAt, tags: ['license:apache-2.0'], pipeline_tag: 'text-generation', ...extra });
  const items = parseHub(
    JSON.stringify([
      m('Org/New-8B-FP8', '2026-12-02T00:00:00Z'),
      m('Org/New-8B', '2026-12-01T00:00:00Z'),
      m('Org/New-70B-Instruct', '2026-12-03T00:00:00Z'),
      m('Org/Other', '2026-12-01T00:00:00Z', { tags: ['license:other'] }),
      m('Org/New-8B-DFlash', '2026-12-01T00:00:00Z'),
      m('Org/New-8B-NVFP4', '2026-12-20T00:00:00Z', { pipeline_tag: undefined }),
    ]),
  );
  assert.equal(items.length, 2);
  assert.equal(items[0].url, 'https://huggingface.co/Org/New-8B');
  assert.match(items[0].summary, /Apache 2\.0 license\. 4 versions/);
  assert.match(items[1].summary, /Custom license/);
});

test('Hugging Face: the license is the first one a release names, if it names one', () => {
  const summary = (...tags) => parseHub(JSON.stringify(tags.map((t, i) => ({ id: `Org/New${['', '-FP8', '-GGUF'][i]}`, createdAt: `2026-12-0${i + 1}T00:00:00Z`, tags: t }))))[0].summary;
  assert.equal(summary([]), 'Model with downloadable weights.');
  assert.equal(summary(['license:unknown']), 'Model with downloadable weights.');
  assert.equal(summary(['license:other']), 'Model with downloadable weights. Custom license.');
  assert.equal(summary([], ['license:mit'], ['license:other']), 'Model with downloadable weights. MIT license. 3 versions uploaded, including New-FP8.');
});

test('Hugging Face: 20,000 models, or an id of 100,000 characters, are read in under a second', () => {
  const m = (id) => ({ id, createdAt: '2026-12-01T00:00:00Z' });
  const began = performance.now();
  assert.equal(parseHub(JSON.stringify(Array.from({ length: 20_000 }, (_, i) => m(`Org/a${i}x`)))).length, 2000);
  assert.deepEqual(parseHub(JSON.stringify([m(`${'a'.repeat(100_000)}/New`), m('Org/New')])).map((i) => i.url), ['https://huggingface.co/Org/New']);
  assert.ok(performance.now() - began < 1000);
});

test('fifty model names of 20,000 characters, one stage mark after another, lose their marks in under a second', () => {
  const name = `x${'-it'.repeat(6666)}`;
  const began = performance.now();
  const families = Array.from({ length: 50 }, () => familyOf(name));
  assert.ok(performance.now() - began < 1000);
  assert.deepEqual(families, Array(50).fill('x'));
});

test('text: hyphens, marks inside a word, comments', () => {
  assert.equal(plain('GPT\u20116.3 Astra'), 'GPT-6.3 Astra');
  assert.equal(plain('grok-image-2.<wbr class="x"/>0 and l<!-- -->ocked <b>ch</b>ats'), 'grok-image-2.0 and locked chats');
  assert.equal(plain('<li>One</li><li>Two</li>'), 'One Two');
  assert.ok(clip(`${'a'.repeat(239)}\u{1F600} and more`).isWellFormed());
  assert.ok(escXml('a\ud83d').isWellFormed());
});

test('text: a word that starts with a mark keeps the space before it', () => {
  assert.equal(plain('An SDK for .NET, <a href="/a">notes</a>, and <code>.docx</code> files .'), 'An SDK for .NET, notes, and .docx files.');
  assert.equal(plain('<h3>Slack</h3><p>!ask or <a href="/b">?model=x</a>, now up to .008 s !</p>'), 'Slack !ask or ?model=x, now up to .008 s!');
  assert.equal(plain('<span>GEN-1</span><span>.6</span> on x<a href="/c">.ai</a> : out'), 'GEN-1.6 on x.ai: out');
});

test('clipping stops at the end of a sentence, not inside a number or a quote', () => {
  const first = 'A sentence that is long enough to stand alone.';
  for (let max = first.length; max < 75; max += 1) assert.equal(clip(`${first} GPT version 3.5 is out now, and more follows.`, max), first, `${max}`);
  assert.equal(clip(`${first} It ends here. More.`, 61), `${first} It ends here.`);
  assert.equal(clip('これは一つの文です。'.repeat(40)), 'これは一つの文です。'.repeat(24));
  assert.equal(clip('「はい。」と言った。つぎの文が続く。', 10), '「はい。」と言った。');
  assert.equal(clip('「はい。」と言った。つぎの文が続く。', 9), '「はい。」と言った…');
});

test('a page states its own date', () => {
  assert.equal(parsePublished('<script>{"datePublished": "2026-12-02T17:00:00+00:00"}</script>')?.published, Date.UTC(2026, 11, 2, 17) / 1000);
  assert.equal(parsePublished('<p>none</p>'), null);
});

test('a hosted model counts once, the first time the list names it', () => {
  const row = (id, date, releases, attributes = '') => `<tr${attributes}>\n<td><span id="${id}">${date}</span></td>\n\n<td>\n${releases}\n</td>\n</tr>\n`;
  const body = `<Tab title="All releases" id="latest"><table><tbody>
${row('december-8-2026', '2026-12-08', `<div className="font-semibold">\`qwen3.7-flash\`</div>
<div className="mt-1">qwen3.7-flash is now available with the US deployment scope in US (Virginia).</div>
<div className="mt-4 font-semibold">[qwen-audio-3.1-understanding](/models/a)</div>
<div className="mt-1">Now available with the International deployment scope. An audio-language model.</div>
<div>[Tokyo region launched](/regions)</div>`)}
${row('july-25-2026', '2026-07-25', `<div className="font-semibold">[qwen3.7-flash](/models/b)<br />[qwen3.7-flash-2026-07-15](/models/b#h-1)</div>
<div className="mt-1">The Flash model series.</div>`, ' className="align-top"')}
${row('march-31-2026', '2026-03-31', '<div>[QwenCloud launched](/changelog/platform)</div>')}
</tbody></table></Tab>
<Tab title="Singapore" id="Singapore"><table><tbody>
<tr><td>2026-12-08</td><td>[qwen-audio-3.1-understanding](/models/a)</td><td>International</td></tr>
</tbody></table></Tab>`;
  const items = firstListing(body, { url: 'https://x.test/models.md' });
  assert.deepEqual(items.map((i) => i.title), ['qwen3.7-flash, qwen3.7-flash-2026-07-15', 'qwen-audio-3.1-understanding']);
  // the key decides the id: a new one would list every stored model again
  assert.deepEqual([items[1].key, items[1].url, items[1].summary], ['december-8-2026-qwen-audio-3-1-understanding', 'https://x.test/models#december-8-2026', 'Now available with the International deployment scope. An audio-language model.']);
});

test('two long model names of one day that start alike are two models', () => {
  const release = (end) => `<div className="font-semibold">qwen-audio-3.0-asr-flash-streaming-large-model-${end}</div>`;
  const items = firstListing(`<Tab title="All"><tr><td id="december-8-2026">2026-12-08</td><td>${release('a')}${release('b')}</td>`, { url: 'https://x.test/models.md' });
  assert.equal(new Set(items.map((i) => i.key)).size, 2);
});
