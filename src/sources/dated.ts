/** Changelogs whose entries are titled with a date or a month. The title of
 *  each announcement comes from the text under the date. */
import { absolute, item, matches, MAX_ITEMS, present } from '../parse.ts';
import type { RawItem, Source } from '../types.ts';
import { cut, decodeEntities, parseDate, plain, plainMarkdown } from '../util.ts';
import { keyOf, mintlifyUpdates, slug, textAt, titled } from './shared.ts';

// --- feeds ---

interface FeedEntry {
  label: string;
  link: string;
  pubDate: string;
  tags: string[];
  html: string;
}

function between(s: string, open: string, close: string): string {
  const from = s.indexOf(open);
  if (from < 0) return '';
  const to = s.indexOf(close, from + open.length);
  return to < 0 ? '' : s.slice(from + open.length, to);
}

function field(xml: string, name: string): string {
  const raw = between(xml, `<${name}>`, `</${name}>`).trim();
  return raw.startsWith('<![CDATA[') ? raw.slice(9).replace(/\]\]>$/, '') : decodeEntities(raw);
}

/** The newest entries of a feed. Some feeds go back years, and some repeat
 *  every element's text in base64 attributes, most of their megabytes. */
function entries(body: string, max = 100): FeedEntry[] {
  return body
    .split('<item>', max + 1)
    .slice(1)
    .map((chunk) => {
      const xml = chunk.replace(/ fve-[a-z0-9-]+="[^"<>]*"/g, '');
      return {
        label: cut(plain(field(xml, 'title')), 300),
        link: field(xml, 'link').trim(),
        pubDate: field(xml, 'pubDate'),
        tags: xml.split('<category>').slice(1).map((c) => plain((c.split('</category>')[0] ?? '').replace(/<!\[CDATA\[|\]\]>/g, '')).toLowerCase()),
        html: (field(xml, 'content:encoded') || field(xml, 'description')).slice(0, 200_000),
      };
    });
}

/** The day of an entry: from its title, or, when the title is a month, the
 *  day the feed gives, if that falls in the same month. A later one is the
 *  day of an edit. */
function dayOf(label: string, pubDate: string): string {
  if (parseDate(label)) return label;
  const day = new Date(Date.parse(pubDate));
  if (!Number.isFinite(day.valueOf())) return '';
  const iso = day.toISOString().slice(0, 10);
  const month = parseDate(label.replace(/^([A-Za-z]+) (\d{4})$/, '$1 1, $2'));
  // a title with words is a title, dated by the feed
  if (!month) return /[a-z]/i.test(label) ? iso : '';
  return new Date(month.published * 1000).toISOString().slice(0, 7) === iso.slice(0, 7) ? iso : '';
}

const isDate = (label: string): boolean => parseDate(label) !== null || /^[A-Za-z]+ \d{4}$/.test(label) || /^\d{4}$/.test(label);

interface Block {
  kind: 'head' | 'p' | 'li';
  level: number;
  html: string;
}

/** Most blocks read from one entry. Real entries have up to 60. */
const MAX_BLOCKS = 200;

/** The headings, paragraphs and outer list items of an entry, in order. */
function blocks(html: string): Block[] {
  const out: Block[] = [];
  let lists = 0;
  let skip = 0;
  let open: Block | null = null;
  let from = 0;
  const close = (to: number): void => {
    if (open) open.html += ` ${html.slice(from, to)}`;
  };
  for (const m of html.matchAll(/<(\/?)(h[1-6]|p|li|ul|ol|table|pre)\b[^<>]*>/gi)) {
    if (out.length === MAX_BLOCKS) break;
    const end = m[1] === '/';
    const name = (m[2] ?? '').toLowerCase();
    const at = m.index ?? 0;
    close(at);
    from = at + m[0].length;
    if (name === 'table' || name === 'pre') {
      skip = Math.max(0, skip + (end ? -1 : 1));
      open = null;
    } else if (name === 'ul' || name === 'ol') {
      lists = Math.max(0, lists + (end ? -1 : 1));
      open = null;
    } else if (end) {
      // a paragraph that ends inside a list item leaves the item open
      if (name !== 'p' || open?.kind !== 'li') open = null;
    } else if (skip === 0 && lists <= 1 && !(name === 'p' && open?.kind === 'li')) {
      open = { kind: name === 'li' ? 'li' : name === 'p' ? 'p' : 'head', level: name[0] === 'h' ? Number(name[1]) : 0, html: '' };
      out.push(open);
    } else if (lists > 1) {
      open = null;
    }
  }
  return out.filter((b) => plain(b.html));
}

