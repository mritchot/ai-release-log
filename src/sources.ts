/** The official pages the collector reads, and how to read each one. Sources
 *  earlier in the list win when two publish the same address. Patch releases
 *  of coding tools are left out: they would outnumber everything else. */
import { flight, item, matches, MAX_ITEMS, objects, parseFeed, parsePattern, present } from './parse.ts';
import { arr, firstSentence, hub, keyOf, mintlifyUpdates, rec, str, textAt, titled } from './sources/shared.ts';
import { DATED } from './sources/dated.ts';
import { FEEDS } from './sources/feeds.ts';
import { HUBS } from './sources/hubs.ts';
import { PAGES_A } from './sources/pages-a.ts';
import { PAGES_B } from './sources/pages-b.ts';
import type { RawItem, Source } from './types.ts';
import { MAX_TEXT, parseDate, plain, plainMarkdown, drop, enclosed } from './util.ts';

export { firstSentence, mintlifyUpdates };

// --- Anthropic ---

function claudeChangelog(body: string): RawItem[] {
  return present(
    objects(flight(body), /\{"_id":"[^"]+"/g)
      .filter((o) => o.publishedDate && o.slug)
      .map((o) =>
        item(
          {
            url: `https://claude.com/changelog/${str(o.slug)}`,
            title: str(o.title),
            date: str(o.publishedDate),
            summary: arr(o.summary)
              .flatMap((b) => arr(rec(b).children).map((c) => str(rec(c).text)))
              .join(' '),
            tags: [str(rec(o.stage).name), ...arr(o.products).map((p) => str(rec(p).name)), ...arr(o.models).map((m) => `model:${str(rec(m).name)}`)]
              .filter(Boolean)
              .map((t) => t.toLowerCase()),
          },
          'https://claude.com/',
        ),
      ),
  );
}

function anthropicArticles(body: string): RawItem[] {
  return present(
    objects(flight(body), /\{"_id":"[^"]+"/g)
      // listed articles carry both fields; related-article stubs do not
      .filter((o) => o.publishedOn && o._updatedAt)
      .map((o) => {
        const linked = str(o.linkedUrl);
        return item(
          {
            url: linked || `/${str(o.articleType) || 'news'}/${str(rec(o.slug).current)}`,
            title: str(o.title),
            date: str(o.publishedOn).slice(0, 10),
            summary: str(o.summary) || str(o.seoDescription),
            tags: [...arr(o.newsCategories).map(str), str(rec(o.topicTag).name), ...arr(o.cardTeams).map((t) => str(rec(t).title))].filter(Boolean).map((t) => t.toLowerCase()),
          },
          'https://www.anthropic.com/',
        );
      }),
  );
}

// --- OpenAI ---

const OPENAI_SKIP_PATH = /openai\.com\/(?:business|academy|ads|form|policies|stories|webinars?)\b/;
const OPENAI_SKIP_TAG = new Set(['startup', 'story', 'webinar', 'webinars', 'guides', 'ai adoption', 'openai academy', 'openai on openai', 'customer story', 'customer stories', 'applied ai']);
/** Customer stories that carry no label. */
const OPENAI_STORY = /^(?!.*\bOpenAI (?:and|expands|extends|acquires|joins)\b)\S+(?: \S+){0,2} (?:brings ChatGPT|(?:widens|expands) access to (?:GPT|OpenAI))|^How \S+(?: \S+){0,2} is reimagining/;

function openaiAlignment(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const out: (RawItem | null)[] = [];
  for (const [m, inner = ''] of enclosed(drop(body, /<script\b/, /<\/script>/), /<a (?=[^<>]*href="(\/safety-alignment\/[^"/]+\/)")[^<>]*>/, /<\/a>/)) {
    const date = /<time dateTime="(\d{4}-\d\d-\d\d)/i.exec(inner)?.[1] ?? '';
    const texts = [...drop(inner, /<time/i, /<\/time>/i).matchAll(/>([^<>]+)</g)].map((t) => plain(t[1] ?? '')).filter(Boolean);
    out.push(item({ url: m[1] ?? '', title: texts[0] ?? '', date, summary: texts[1] ?? '' }, source.url));
  }
  return present(out);
}

// --- Markdown changelogs ---

/** "## December 16, 2026 {#anchor}" sections of "* **Title**: text". */
export function googleChangelog(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const page = source.url.replace(/\.md$/, '');
  const out: (RawItem | null)[] = [];
  for (const s of body.split(/^## /m).slice(1)) {
    const head = /^([A-Z][a-z]{2,8} \d{1,2}, \d{4})(?:\s*\{#([^}]{1,200})\})?/.exec(s);
    if (!head) continue;
    for (const raw of s.slice(head[0].length).split(/^(?:\*|-)\s+/m).slice(1)) {
      if (out.length === MAX_ITEMS) return present(out);
      const text = plainMarkdown(raw.replace(/\s+/g, ' ')).replace(/^Release of /, '');
      const bold = plainMarkdown(/^\*\*(.+?)\*\*/.exec(raw.replace(/\s+/g, ' '))?.[1] ?? '').replace(/:$/, '');
      const rest = text.slice(bold.length).replace(/^[:.\s]+/, '');
      // a heading that does not say what is deprecated gives way to the text
      const t = !bold || bold.length >= 140 ? titled(text) : /^deprecat(?:ion announcement|ed parameters)$/i.test(bold) ? titled(rest) : { title: bold, summary: rest };
      out.push(item({ url: head[2] ? `${page}#${head[2]}` : textAt(page, head[1] ?? ''), key: keyOf(`${head[1]} ${t.title}`), title: t.title, date: head[1] ?? '', summary: t.summary }, page));
    }
  }
  return present(out);
}

/** "## Date: 2026-12-14" sections of "### Title" blocks. */
export function deepseekUpdates(body: string): RawItem[] {
  const page = 'https://api-docs.deepseek.com/updates/';
  const out: (RawItem | null)[] = [];
  for (const s of body.split(/^## Date: /m).slice(1)) {
    const date = s.slice(0, 10);
    for (const b of s.split(/^### /m).slice(1)) {
      if (out.length === MAX_ITEMS) return present(out);
      const [head = '', ...rest] = b.split('\n');
      const title = plainMarkdown(head);
      const first = rest.join('\n').trim().split(/\n\s*\n/)[0] ?? '';
      out.push(item({ url: `${page}#date-${date}`, key: keyOf(`${date} ${title}`), title: /deepseek/i.test(title) ? title : `DeepSeek: ${title}`, date, summary: plainMarkdown(first) }, page));
    }
  }
  return present(out);
}

/** The first tab of QwenCloud's release table, which covers every region: one
 *  row a day, and in it a line of model names and a text for each release. */
function releaseTable(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const page = source.url.replace(/\.md$/, '');
  const table = (body.split('<Tab title="')[1] ?? '').split('</tbody>')[0] ?? '';
  const out: (RawItem | null)[] = [];
  for (const row of table.split(/<tr\b[^<>]*>/).slice(1)) {
    const day = /\bid="([a-z0-9-]{1,40})">(\d{4}-\d\d-\d\d)</.exec(row);
    if (!day) continue;
    for (const release of row.split(/<div className="[^"]*\bfont-semibold">/).slice(1)) {
      if (out.length === MAX_ITEMS) return present(out);
      const end = release.indexOf('</div>');
      const title = plainMarkdown(release.slice(0, Math.max(end, 0)).replace(/<br ?\/>/g, ', '));
      out.push(item({ url: `${page}#${day[1]}`, key: keyOf(`${day[1]} ${title}`), title, date: day[2] ?? '', summary: plainMarkdown(release.slice(end).split(/<\/td>|<div(?: className="mt-4")?>/)[0] ?? '') }, page));
    }
  }
  return present(out);
}

/** Each model the first time the list names it. Later items repeat it for
 *  another snapshot. */
export function firstListing(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const seen = new Set<string>();
  return releaseTable(body, source)
    .sort((a, b) => a.published - b.published)
    .filter((i) => {
      const names = i.title.split(',').map((n) => n.trim().toLowerCase().replace(/-\d{4}-\d\d-\d\d$/, ''));
      const fresh = names.some((n) => !seen.has(n));
      names.forEach((n) => seen.add(n));
      return fresh;
    });
}

/** "**2026-08-26**", a title line, then the text. */
export function datedBlocks(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const page = source.url.replace(/\.md$/, '');
  return present(
    matches(body, /^\*\*(\d{4}-\d\d-\d\d)\*\*\n\n(.+?)\n\n([\s\S]*?)(?=^\*\*\d{4}-|(?![\s\S]))/gm).map((m) => {
      const title = plainMarkdown(m[2] ?? '');
      return item({ url: textAt(page, title), key: keyOf(`${m[1]} ${title}`), title, date: m[1] ?? '', summary: plainMarkdown(m[3] ?? '') }, page);
    }),
  );
}

function minimaxModels(body: string, source: Pick<Source, 'url'>): RawItem[] {
  return present(
    matches(body, /^#### (.+)\n\n> \[card\] \[([^\]]+)\]\(([^)\n]+)\)\n>\n((?:> ?.*\n?)+)/gm).map((m) =>
      item({ url: m[3] ?? '', title: m[2] ?? '', date: m[1] ?? '', summary: plainMarkdown((m[4] ?? '').replace(/^> ?/gm, '')) }, source.url),
    ),
  );
}

// --- HTML lists ---

function texts(html: string): string[] {
  return [...html.matchAll(/>([^<>]+)</g)].map((t) => plain(t[1] ?? '')).filter(Boolean);
}

export function spacexsiNews(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const html = drop(body, /<!--/, /-->/);
  const out: (RawItem | null)[] = [];
  for (const [m, row = ''] of enclosed(html, /<a data-track="news\.previous"(?=[^<>]*href="(\/news\/[^"]+)")[^<>]*>/, /<\/a>/)) {
    out.push(
      item(
        {
          url: m[1] ?? '',
          title: enclosed(row, /text-pretty(?:(?!text-pretty)[^"])*">/, /<\/span>/)[0]?.[1] ?? '',
          date: /<time dateTime="([\d-]{8,10})"/i.exec(row)?.[1] ?? '',
          tags: [plain(/md:pr-4">((?:(?!md:pr-4">)[^<])+)</.exec(row)?.[1] ?? '').toLowerCase()].filter(Boolean),
        },
        source.url,
      ),
    );
  }
  // the newest posts are cards, each dated by the time element before it
  const times = /<time dateTime="([\d-]{8,10})"/gi;
  let time = times.exec(html);
  let before = '';
  for (const [m, card = ''] of enclosed(html, /<a data-track="news\.(?!previous)[a-z]+"(?=[^<>]*href="(\/news\/[^"]+)")[^<>]*>/, /<\/a>/)) {
    for (; time && time.index + time[0].length <= m.index; time = times.exec(html)) before = time[1] ?? '';
    const own = /<time dateTime="([\d-]{8,10})"/i.exec(card)?.[1];
    out.push(item({ url: m[1] ?? '', title: enclosed(card, /sr-only">: /, /<\/span>/)[0]?.[1] ?? '', date: own ?? before }, source.url));
  }
  return present(out);
}

export function grokNews(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const out: (RawItem | null)[] = [];
  for (const [m, inner = ''] of enclosed(body, /<a data-track="news\.(list|card|featured)\.[^"]*"(?=[^<>]*? href="([^"]+)")[^<>]*>/, /<\/a>/)) {
    const t = texts(`>${inner}<`);
    const at = t.findIndex((x) => /^\d{1,2} [A-Z][a-z]{2} 20\d\d$/.test(x));
    if (at < 0) continue;
    const rest = t.filter((x, i) => i !== at && !/^(?:Read|read|\d+ min)$/.test(x));
    // every layout gives the product, the title and, except on cards, a summary
    const [product = '', title = '', summary = ''] = rest;
    out.push(item({ url: m[2] ?? '', title, date: t[at] ?? '', summary, tags: [product.toLowerCase()] }, source.url));
  }
  return present(out);
}

export function grokNotes(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const out: (RawItem | null)[] = [];
  let year = new Date().getUTCFullYear();
  // in January the page still opens with December, without a year
  const opening = /<h2 id="[^"]+"[^<>]*>\s*([A-Z][a-z]+)/.exec(body)?.[1] ?? '';
  if ((parseDate(`${opening} 1, ${year}`)?.published ?? 0) > Date.now() / 1000) year -= 1;
  let month = 12;
  let day = '';
  const token =
    /<h2 id="[^"]+"[^<>]*>((?:(?!<h[23] id=")[\s\S]){0,2000}?)<\/h2>|<div class="relative">([A-Z][a-z]{2,8} \d{1,2})(?:,? ?(\d{4}))?|<h3 id="([^"]+)"[^<>]*>((?:(?!<h[23] id=")[\s\S]){0,2000}?)<\/h3>(?:\s|<\/span>)*(?:<p[^<>]*>((?:(?!<h[23] id=")[\s\S]){0,20000}?)<\/p>)?/g;
  for (const m of body.matchAll(token)) {
    if (out.length === MAX_ITEMS) break;
    if (m[1] !== undefined) {
      const head = /^([A-Z][a-z]+)(?: (\d{4}))?/.exec(plain(m[1]));
      const n = head ? (parseDate(`${head[1]} 1, 2000`)?.published ?? 0) : 0;
      const next = n ? new Date(n * 1000).getUTCMonth() + 1 : month;
      if (head?.[2]) year = Number(head[2]);
      else if (next > month) year -= 1;
      month = next;
      day = '';
    } else if (m[2] !== undefined) {
      day = `${m[2]}, ${m[3] ?? year}`;
    } else if (day) {
      out.push(item({ url: `#${m[4]}`, title: plain(m[5] ?? ''), date: day, summary: m[6] ?? '' }, source.url));
    }
  }
  return present(out);
}

/** A card's link and date, then the first heading after them and the
 *  paragraph after the heading. */
const META_HEAD = /<a (?=[^<>]*href="(\/blog\/[^"]+)")[^<>]*><div class="[^"]*metadata"><time dateTime="(\d{4}-\d\d-\d\d)">[^<]*<\/time>/g;
const META_TAIL = /<h[23][^<>]*>((?:(?!<h[23])[\s\S])*?)<\/h[23]>(?:<p[^<>]*>((?:(?!<h[23])[\s\S])*?)<\/p>)?/y;

function metaResearch(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const out: (RawItem | null)[] = [];
  for (const card of body.split('</a>')) {
    const text = card.slice(-12_000);
    const head = new RegExp(META_HEAD);
    const heading = /<h[23]/g;
    const tail = new RegExp(META_TAIL);
    // each heading is read once, however many links come before it
    const tails = new Map<number, RegExpExecArray | null>();
    let from = Infinity;
    let at = Infinity;
    for (let m = head.exec(text); m; m = head.exec(text)) {
      const end = head.lastIndex;
      if (end < from || end > at) {
        heading.lastIndex = from = end;
        at = heading.exec(text)?.index ?? Infinity;
      }
      let t = tails.get(at);
      if (t === undefined && at < Infinity) {
        tail.lastIndex = at;
        t = tail.exec(text);
        tails.set(at, t);
      }
      if (!t) {
        head.lastIndex = m.index + 1;
        continue;
      }
      out.push(item({ url: m[1] ?? '', date: m[2] ?? '', title: t[1] ?? '', summary: t[2] }, source.url));
      head.lastIndex = at + t[0].length;
    }
  }
  return present(out);
}

function wordpress(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const list = JSON.parse(body) as unknown;
  return present(
    arr(list).map((p) => {
      const o = rec(p);
      return item(
        { url: str(o.link), title: str(rec(o.title).rendered), date: `${str(o.date_gmt)}Z`, summary: str(rec(o.excerpt).rendered), tags: arr(o.tags).map((t) => `tag:${String(t)}`) },
        source.url,
      );
    }),
  );
}

function geminiApp(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const out: (RawItem | null)[] = [];
  for (const card of body.split(/<h2 class="_releaseNoteCardTitle[^"]*">/).slice(1)) {
    const date = /^(\d{4}\.\d\d\.\d\d)/.exec(card)?.[1] ?? '';
    for (const f of card.split(/<h3 class="_featureTitle[^"]*">/).slice(1)) {
      if (out.length === MAX_ITEMS) return present(out);
      const title = plain(f.split('</h3>')[0] ?? '');
      out.push(item({ url: textAt(source.url, title), key: keyOf(`${date} ${title}`), title, date, summary: enclosed(f, /<b>What:<\/b>/, /<\/p>/)[0]?.[1] ?? '' }, source.url));
    }
  }
  return present(out);
}

function deepseekNews(body: string): RawItem[] {
  return parsePattern(
    flight(body),
    'https://www.deepseek.com/en/news/',
    /\{"title":"(?<title>(?:[^"\\]|\\.)*)","date":"(?<date>\d{4}-\d\d-\d\d)","description":"(?<summary>(?:[^"\\]|\\.)*)","slug":"(?<url>[^"]+)"(?=[^{}]*"locale":"en")/g,
    { json: true },
  ).map((i) => ({ ...i, url: `${i.url}/` }));
}

const kimiList = (dateKey: string) => (body: string): RawItem[] =>
  parsePattern(
    flight(body),
    'https://www.kimi.com/',
    new RegExp(`\\{"id":"[^"]+","title":"(?<title>(?:[^"\\\\]|\\\\.)*)","description":"(?<summary>(?:[^"\\\\]|\\\\.)*)"(?:(?!"href":")[^{}])*?"href":"(?<url>[^"]+)"[^{}]*?"${dateKey}":"(?<date>\\d{4}-\\d\\d-\\d\\d)"`, 'g'),
    { json: true },
  );

function zhipu(body: string): RawItem[] {
  return present(
    objects(flight(body), /\{"id":\d+,"title_zh":/g)
      .filter((o) => o.category === 'blog')
      .map((o) => {
        // stored as midnight in Beijing
        const day = new Date(Date.parse(str(o.createAt)) + 8 * 3600_000);
        return item(
          {
            url: str(o.externalUrl_en) || `https://www.zhipuai.cn/en/research/${String(o.id)}`,
            title: str(o.title_en) || str(o.title_zh),
            date: Number.isFinite(day.valueOf()) ? day.toISOString().slice(0, 10) : '',
            summary: str(o.resume_en),
          },
          'https://www.zhipuai.cn/',
        );
      }),
  );
}

function minimaxInvestor(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const out: (RawItem | null)[] = [];
  for (const [m, card = ''] of enclosed(body, /<a (?=[^<>]*aria-label="([^"]+)")[^<>]*href="(https:\/\/www\.minimax\.io\/(?:blog|news)\/[^"]+)"><article/, /<\/article>/)) {
    out.push(
      item(
        {
          url: m[2] ?? '',
          title: m[1] ?? '',
          date: plain(/<time[^<>]*>([^<]+)<\/time>/.exec(card)?.[1] ?? ''),
          summary: enclosed(card, /<p [^<>]*>/, /<\/p>/)[0]?.[1] ?? '',
          // the blog is technical; the rest is company news
          tags: />Blog<\/span>/.test(card) ? ['research'] : [],
        },
        source.url,
      ),
    );
  }
  return present(out);
}

/** The text of a JavaScript string, from what stands between its quotes. */
const literal = (inner: string): string =>
  inner.slice(0, MAX_TEXT).replace(/\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|u\{([\da-fA-F]{1,5})\}|([\s\S]))/g, (_, x?: string, u?: string, point?: string, c = '') => {
    const hex = x ?? u ?? point;
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return c === 'n' ? '\n' : /[bfrtv0]/.test(c) ? ' ' : c;
  });

function stepfunNews(body: string): RawItem[] {
  return present(
    [...body.matchAll(/\{slug:"([^"]+)",date:"(\d{4}-\d\d-\d\d)",dateLabel:"[^"]*",title:"((?:[^"\\]|\\.)*)"(?:(?!\{slug:)[\s\S])*?blocks:\[\{t:"p",md:(?:"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\[\s\S])*)`)/g)].map((m) =>
      item({ url: `/news/${m[1]}`, title: literal(m[3] ?? ''), date: m[2] ?? '', summary: plainMarkdown(literal(m[4] ?? m[5] ?? '')) }, 'https://www.stepfun.com/'),
    ),
  );
}

// --- the list ---

/** Posts without a category are customer stories, but for these. */
const OPENAI_UNTAGGED = /\b(?:distillation|misuse|safety|alignment)\b|^Introducing /i;

const AMAZON_MODEL = /\b(?:Amazon Nova|Nova (?:\d|Act|Sonic|Lite|Pro|Micro|Premier|Omni|Canvas|Reel|Forge)|Ergo|Chronos-\d|Mitra-v\d|Amazon Titan|Amazon AGI)\b/;
/** Leaves out round-ups, tips and customer galleries. */
const GOOGLE_NEWS = (i: RawItem): boolean => !/\btips\b|prompts to try|trends|AI (?:news|updates) we announced|\bways to\b|see what \d+/i.test(i.title);
const GOOGLE_MODEL = /\b(?:\w*gemma|timesfm|tabfm|\w+fm|magenta|gemini|open model)\b/i;
const QWEN_OWN = /^(?:qwen|qwq|qvq|wan|happywan|happyoyster|z-image|fun-|cosyvoice|tongyi)/i;

export const SOURCES: readonly Source[] = [
  // Anthropic
  { id: 'anthropic-news', lab: 'anthropic', name: 'News', url: 'https://www.anthropic.com/news', parse: anthropicArticles, type: 'company', hosts: ['anthropic.com', 'claude.com'] },
  { id: 'anthropic-research', lab: 'anthropic', name: 'Research', url: 'https://www.anthropic.com/research', parse: anthropicArticles, type: 'research', hosts: ['anthropic.com'] },
  { id: 'anthropic-changelog', lab: 'anthropic', name: 'Claude changelog', url: 'https://claude.com/changelog', parse: claudeChangelog, type: 'product', hosts: ['claude.com'] },
  // the feed runs a day behind the page and has no summaries or stages; it
  // keeps the titles coming if the page changes its markup
  { id: 'anthropic-changelog-feed', lab: 'anthropic', name: 'Claude changelog feed', url: 'https://claude.com/changelog/rss.xml', page: 'https://claude.com/changelog', parse: parseFeed, type: 'product', hosts: ['claude.com'] },
  { id: 'anthropic-circuits', lab: 'anthropic', name: 'Transformer Circuits', url: 'https://transformer-circuits.pub/feed.xml', page: 'https://transformer-circuits.pub/', parse: parseFeed, type: 'research', hosts: ['transformer-circuits.pub'] },
  // OpenAI
  {
    id: 'openai-news', lab: 'openai', name: 'News', url: 'https://openai.com/news/rss.xml', page: 'https://openai.com/news/', parse: parseFeed, type: 'company', hosts: ['openai.com'],
    keep: (i) => !OPENAI_SKIP_PATH.test(i.url) && !OPENAI_STORY.test(i.title) && !i.tags.some((t) => OPENAI_SKIP_TAG.has(t)) && (i.tags.length > 0 || OPENAI_UNTAGGED.test(i.title)),
  },
  { id: 'openai-alignment', lab: 'openai', name: 'Safety and alignment', url: 'https://openai.com/safety-alignment/', parse: openaiAlignment, type: 'safety', hosts: ['openai.com'] },
  {
    id: 'openai-release-notes', lab: 'openai', name: 'Release notes for ChatGPT, Codex and the API', url: 'https://openai.com/products/release-notes/rss.xml', page: 'https://openai.com/products/release-notes', parse: parseFeed, type: 'product', hosts: ['openai.com'],
    // weekly lists of small app fixes
    keep: (i) => !/^(?:Codex app|ChatGPT for \w+) updates?\b/i.test(i.title),
  },
  hub('openai', 'openai'),
  // Google
  { id: 'google-deepmind', lab: 'google', name: 'Google DeepMind blog', url: 'https://deepmind.google/blog/rss.xml', page: 'https://deepmind.google/blog/', parse: parseFeed, type: 'research', hosts: ['deepmind.google', 'blog.google'], describe: true, pageDate: true },
  { id: 'google-models', lab: 'google', name: 'The Keyword: Gemini models', url: 'https://blog.google/innovation-and-ai/models-and-research/gemini-models/rss/', page: 'https://blog.google/innovation-and-ai/models-and-research/gemini-models/', parse: parseFeed, type: 'product', hosts: ['blog.google'], keep: (i) => GOOGLE_NEWS(i) && !/\bIntensive$/.test(i.title) },
  {
    id: 'google-ai', lab: 'google', name: 'The Keyword: AI', url: 'https://blog.google/innovation-and-ai/technology/ai/rss/', page: 'https://blog.google/innovation-and-ai/technology/ai/', parse: parseFeed, type: 'product', hosts: ['blog.google'],
    keep: (i) => GOOGLE_NEWS(i) && !/changing the game for/i.test(i.title) && !i.tags.some((t) => ['google ads', 'analytics', 'global network'].includes(t)),
  },
  {
    id: 'google-research', lab: 'google', name: 'Google Research blog, model posts', url: 'https://research.google/blog/rss/', page: 'https://research.google/blog/', parse: parseFeed, type: 'research', hosts: ['research.google'],
    keep: (i) => GOOGLE_MODEL.test(i.title),
  },
  { id: 'google-api', lab: 'google', name: 'Gemini API changelog', url: 'https://aistudio.google.com/docs/changelog.md', page: 'https://aistudio.google.com/docs/changelog', parse: googleChangelog, type: 'api', hosts: ['aistudio.google.com'] },
  { id: 'google-app', lab: 'google', name: 'Gemini app release notes', url: 'https://gemini.google/us/release-notes/?hl=en', parse: geminiApp, type: 'product', hosts: ['gemini.google'] },
  { id: 'google-gemma', lab: 'google', name: 'Gemma releases', url: 'https://gemma.ai/models/releases.md', page: 'https://gemma.ai/models/releases', parse: googleChangelog, type: 'model', openWeights: true, hosts: ['gemma.ai'] },
  hub('google', 'google', { name: 'Gemma and research weights on Hugging Face', keep: (i) => GOOGLE_MODEL.test(i.title) }),
  // Meta
  { id: 'meta-research', lab: 'meta', name: 'Meta AI Research', url: 'https://research.meta.ai/', parse: metaResearch, type: 'research', hosts: ['research.meta.ai'], describe: true },
  {
    id: 'meta-newsroom', lab: 'meta', name: 'Newsroom, AI posts', url: 'https://about.fb.com/wp-json/wp/v2/posts?per_page=50&_fields=id,date_gmt,link,title,excerpt,tags', page: 'https://about.fb.com/news/', parse: wordpress, type: 'company', hosts: ['about.fb.com'],
    keep: (i) => /\b(?:AI|Muse|Llama|superintelligence)\b/i.test(i.title) && !/\bSmall Business Owners\b/i.test(i.title),
  },
  hub('meta', 'meta-models'),
  // SpaceX Super Intelligence
  { id: 'spacexsi-news', lab: 'spacexsi', name: 'Newsroom', url: 'https://spacexsi.com/news', parse: spacexsiNews, type: 'company', hosts: ['spacexsi.com'], describe: true },
  { id: 'spacexsi-grok', lab: 'spacexsi', name: 'Grok news', url: 'https://grok.com/news', parse: grokNews, type: 'product', hosts: ['grok.com'], keep: (i) => !/Economic Impact|MarketScape|named a Leader|\b(?:accounting team|sales teammate|data scientist)\b/i.test(i.title), describe: true },
  { id: 'spacexsi-api', lab: 'spacexsi', name: 'API release notes', url: 'https://docs.grok.com/developers/release-notes', parse: grokNotes, type: 'api', hosts: ['docs.grok.com'] },
  { id: 'spacexsi-app', lab: 'spacexsi', name: 'Grok app changelog', url: 'https://grok.com/product/grok/changelog/rss.xml', page: 'https://grok.com/product/grok/changelog', parse: parseFeed, type: 'product', hosts: ['grok.com'], keep: (i) => !/^bug fixes/i.test(i.title) },
  hub('spacexsi', 'xai-org'),
  // MiniMax
  { id: 'minimax-news', lab: 'minimax', name: 'News and blog', url: 'https://ir.minimax.io/news-events/new-releases', parse: minimaxInvestor, type: 'company', hosts: ['minimax.io'] },
  { id: 'minimax-models', lab: 'minimax', name: 'Model release notes', url: 'https://platform.minimax.io/docs/release-notes/models.md', page: 'https://platform.minimax.io/docs/release-notes/models', parse: minimaxModels, type: 'model', hosts: ['minimax.io'] },
  hub('minimax', 'MiniMaxAI'),
  // Kimi
  { id: 'kimi-blog', lab: 'kimi', name: 'Blog', url: 'https://www.kimi.com/en/blog/', parse: kimiList('date'), type: 'research', hosts: ['kimi.com'], describe: true },
  { id: 'kimi-news', lab: 'kimi', name: 'News (in Chinese)', url: 'https://www.kimi.com/news/', parse: kimiList('dateModified'), type: 'company', hosts: ['kimi.com'], keep: (i) => !/hiring|ambassador|voyager|best-practices|legal/i.test(i.url) },
  hub('kimi', 'moonshotai'),
  // Alibaba
  { id: 'alibaba-qwen', lab: 'alibaba', name: 'Qwen blog', url: 'https://qwen.ai/research/rss', page: 'https://qwen.ai/blog', parse: parseFeed, type: 'research', hosts: ['qwen.ai'] },
  {
    id: 'alibaba-models', lab: 'alibaba', name: 'QwenCloud model changelog', url: 'https://docs.qwencloud.com/changelog/models.md', page: 'https://docs.qwencloud.com/changelog/models', parse: firstListing, type: 'model', hosts: ['docs.qwencloud.com'],
    // the list also covers other labs' hosted models and repeats by region
    keep: (i) => QWEN_OWN.test(i.title) && !/deployment/i.test(i.title),
  },
  { id: 'alibaba-platform', lab: 'alibaba', name: 'QwenCloud platform updates', url: 'https://docs.qwencloud.com/changelog/platform.md', page: 'https://docs.qwencloud.com/changelog/platform', parse: mintlifyUpdates, type: 'api', hosts: ['docs.qwencloud.com'] },
  hub('alibaba', 'Qwen'),
  // Z.ai
  { id: 'zai-blog', lab: 'zai', name: 'Blog', url: 'https://www.zhipuai.cn/en/research', parse: zhipu, type: 'research', hosts: ['z.ai', 'zhipuai.cn'] },
  { id: 'zai-api', lab: 'zai', name: 'API release notes', url: 'https://docs.z.ai/release-notes/new-released.md', page: 'https://docs.z.ai/release-notes/new-released', parse: datedBlocks, type: 'model', hosts: ['docs.z.ai'] },
  hub('zai', 'zai-org'),
  // DeepSeek
  { id: 'deepseek-updates', lab: 'deepseek', name: 'API change log', url: 'https://api-docs.deepseek.com/updates.md', page: 'https://api-docs.deepseek.com/updates/', parse: deepseekUpdates, type: 'api', hosts: ['api-docs.deepseek.com'] },
  { id: 'deepseek-news', lab: 'deepseek', name: 'News', url: 'https://www.deepseek.com/en/news/', parse: deepseekNews, type: 'company', hosts: ['deepseek.com'] },
  hub('deepseek', 'deepseek-ai'),
  // StepFun
  {
    id: 'stepfun-news', lab: 'stepfun', name: 'News (in Chinese)', url: 'https://www.stepfun.com/news', parse: stepfunNews, type: 'company', hosts: ['stepfun.com'],
    // the list is data inside the site's script, whose name changes
    follow: (body) => /src="(https:\/\/www\.stepfun\.com\/assets\/index-[^"]+\.js)"/.exec(body)?.[1] ?? null,
  },
  hub('stepfun', 'stepfun-ai'),
  // Amazon
  { id: 'amazon-aws', lab: 'amazon', name: 'AWS What’s New, model posts', url: 'https://aws.amazon.com/about-aws/whats-new/recent/feed/', page: 'https://aws.amazon.com/new/', parse: parseFeed, type: 'api', hosts: ['aws.amazon.com'], keep: (i) => AMAZON_MODEL.test(i.title) },
  { id: 'amazon-news', lab: 'amazon', name: 'Amazon news, AI posts', url: 'https://www.aboutamazon.com/rss/feed.rss?tag=artificial-intelligence', page: 'https://www.aboutamazon.com/news/tag/artificial-intelligence', parse: parseFeed, type: 'company', hosts: ['aboutamazon.com'], keep: (i) => AMAZON_MODEL.test(i.title) },
  { id: 'amazon-science', lab: 'amazon', name: 'Amazon Science', url: 'https://www.amazon.science/index.rss', page: 'https://www.amazon.science/', parse: parseFeed, type: 'research', hosts: ['amazon.science'], keep: (i) => AMAZON_MODEL.test(i.title) },
  hub('amazon', 'Amazon-FMR'),

  // Beyond the frontier group: labs with a feed or a model list that needs no
  // parser of its own.
  { id: 'mistral-news', lab: 'mistral', name: 'News', url: 'https://mistral.ai/news/rss', page: 'https://mistral.ai/news/', parse: parseFeed, type: 'company', hosts: ['mistral.ai'] },
  hub('mistral', 'mistralai'),
  { id: 'cohere-changelog', lab: 'cohere', name: 'API changelog', url: 'https://docs.cohere.com/changelog.rss', page: 'https://docs.cohere.com/changelog', parse: parseFeed, type: 'api', hosts: ['cohere.com'] },
  { id: 'ai2-blog', lab: 'ai2', name: 'Blog', url: 'https://allenai.org/rss.xml', page: 'https://allenai.org/blog', parse: parseFeed, type: 'research', hosts: ['allenai.org'] },
  { id: 'inclusionai-blog', lab: 'inclusionai', name: 'Blog', url: 'https://www.inclusion-ai.org/blog/rss.xml', page: 'https://www.inclusion-ai.org/blog', parse: parseFeed, type: 'research', hosts: ['inclusion-ai.org'] },
  // probes and adapters made from other labs' models stay out
  hub('inclusionai', 'inclusionAI', { url: 'https://huggingface.co/api/models?author=inclusionAI&sort=createdAt&direction=-1&limit=150', keep: (i) => !/singprobe|ubtree|^(?:deepseek|glm|qwen|gpt)\b/i.test(i.title) }),
  { id: 'apple-research', lab: 'apple', name: 'Machine Learning Research', url: 'https://machinelearning.apple.com/rss.xml', page: 'https://machinelearning.apple.com/', parse: parseFeed, type: 'research', hosts: ['machinelearning.apple.com'] },
  { id: 'sakana-blog', lab: 'sakana', name: 'Blog', url: 'https://sakana.ai/feed.xml', page: 'https://sakana.ai/blog/', parse: parseFeed, type: 'research', hosts: ['sakana.ai'] },
  { id: 'elevenlabs-blog', lab: 'elevenlabs', name: 'Blog', url: 'https://elevenlabs.io/blog/rss.xml', page: 'https://elevenlabs.io/blog', parse: parseFeed, type: 'product', hosts: ['elevenlabs.io'], keep: (i) => !i.tags.some((t) => /^(?:customer stories|impact|resources)$/.test(t)) && !/\bhow\b|\bguide\b|\bbest\b|\btips\b|\bwhat (?:is|are)\b/i.test(i.title) },
  hub('tencent', 'tencent', { url: 'https://huggingface.co/api/models?author=tencent&sort=createdAt&direction=-1&limit=150', keep: (i) => !/^(?:qwen|rosetta)|dspine/i.test(i.title) }),
  hub('xiaomi', 'XiaomiMiMo'),
  hub('thinking-machines', 'thinkingmachines'),
  hub('reflection', 'reflection'),
  {
    id: 'nvidia-blog', lab: 'nvidia', name: 'Developer blog, model launches', url: 'https://developer.nvidia.com/blog/feed/', page: 'https://developer.nvidia.com/blog/', parse: parseFeed, type: 'model', hosts: ['developer.nvidia.com'],
    keep: (i) => i.tags.includes('news') && /^(?:introducing |new )?(?:nvidia )?(?:nemotron|cosmos|gr00t|alpamayo|parakeet)\b/i.test(i.title),
  },
  hub('nvidia', 'nvidia', { url: 'https://huggingface.co/api/models?author=nvidia&search=nemotron&sort=createdAt&direction=-1&limit=150', keep: (i) => /nemotron/i.test(i.title) }),
  { id: 'microsoft-research', lab: 'microsoft', name: 'Microsoft Research blog', url: 'https://www.microsoft.com/en-us/research/feed/', page: 'https://www.microsoft.com/en-us/research/blog/', parse: parseFeed, type: 'research', hosts: ['microsoft.com'], keep: (i) => !/\/research\/podcast\//.test(i.url) },

  // a lab's posts come before its changelogs, and those before its uploads
  ...FEEDS,
  ...PAGES_A,
  ...PAGES_B,
  ...DATED,
  ...HUBS,
];