/** The bold words a block starts with, without the colon or dash after them. */
function lead(html: string): { title: string; rest: string } | null {
  const s = html.trim();
  if (!s.startsWith('<strong>')) return null;
  const inner = between(s, '<strong>', '</strong>');
  const title = plain(inner).replace(/[:.]$/, '').trim();
  return title ? { title, rest: plain(s.slice(inner.length + 17)).replace(/^[-–—:.\s]+/, '') } : null;
}

interface Piece {
  title: string;
  summary: string;
}

/** The announcements of one entry. A heading is the title, unless a list of
 *  items that each start in bold follows it: then it is the name of a product
 *  and the items are the announcements. `level` is the lowest heading that can
 *  be a title. */
function pieces(html: string, level: number): Piece[] {
  const all = blocks(html);
  const out: Piece[] = [];
  // the block before the list that the current item is in
  let above: Block | undefined;
  all.forEach((b, i) => {
    const next = all[i + 1];
    if (b.kind !== 'li' || all[i - 1]?.kind !== 'li') above = all[i - 1];
    if (b.kind === 'head') {
      if (b.level > level) return;
      const title = plain(b.html).replace(/^[^\p{L}\p{N}]+/u, '');
      if (next && next.kind !== 'head' && !(next.kind === 'li' && lead(next.html))) out.push({ title, summary: plain(next.html) });
      return;
    }
    const bold = lead(b.html);
    if (!bold) return;
    // bold items below a paragraph or a lower heading are details of the
    // announcement above them
    if (above && (above.kind !== 'head' || above.level > level)) return;
    if (b.kind === 'p' && (above || bold.rest)) return;
    out.push({ title: bold.title, summary: bold.rest || (b.kind === 'p' && next ? plain(next.html) : '') });
  });
  if (out.length > 0) return out;
  const first = all.find((b) => b.kind !== 'head');
  return first ? [titled(plain(first.html))] : [];
}

/** Feeds of entries titled with dates. `name` shortens a title. */
const datedFeed =
  (opts: { level?: number; name?: (title: string) => string } = {}) =>
  (body: string, source: Pick<Source, 'url'>): RawItem[] => {
    const name = opts.name ?? ((title: string) => title.replace(/`/g, ''));
    return present(
      entries(body).flatMap((e) => {
        const day = dayOf(e.label, e.pubDate);
        const link = absolute(e.link, source.url);
        if (!day || !link) return [];
        if (!isDate(e.label)) return [item({ url: link, title: name(e.label), date: day, summary: plain(blocks(e.html).find((b) => b.kind !== 'head')?.html ?? ''), tags: e.tags }, source.url)];
        return pieces(e.html, opts.level ?? 3).map((p) =>
          item(
            {
              // the link of a month or of a shared page points at the words
              url: parseDate(e.label) && !link.includes('/changelog#') ? link : textAt(link.split('#')[0] ?? '', p.title),
              key: keyOf(`${e.label} ${p.title}`),
              title: name(p.title),
              date: day,
              summary: p.summary,
              tags: e.tags,
            },
            source.url,
          ),
        );
      }),
    );
  };

/** Deepgram lists every language in its titles. The list is in the text too. */
const withoutList = (title: string): string =>
  title
    .replace(/,? Plus (?:Improved|Updated) Models.*$/, '')
    .replace(/^(.{12,60}?): (?:[A-Z][\w ()]*, ){3}.*$/, '$1');

const CLAUDE = /Claude [A-Z][a-z]+ \d+(?:\.\d+)?/;
const CLAUDE_LAUNCH = /^We[’']ve launched (Claude [A-Z][a-z]+ \d+(?:\.\d+)?)(?: \([^()]*\))?(?: and (Claude [A-Z][a-z]+ \d+(?:\.\d+)?))?/;

/** The Claude Platform feed names every entry "Claude Platform release notes"
 *  and the day. Launches and retirements of models get the titles the Claude
 *  changelog gives them, so the two entries merge. Everything else is titled
 *  with its first sentence. */
function claudeNotes(body: string, source: Pick<Source, 'url'>): RawItem[] {
  return present(
    entries(body, 250).flatMap((e) => {
      const day = e.label.split(' — ')[1] ?? '';
      return blocks(e.html).map((b) => {
        const text = plain(b.html);
        const t = titled(text);
        const model = CLAUDE.exec(text)?.[0];
        const launch = CLAUDE_LAUNCH.exec(text);
        const second = launch?.[2] ?? /\balso launched (Claude [A-Z][a-z]+ \d+(?:\.\d+)?)/.exec(text)?.[1];
        let title = t.title;
        if (launch) title = [launch[1], second].filter(Boolean).join(' and ');
        else if (model && /^We[’']ve retired the Claude/.test(text)) title = `${model} is now retired`;
        else if (model && /^We(?:[’']ve)? announced the deprecation of the Claude/.test(text)) title = `${model} is now deprecated`;
        return item({ url: e.link, key: keyOf(`${day} ${t.title}`), title, date: day, summary: title === t.title ? t.summary : text }, source.url);
      });
    }),
  );
}

// --- Markdown ---

const DATE_LINE = /^(?:#{2,4} |\*\*)?([A-Z][a-z]{2,8} \d{1,2}, \d{4}|\d{4}[-.]\d{2}[-.]\d{2})(?:\*\*)?(?: — (.+))?$/;
/** A line that holds one link and nothing else, such as "Learn more". */
const LINK_LINE = /^[^\p{L}\p{N}[\]]*\[[^[\]]*\]\([^()]*\)$/u;

/** Markdown whose entries start with a line that is a date. The title follows
 *  the date, or is the first line below it. With `heading`, each heading of
 *  that level below a date is an announcement. */
const datedMarkdown =
  (opts: { heading?: number } = {}) =>
  (body: string, source: Pick<Source, 'url' | 'page'>): RawItem[] => {
    const page = source.page ?? source.url;
    const mark = opts.heading ? `${'#'.repeat(opts.heading)} ` : '';
    const out: { day: string; title: string; url: string; text: string }[] = [];
    let day = '';
    let open: (typeof out)[number] | null = null;
    let code = false;
    const start = (raw: string): void => {
      const link = /^\[([^[\]]+)\]\((#[^()\s]+)\)$/.exec(raw);
      const bold = /^\*\*([^*]+)\*\*/.exec(raw.replace(/^[-*] /, ''));
      const title = plainMarkdown(link?.[1] ?? bold?.[1] ?? raw);
      open = { day, title, url: link ? `${page}${link[2]}` : textAt(page, title), text: '' };
      out.push(open);
    };
    for (const line of body.split('\n')) {
      if (out.length === MAX_ITEMS) break;
      const s = line.trim().slice(0, 2000);
      if (s.startsWith('```')) code = !code;
      if (!s || code || s.startsWith('```')) continue;
      const date = DATE_LINE.exec(s);
      if (date) {
        day = date[1] ?? '';
        open = null;
        if (date[2]) start(date[2]);
        continue;
      }
      if (!day) continue;
      if (mark ? s.startsWith(mark) : !open) {
        start(s.replace(/^#+ /, ''));
        continue;
      }
      const now = open as (typeof out)[number] | null;
      if (!now) continue;
      const own = /^\[Permanent link\]\(([^()\s]+)\)$/.exec(s);
      if (own) now.url = own[1] ?? now.url;
      else if (now.text.length < 400 && !s.startsWith('#') && !LINK_LINE.test(s)) now.text += ` ${plainMarkdown(s)}`;
    }
    return present(out.map((o) => item({ url: o.url, key: keyOf(`${o.day} ${o.title}`), title: o.title, date: o.day, summary: o.text }, page)));
  };

/** Z.ai writes "GLM-5.3 新一代旗舰模型上线". A colon after the name lets the entry
 *  merge with the English one, which is titled with the name alone. */
const bigmodel = (body: string, source: Source): RawItem[] =>
  datedMarkdown()(body, source).map((i) => ({ ...i, title: i.title.replace(/^(GLM-[\w.-]+) (?=\S*(?:新一代|原生))/, '$1：') }));

/** Mistral's release notes in the index of its docs: "- [Title](address.md):
 *  2026-12-03 · What's new · Vibe Work". The address is of a text copy of the
 *  page. A line can end at the address, and then its date is in the address. */
function mistralNotes(body: string, source: Pick<Source, 'url'>): RawItem[] {
  return present(
    matches(body, /^ *- \[([^\n]+?)\]\((\/resources\/release-notes\/(\d{4}-\d\d-\d\d)?[\w.-]*)\.md\)(?:: (\d{4}-\d\d-\d\d)(?: · ([^\n]*))?)?$/gm).map((m) =>
      item({ url: m[2] ?? '', title: m[1] ?? '', date: m[4] ?? m[3] ?? '', tags: (m[5] ?? '').toLowerCase().split(/ · |, /).filter(Boolean) }, source.url),
    ),
  );
}

/** PixVerse's table of a date and a sentence. */
function pixverseTable(body: string, source: Pick<Source, 'url' | 'page'>): RawItem[] {
  const page = source.page ?? source.url;
  return present(
    matches(body, /^\| *(\d{4}-\d\d-\d\d) *\|([^|\n]+)\|/gm).map((m) => {
      const t = titled(plainMarkdown((m[2] ?? '').trim()));
      return item({ url: textAt(page, t.title), key: keyOf(`${m[1]} ${t.title}`), title: t.title, date: m[1] ?? '', summary: t.summary }, page);
    }),
  );
}

/** Inworld's blocks. Text after the last closed one is left out. */
const inworld = (body: string, source: Source): RawItem[] => 
  // the page gives each update the id of its title, not of its date
  mintlifyUpdates(body, source).map((i) => ({ ...i, url: i.url.replace(/#.*$/, `#${slug(i.title)}`) }));

// --- sources ---

const has =
  (yes: RegExp, no?: RegExp) =>
  (i: RawItem): boolean =>
    yes.test(i.title) && !no?.test(i.title);
const not =
  (no: RegExp) =>
  (i: RawItem): boolean =>
    !no.test(i.title);

/** Models of other companies that a platform offers. */
const OTHERS = /\b(?:gpt|claude|gemini|gemma|deepseek|glm|kimi|qwen\d?|grok|llama|minimax|muse|nova (?:pro|lite)|clef|seedance|seedream|kling|veo|sora|wan|meshy|topaz|ray)\b/i;

export const DATED: readonly Source[] = [
  {
    id: 'anthropic-platform', lab: 'anthropic', name: 'Claude Platform release notes', url: 'https://platform.claude.com/docs/en/release-notes/feed.xml', page: 'https://platform.claude.com/docs/en/release-notes/overview',
    parse: claudeNotes, type: 'api', hosts: ['platform.claude.com'],
    // prices, limits and features are on the Claude changelog under other titles
    keep: has(/^Claude [A-Z][a-z]+ [\d.]+(?: and Claude [A-Z][a-z]+ [\d.]+| is now (?:retired|deprecated))?$|^We[’']ve removed /),
  },
  {
    id: 'mistral-notes', lab: 'mistral', name: 'Release notes', url: 'https://docs.mistral.ai/llms.txt', page: 'https://docs.mistral.ai/resources/release-notes',
    parse: mistralNotes, type: 'product', describe: 'markdown', hosts: ['docs.mistral.ai'], keep: not(/\b(?:SDK|CLI|datasets?|evaluations|tracing|visualizer|secrets|expiration|permissions|filtering|reasoning effort|webhooks|voxtral 3 audio|simpler|apps in|granularity|GLM)\b|^MAI-/i),
  },
  {
    id: 'zai-cn', lab: 'zai', name: 'Release notes (in Chinese)', url: 'https://docs.bigmodel.cn/cn/update/new-releases.md', page: 'https://docs.bigmodel.cn/cn/update/new-releases',
    parse: bigmodel, type: 'api', hosts: ['docs.bigmodel.cn'], keep: has(/GLM|Cog|模型|价格|下线|发布/),
  },
  { id: 'thinking-machines-tinker', lab: 'thinking-machines', name: 'Tinker changelog', url: 'https://tinker-docs.thinkingmachines.ai/changelog/index.md', page: 'https://tinker-docs.thinkingmachines.ai/changelog/', parse: datedMarkdown(), type: 'product', hosts: ['tinker-docs.thinkingmachines.ai'], keep: has(/Inkling|public beta|generally available|deprecat|pricing|new optimizer/i, OTHERS) },
  { id: 'perplexity-api', lab: 'perplexity', name: 'API changelog', url: 'https://docs.perplexity.ai/docs/resources/changelog/rss.xml', page: 'https://docs.perplexity.ai/docs/resources/changelog', parse: datedFeed(), type: 'api', hosts: ['docs.perplexity.ai'], keep: has(/\b(?:Hydra|Guardian|Sonar|pplx-)|\bpublic beta|generally available|^[\w ]+API: \w+ tool$/i, /\b(?:limit|rate)\b|\b(?:gpt|claude|gemini|deepseek|glm|kimi|grok)\b/i) },
  { id: 'black-forest-labs-notes', lab: 'black-forest-labs', name: 'Model release notes', url: 'https://docs.bfl.ai/release-notes/rss.xml', page: 'https://docs.bfl.ai/release-notes', parse: datedFeed({ level: 2 }), type: 'model', hosts: ['bfl.ai', 'bfl.ml'], keep: has(/^(?:Announcing )?FLUX/, /Limit\b|Agent Skills|Output\b|MCP|API\b/i) },
  { id: 'runway-api', lab: 'runway', name: 'API changelog, own models', url: 'https://docs.dev.runwayml.com/changelog.xml', page: 'https://docs.dev.runwayml.com/changelog/', parse: datedFeed(), type: 'api', hosts: ['docs.dev.runwayml.com'], keep: has(/\b(?:Gen-\d|Aleph|Act-\w+|Characters|Runway (?:API|MCP|Dev plugin)|Model Router)/) },
  { id: 'lightricks-api', lab: 'lightricks', name: 'LTX API changelog', url: 'https://docs.ltx.io/changelog.rss', page: 'https://docs.ltx.io/changelog', parse: datedFeed({ level: 2 }), type: 'api', hosts: ['docs.ltx.io'], keep: (i) => !/^\w+ now /.test(i.summary) && !/\b(?:keyframes|inputs?|idempotent|color space|aspect ratios?|placement|date|1440p|4K|720p|audio-to-video|duration|domain|fps|limits?|webhooks?)\b/i.test(i.title) },
  { id: 'decart-changelog', lab: 'decart', name: 'Changelog, models', url: 'https://docs.platform.decart.ai/changelog/rss.xml', page: 'https://docs.platform.decart.ai/changelog', parse: datedFeed(), type: 'model', dateFirstSeen: true, hosts: ['docs.platform.decart.ai'], keep: has(/^(?:Lucy|Oasis)\b/, /is now the latest/) },
  { id: 'krea-changelog', lab: 'krea', name: 'Changelog', url: 'https://www.krea.ai/docs/changelog.md', page: 'https://www.krea.ai/docs/changelog', parse: datedMarkdown({ heading: 2 }), type: 'product', hosts: ['krea.ai'], keep: has(/^(?!Faster|More|Smarter)[A-Z][a-z]+(?: [A-Z][A-Za-z]+){1,2}$|^Krea (?:\d|\w+ is|for|plugin)\b.*(?:open|public|live|the default image model|out of beta|ChatGPT$|TouchDesigner)|^Flux\.1 Krea/, OTHERS) },
  { id: 'stability-ai-notes', lab: 'stability-ai', name: 'API release notes', url: 'https://docs.stability.ai/release-notes.md', page: 'https://docs.stability.ai/release-notes', parse: datedMarkdown(), type: 'api', hosts: ['docs.stability.ai'] },
  { id: 'world-labs-notes', lab: 'world-labs', name: 'Marble release notes', url: 'https://docs.worldlabs.ai/marble/release-notes.md', page: 'https://docs.worldlabs.ai/marble/release-notes', parse: datedMarkdown(), type: 'model', hosts: ['docs.worldlabs.ai'], keep: has(/\bMarble \d/) },
  { id: 'pixverse-api', lab: 'pixverse', name: 'API changelog', url: 'https://docs.platform.pixverse.ai/changelog-2394996m0.md', page: 'https://docs.platform.pixverse.ai/changelog-2394996m0', parse: pixverseTable, type: 'api', hosts: ['docs.platform.pixverse.ai'], keep: has(/\b[VC]\d|Released|endpoint/, /Usage|Query/) },
  { id: 'twelve-labs-notes', lab: 'twelve-labs', name: 'Release notes', url: 'https://docs.twelvelabs.io/docs/get-started/release-notes.rss', page: 'https://docs.twelvelabs.io/docs/get-started/release-notes', parse: datedFeed(), type: 'api', hosts: ['docs.twelvelabs.io'], keep: has(/\b(?:Pegasus|Marengo) [\d.]+ has|^Introducing (?:Pegasus|Marengo|Jockey)|generally available|\bplan$|new billing/) },
  { id: 'elevenlabs-changelog', lab: 'elevenlabs', name: 'API changelog', url: 'https://elevenlabs.io/docs/changelog.rss', page: 'https://elevenlabs.io/docs/changelog', parse: datedFeed({ level: 4 }), type: 'api', hosts: ['elevenlabs.io'], keep: has(/^(?:[A-Z][\w&]*(?: [A-Z][\w&]*)* v\d[\d.]*(?: \w+)?(?: and [\w .]+)?(?: API(?: support)?)?|Eleven Realtime.*|Realtime Translation|Video to Music|(?:SDKs for|Lower) .+|[\w ,]+ (?:Finetunes|Provenance|generation) APIs?|[\w ]+ generally available)$|\bmore languages for\b|\bon Eleven v\d/, /SDK v|\b(?:GPT|Sora|Seedance|LLMs?)\b/) },
  {
    id: 'cartesia-changelog', lab: 'cartesia', name: 'Changelog', url: 'https://docs.cartesia.ai/llms.txt', page: 'https://docs.cartesia.ai/changelog',
    // each year has its own page, and the index names them
    follow: (body) => {
      const year = Math.max(...[...body.matchAll(/https:\/\/docs\.cartesia\.ai\/changelog\/(\d{4})\b/g)].map((m) => Number(m[1])));
      return Number.isFinite(year) ? `https://docs.cartesia.ai/changelog/${year}/rss.xml` : null;
    },
    parse: datedFeed(), type: 'api', dateFirstSeen: true, hosts: ['docs.cartesia.ai'], keep: has(/\bmodel\b|\b(?:Sonic|Ink)[- ]\d|^Bring your own|^Deprecation:|generally available/i),
  },
  { id: 'deepgram-changelog', lab: 'deepgram', name: 'Changelog', url: 'https://developers.deepgram.com/changelog.rss', page: 'https://developers.deepgram.com/changelog', parse: datedFeed({ level: 2, name: withoutList }), type: 'api', hosts: ['developers.deepgram.com'], keep: has(/^(?:Nova-\d(?: \w+)?:? (?:Adds|Expands|Speech-to-Text)|Nova-\d Medical Multilingual|Flux TTS (?:adds \d|is generally available$))|^(?:\w+ )?endpoint now generally available$|^Nova-\d \w+ Expands|^(?!Improved|Updated)[\w-]+ is Generally Available$/i) },
  { id: 'gradium-notes', lab: 'gradium', name: 'Release notes', url: 'https://docs.gradium.ai/guides/release-notes.md', page: 'https://docs.gradium.ai/guides/release-notes', parse: datedMarkdown(), type: 'api', hosts: ['docs.gradium.ai'], keep: has(/\bmodels?\b|\bPhonon\b|\bbeta\b|^Voice (?:Design|Localization)$|^\d+ new languages$/i) },
  { id: 'inworld-tts', lab: 'inworld', name: 'Speech model release notes', url: 'https://docs.inworld.ai/release-notes/tts.md', page: 'https://docs.inworld.ai/release-notes/tts', parse: inworld, type: 'model', hosts: ['docs.inworld.ai'], keep: has(/\b(?:TTS|STT)[- ]?\d/) },
  { id: 'inworld-realtime', lab: 'inworld', name: 'Realtime API release notes', url: 'https://docs.inworld.ai/release-notes/realtime.md', page: 'https://docs.inworld.ai/release-notes/realtime', parse: inworld, type: 'api', hosts: ['docs.inworld.ai'], keep: has(/\(beta\)|generally available|deprecat|retire/i) },
  { id: 'hume-ai-decisions', lab: 'hume-ai', name: 'Audio Decisions API changelog', url: 'https://dev.hume.ai/audio-decisions/changelog.rss', page: 'https://dev.hume.ai/audio-decisions/changelog', parse: datedFeed(), type: 'api', hosts: ['dev.hume.ai'], keep: has(/launch|deprecat|retire|generally available|\bv\d/i) },
  { id: 'hume-ai-expression', lab: 'hume-ai', name: 'Expression Measurement API changelog', url: 'https://dev.hume.ai/expression-measurement/changelog.rss', page: 'https://dev.hume.ai/expression-measurement/changelog', parse: datedFeed(), type: 'api', hosts: ['dev.hume.ai'], keep: has(/launch|deprecat|retire|generally available|\bv\d/i) },
  { id: 'fish-audio-changelog', lab: 'fish-audio', name: 'API changelog', url: 'https://docs.fish.audio/developer-guide/getting-started/changelog/rss.xml', page: 'https://docs.fish.audio/developer-guide/getting-started/changelog', parse: (b, s) => datedFeed()(b, s).map((i) => (/[–—]/.test(i.title) ? { ...i, url: textAt(i.url.split('#')[0] ?? i.url, i.title) } : i)), type: 'api', hosts: ['docs.fish.audio'], keep: has(/general availability|\bRealtime\d|(?<![\w-])(?=[\w-]* is the default)[\w-]*?\bs\d/i, /SDK/) },
  { id: 'smallest-ai-changelog', lab: 'smallest-ai', name: 'Model changelog', url: 'https://docs.smallest.ai/changelog/models.rss', page: 'https://docs.smallest.ai/changelog/models', parse: datedFeed({ name: (t) => t.replace(/`/g, '').replace(/ released, .*$/, ' released') }), type: 'api', hosts: ['docs.smallest.ai'], keep: has(/\b(?:Electron|Lightning|Hydra|Pulse) v?\d(?:(?!\b(?:Electron|Lightning|Hydra|Pulse) v?\d).)*(?:released|on the API|preview)/i) },
  { id: 'sarvam-ai-changelog', lab: 'sarvam-ai', name: 'Changelog', url: 'https://docs.sarvam.ai/changelog.rss', page: 'https://docs.sarvam.ai/changelog', parse: datedFeed({ level: 2 }), type: 'api', hosts: ['docs.sarvam.ai'], keep: has(/^(?:Bulbul V\d (?:End of Life|for|Gen)|Saaras V\d (?:for|Gen)|Sarvam-\d+B|saaras:v\d is)|API Now Available$|^Document AI Launched|Pricing (?:Updated|for)|and Responses Are Gen/i, OTHERS) },
  { id: 'prime-intellect-changelog', lab: 'prime-intellect', name: 'Changelog', url: 'https://www.primeintellect.ai/changelog.md', page: 'https://www.primeintellect.ai/changelog', parse: datedMarkdown(), type: 'product', hosts: ['primeintellect.ai'], keep: has(/^Introducing |^Prime (?:Traces|Inference|Sandboxes|Agent, |Mega MoE:)|^[\w -]+ \(beta\)$|^Self-serve|^INTELLECT/) },
  { id: 'cognition-devin', lab: 'cognition', name: 'Devin release notes, launches', url: 'https://docs.devin.ai/release-notes/overview.md', page: 'https://docs.devin.ai/release-notes/overview', parse: datedMarkdown({ heading: 3 }), type: 'product', hosts: ['docs.devin.ai'], keep: has(/^Introducing |^SWE-\d/) },
  { id: 'poolside-notes', lab: 'poolside', name: 'Model release notes', url: 'https://docs.poolside.ai/release-notes/models/rss.xml', page: 'https://docs.poolside.ai/release-notes/models', parse: datedFeed(), type: 'model', dateFirstSeen: true, hosts: ['docs.poolside.ai'], keep: has(/^(?:Laguna|Malibu|Point)\b/) },
];

