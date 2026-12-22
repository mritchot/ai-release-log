/** Labs whose news page has no feed, the best known first. Most pages hand
 *  their posts to the browser as JSON; the rest are read from the markup. */
import { flight, item, MAX_ITEMS, present } from '../parse.ts';
import type { RawItem, Source } from '../types.ts';
import { isoDay, plain, plainMarkdown } from '../util.ts';
import { arr, keyOf, rec, str, textAt } from './shared.ts';

type Page = Pick<Source, 'url'>;
type Fields = Parameters<typeof item>[0];

// --- readers ---

/** JSON objects that begin where `start` matches, without those inside one
 *  already read. The budget keeps a broken page as cheap as a good one. */
function rows(text: string, start: RegExp): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let next = 0;
  let budget = text.length * 3;
  for (const m of text.matchAll(start)) {
    const from = m.index ?? 0;
    if (from < next) continue;
    if (budget <= 0) break;
    let depth = 0;
    let quoted = false;
    let i = from;
    for (; i < text.length; i += 1) {
      const c = text[i];
      if (quoted) {
        if (c === '\\') i += 1;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === '{') depth += 1;
      else if (c === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    budget -= i - from;
    try {
      out.push(rec(JSON.parse(text.slice(from, i + 1))));
      next = i + 1;
    } catch {
      // not an object on its own
    }
  }
  return out;
}

const read = (start: RegExp, fields: (o: Record<string, unknown>) => Fields | null, data: (body: string) => string = flight) => (body: string, source: Page): RawItem[] =>
  present(
    rows(data(body), start).map((o) => {
      const f = fields(o);
      return f ? item(f, source.url) : null;
    }),
  );

const raw = (body: string): string => body;

/** Text of a field, where Next.js writes "$undefined" for none. */
const text = (v: unknown): string => {
  const s = str(v);
  return s.startsWith('$') ? '' : s;
};

/** Midnight in the lab's own zone is a day, not a time. */
const day = (v: unknown): string => str(v).slice(0, 10);

/** Where a field starts, and the text that ends it. */
type Part = readonly [open: RegExp, close: string];

interface Card {
  /** What each card starts with, and what ends it. */
  from: string;
  to: string;
  url?: Part;
  title?: Part;
  date?: Part;
  summary?: Part;
  tag?: Part;
}

const HREF: Part = [/\bhref="/, '"'];
const HEADING: Part = [/<h[1-6]\b[^<>]*>/, '</h'];
const TIME: Part = [/<time\b[^<>]*\bdatetime="/i, '"'];
/** "Dec 16, 2026" as the text of an element. */
const SPELLED: Part = [/>\s*(?=[A-Z][a-z]{2,8}\.? \d{1,2}, 20\d\d)/, '<'];

/** Longest card read. */
const MAX_CARD = 12_000;

function part(card: string, [open, close]: Part): string {
  const m = open.exec(card);
  if (!m) return '';
  const from = m.index + m[0].length;
  const to = card.indexOf(close, from);
  return to < 0 ? '' : card.slice(from, to);
}

const cards = (c: Card) => (body: string, source: Page): RawItem[] =>
  present(
    body.split(c.from).slice(1, MAX_ITEMS + 1).map((chunk) => {
      const card = chunk.slice(0, MAX_CARD).split(c.to, 1)[0] ?? '';
      const url = part(card, c.url ?? HREF);
      if (!url) return null;
      const date = plain(part(card, c.date ?? TIME));
      return item(
        {
          url,
          title: part(card, c.title ?? HEADING),
          date: /^\d{4}-/.test(date) ? day(date) : date,
          summary: c.summary ? part(card, c.summary) : '',
          // "Research & Insights" is two labels
          tags: c.tag ? plain(part(card, c.tag)).toLowerCase().split(' & ').filter(Boolean) : [],
        },
        source.url,
      );
    }),
  );

// --- labs ---

const anthropicPosts = read(/\{"_id":"[^"]+","_type":"article"/g, (o) =>
  // links to related posts on other topics have no edit time
  o._updatedAt
    ? { url: text(o.linkedUrl) || `/${text(o.articleType) || 'engineering'}/${str(rec(o.slug).current)}`, title: str(o.title), date: day(o.publishedOn), summary: text(o.summary) || text(o.seoDescription) }
    : null,
);

/** Dates are midnight in Beijing. Some titles run over two lines. */
const seedPosts = read(
  /\{"ArticleMeta":\{/g,
  (o) => {
    const meta = rec(o.ArticleMeta);
    const en = rec(o.ArticleSubContentEn);
    const at = Number(meta.PublishDate);
    if (!str(en.TitleKey) || !Number.isFinite(at) || Math.abs(at) > 8e15) return null;
    return {
      url: `/en/blog/${str(en.TitleKey)}`,
      title: str(en.Title).split('\n').map((l) => l.trim()).join(' ').replace(/([a-z]) (?=Introducing )/, '$1 | '),
      date: new Date(at + 8 * 3_600_000).toISOString().slice(0, 10),
      summary: str(en.Abstract),
      tags: arr(meta.ResearchArea).map((a) => str(rec(a).ResearchAreaName).toLowerCase()).filter(Boolean),
    };
  },
  raw,
);

/** The page holds some posts twice, once without the subtitle. */
function coherePosts(body: string, source: Page): RawItem[] {
  const found = read(/\{"_id":"[^"]+",(?:"_type":"blogPost",)?"(?:authorReferences|body)"/g, (o) => ({
    url: `/${str(rec(o.slug).current)}`,
    title: str(o.title).replace(/\.$/, ''),
    date: str(o.date),
    summary: text(o.subtitle),
    tags: arr(o.tagReferences).flatMap((t) => arr(rec(t).tag)).map((t) => str(t).toLowerCase()).filter(Boolean),
  }))(body, source);
  return [...found.filter((i) => i.summary), ...found.filter((i) => !i.summary)];
}

/** "## 2026-09-22 MiMo-V2.6 Series Release", or "## V2.2.4（2026-12-08）" with
 *  the title in bold below it. */
function mimoUpdates(body: string, source: Page): RawItem[] {
  const page = source.url.replace(/\.md$/, '');
  return present(
    body.split(/^## /m).slice(1, MAX_ITEMS + 1).map((section) => {
      const [head = '', ...lines] = section.split('\n');
      // looked for at each dash, so a long run of digits is read once
      const day = /(?<=(\d{4}))-\d{1,2}-\d{1,2}/.exec(head);
      const date = day ? `${day[1] ?? ''}${day[0]}` : '';
      const rest = lines.map((l) => l.trim()).filter(Boolean);
      const own = plainMarkdown(head.slice(head.indexOf(date) + date.length).replace(/[()（）]/g, ''));
      const title = own || plainMarkdown(rest.shift() ?? '');
      const summary = plainMarkdown((rest.find((l) => l.startsWith('-')) ?? rest[0] ?? '').replace(/^-\s+/, '').replace(/：/g, ': '));
      return item({ url: textAt(page, own ? `${date} ${title}` : title), key: keyOf(`${date} ${title}`), title, date, summary }, page);
    }),
  );
}

const tagged = (v: unknown): string[] => arr(v).map((t) => str(t).toLowerCase()).filter(Boolean);

const reflectionPosts = read(/\{"id":"[^"]+","title":/g, (o) => ({ url: str(o.href), title: str(o.title), date: str(o.date), summary: text(o.excerpt), tags: tagged(o.tags) }));

/** Tencent's list gives each day as midnight in Beijing. */
function hyPosts(body: string): RawItem[] {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return [];
  }
  return present(
    arr(rec(rec(data).data).list).map((v) => {
      const o = rec(v);
      const at = Number(o.displayPublishTime);
      if (!Number.isFinite(at) || at <= 0) return null;
      return item({ url: `/research/${encodeURIComponent(str(o.customUrl) || String(Number(o.id)))}?langVersion=en`, title: str(o.title), date: isoDay(at + 8 * 3600), summary: plain(str(o.desc)), tags: [] }, 'https://hy.tencent.com/');
    }),
  );
}

/** The date on the board, not the day the post was entered. */
function lgPosts(body: string): RawItem[] {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return [];
  }
  return present(
    arr(rec(rec(data).data).list).map((v) => {
      const o = rec(v);
      const title = str(o.ttl).trim();
      const research = o.catgCd === 'BAAACC';
      const words = plain(str(o.cont).slice(0, 6000));
      return item(
        {
          url: `/${research ? 'blog' : 'news'}/view?seq=${Number(o.seq)}`,
          title,
          date: str(o.expsYmd).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'),
          summary: words.startsWith(title) ? words.slice(title.length) : words,
          tags: [research ? 'research' : 'news'],
        },
        'https://www.lgresearch.ai/',
      );
    }),
  );
}

const liquidPosts = read(/\{"id":"[^"]+","href":/g, (o) => ({ url: str(o.href), title: str(o.title), date: day(o.date), summary: text(o.abstract), tags: [text(o.category).toLowerCase()].filter(Boolean) }));

/** schema.org articles in the page's data. */
const schemaPosts = read(/\{"@type":"(?:NewsArticle|BlogPosting)","headline":/g, (o) => ({
  url: str(o.url),
  title: str(o.headline),
  date: day(o.datePublished),
  summary: text(o.description),
  tags: [str(o.articleSection).toLowerCase().replace(/ news$/, '')].filter(Boolean),
}));

const runwayPosts = read(/\{(?:"_id":"[^"]+",)?"title":"/g, (o) =>
  str(o.href) ? { url: str(o.href), title: str(o.title), date: day(o.date), summary: text(o.excerpt) || text(o.seoDescription), tags: [text(o.categoryLabel).toLowerCase()].filter(Boolean) } : null,
);

const bflPosts = read(/\{"(?:_id|categories)":/g, (o) =>
  str(o.publishedAt)
    ? { url: `/blog/${str(rec(o.slug).current)}`, title: str(o.title), date: day(o.publishedAt), summary: text(o.excerpt), tags: arr(o.categories).map((c) => str(rec(c).name).toLowerCase()).filter(Boolean) }
    : null,
);

/** "July 26th, 2026 - We have entered into ..." */
function ssiUpdates(body: string, source: Page): RawItem[] {
  return present(
    body.split('<div><i>').slice(1, MAX_ITEMS + 1).map((chunk) => {
      const words = plain((chunk.slice(0, MAX_CARD).split('</i>', 1)[0] ?? '').replace(/See more\s+<a\b[^<>]*>[^<>]*<\/a>\.?/, ''));
      const m = /^([A-Z][a-z]+ \d{1,2}(?:st|nd|rd|th)?, \d{4}) [-–—] (.+)$/.exec(words);
      if (!m) return null;
      const said = m[2] ?? '';
      // the updates are written as "we"
      return item({ url: textAt(source.url, words), key: keyOf(words), title: said.replace(/^We have /, 'SSI has ').replace(/^We are /, 'SSI is ').replace(/^We /, 'SSI ').replace(/\.$/, ''), date: m[1] ?? '', summary: said }, source.url);
    }),
  );
}

/** "March 10, 2026 - Updates: Official launch" in bold, then the text. */
function amiUpdates(body: string, source: Page): RawItem[] {
  return present(
    body.split('<strong><em>').slice(1, MAX_ITEMS + 1).map((chunk) => {
      const card = chunk.slice(0, MAX_CARD);
      const head = plain(card.split('</strong>', 1)[0] ?? '');
      const m = /^([A-Z][a-z]+ \d{1,2}, \d{4}) [-–—] (?:Updates?: )?(.+)$/.exec(head);
      if (!m) return null;
      const title = m[2] ?? '';
      return item({ url: textAt(source.url, head), key: keyOf(head), title: /\bAMI\b/.test(title) ? title : `AMI Labs: ${title}`, date: m[1] ?? '', summary: part(card, [/<p\b[^<>]*>/, '</p>']) }, source.url);
    }),
  );
}

// --- what is not news ---

const says = (re: RegExp) => (i: RawItem): boolean => !re.test(i.title);
const has = (i: RawItem, ...tags: string[]): boolean => i.tags.some((t) => tags.includes(t));

/** Guides, lists and customer stories. */
const GUIDE = /^how (?!we\b)|^(?:what (?:is|are)|why)\b|\bguide\b|^\d+ |\bbest \w+|\bprompts?\b|\bvs\.? /i;
/** Other companies' models offered on the lab's platform. */
const OTHERS = /\b(?:kimi|deepseek|glm|z\.ai|qwen|gpt|nemotron|llama|gemma|kling|seedance|minimax|veo|sora|claude|gemini)\b[- ]?(?:[a-z]+ )?[a-z]?\d/i;

export const PAGES_A: readonly Source[] = [
  // Anthropic
  { id: 'anthropic-engineering', lab: 'anthropic', name: 'Engineering', url: 'https://www.anthropic.com/engineering', parse: anthropicPosts, type: 'research', hosts: ['anthropic.com', 'claude.com'] },
  {
    id: 'anthropic-alignment', lab: 'anthropic', name: 'Alignment reports', url: 'https://alignment.anthropic.com/reports/', type: 'safety', hosts: ['alignment.anthropic.com'],
    parse: cards({ from: '<a ', to: '</a>', date: [/<div class="meta">\s*Published /, '<'], summary: [/<div class="description">/, '</div>'] }),
  },

  // ByteDance Seed
  { id: 'bytedance-seed-models', lab: 'bytedance-seed', name: 'Model posts', url: 'https://seed.bytedance.com/en/blog_list/models', parse: seedPosts, type: 'model', hosts: ['seed.bytedance.com'] },
  { id: 'bytedance-seed-research', lab: 'bytedance-seed', name: 'Research posts', url: 'https://seed.bytedance.com/en/blog_list/research', parse: seedPosts, type: 'research', hosts: ['seed.bytedance.com'] },

  // Microsoft AI
  {
    id: 'microsoft-ai', lab: 'microsoft', name: 'Microsoft AI news', url: 'https://microsoft.ai/blog/', type: 'company', hosts: ['microsoft.ai'],
    parse: cards({ from: '<article', to: '</article>' }), keep: says(/\btranscript\b/i),
  },

  // Cohere
  {
    id: 'cohere-blog', lab: 'cohere', name: 'Blog', url: 'https://cohere.com/blog', parse: coherePosts, type: 'company', hosts: ['cohere.com'],
    keep: (i) => has(i, 'product launch', 'company news', 'research') && !/^how cohere|^the cohere effect/i.test(i.title),
  },

  // Xiaomi
  { id: 'xiaomi-models', lab: 'xiaomi', name: 'MiMo model releases', url: 'https://mimo.mi.com/docs/en-US/updates/model.md', page: 'https://mimo.mi.com/docs/en-US/updates/model', parse: mimoUpdates, type: 'model', hosts: ['mimo.mi.com'] },
  {
    id: 'xiaomi-platform', lab: 'xiaomi', name: 'MiMo API platform updates', url: 'https://mimo.mi.com/docs/en-US/updates/feature/platform.md', page: 'https://mimo.mi.com/docs/en-US/updates/feature/platform', parse: mimoUpdates, type: 'api', hosts: ['mimo.mi.com'],
    keep: says(/\b(?:refer|refunds?|renewal|recharge|agreement|in-app|authentication|billing|download)\b/i),
  },

  // Thinking Machines Lab
  { id: 'thinking-machines-news', lab: 'thinking-machines', name: 'News', url: 'https://thinkingmachines.ai/news/', parse: cards({ from: '<a class="post-item-link"', to: '</a>' }), type: 'company', describe: true, keep: says(/\bguest post\b/i), hosts: ['thinkingmachines.ai'] },
  { id: 'thinking-machines-connectionism', lab: 'thinking-machines', name: 'Connectionism', url: 'https://thinkingmachines.ai/blog/', parse: cards({ from: '<a class="post-item-link"', to: '</a>' }), type: 'research', describe: true, hosts: ['thinkingmachines.ai'] },

  // Reflection AI
  { id: 'reflection-blog', lab: 'reflection', name: 'Blog', url: 'https://reflection.ai/blog', parse: reflectionPosts, type: 'company', hosts: ['reflection.ai'] },

  // NVIDIA
  {
    id: 'nvidia-nemotron', lab: 'nvidia', name: 'Nemotron research', url: 'https://research.nvidia.com/labs/nemotron/projects/', type: 'research', hosts: ['research.nvidia.com'],
    parse: cards({ from: '<article', to: '</article>', title: [/<a\b(?=[^<>]*\brel="permalink")[^<>]*>/, '</a>'], summary: [/<p class="archive__item-excerpt"[^<>]*>(?:\s*<p>)?/, '</p>'] }),
  },

  // Safe Superintelligence
  { id: 'safe-superintelligence-updates', lab: 'safe-superintelligence', name: 'Updates', url: 'https://ssi.inc/updates', parse: ssiUpdates, type: 'company', hosts: ['ssi.inc'] },

  // Cognition
  { id: 'cognition-blog', lab: 'cognition', name: 'Blog', url: 'https://cognition.com/blog', parse: schemaPosts, type: 'company', describe: true, keep: says(/\bguide\b|^building in\b/i), hosts: ['cognition.com'] },

  // Black Forest Labs
  { id: 'black-forest-labs-blog', lab: 'black-forest-labs', name: 'Blog', url: 'https://bfl.ai/blog', parse: bflPosts, type: 'company', keep: (i) => !has(i, 'customer stories'), hosts: ['bfl.ai'] },

  // Runway
  {
    id: 'runway-news', lab: 'runway', name: 'News', url: 'https://runway.com/news', parse: runwayPosts, type: 'company', hosts: ['runway.com'],
    keep: (i) => has(i, 'company news', 'research', 'safety', 'engineering', 'developers') && !/-summit-\d|-aif-\d|siggraph/.test(i.url) && !/\bnext phase\b|\bmedia report\b/i.test(i.title) && !GUIDE.test(i.title),
  },

  // Luma AI
  {
    id: 'luma-ai-news', lab: 'luma-ai', name: 'News', url: 'https://lumalabs.ai/news', parse: schemaPosts, type: 'company', describe: true, hosts: ['lumalabs.ai'],
    keep: (i) => has(i, 'product', 'company', 'engineering') && !/^how /i.test(i.title) && !OTHERS.test(i.title),
  },

  // Kuaishou
  {
    id: 'kuaishou-kling', lab: 'kuaishou', name: 'Kling AI product posts', url: 'https://kling.ai/blog?tab=product-features', page: 'https://kling.ai/blog', type: 'product', describe: true, hosts: ['kling.ai'],
    parse: cards({ from: '<a ', to: '</a>', url: [/\bhref="(?=\/blog\/)/, '?'], date: SPELLED }),
    keep: (i) => /^(?:introducing|announcing|meet|launching)\b|\b(?:now live|now available|is here|integrates|launch(?:es|ed)?)\b/i.test(i.title) && !GUIDE.test(i.title),
  },

  // World Labs
  {
    id: 'world-labs-blog', lab: 'world-labs', name: 'Blog', url: 'https://www.worldlabs.ai/blog', type: 'company', hosts: ['worldlabs.ai'],
    parse: cards({ from: '<a ', to: '</a>', date: SPELLED, summary: [/<\/h[1-6]>\s*<p\b[^<>]*>/, '</p>'] }),
  },

  // Liquid AI
  { id: 'liquid-ai-news', lab: 'liquid-ai', name: 'News', url: 'https://www.liquid.ai/news', parse: liquidPosts, type: 'company', describe: true, keep: (i) => has(i, 'models', 'news', 'engineering', 'research'), hosts: ['liquid.ai'] },

  // Poolside
  { id: 'poolside-blog', lab: 'poolside', name: 'Blog', url: 'https://poolside.ai/blog', parse: cards({ from: '<li class="card', to: '</li>', summary: [/<p class="sr-only"[^<>]*>/, '</p>'] }), type: 'company', hosts: ['poolside.ai'] },

  // Arcee AI
  {
    id: 'arcee-ai-blog', lab: 'arcee-ai', name: 'Blog', url: 'https://www.arcee.ai/blog', type: 'company', describe: true, hosts: ['arcee.ai'],
    parse: cards({ from: '<a ', to: '</a>', url: [/\bhref="(?=\/blog\/)/, '"'], title: [/<p\b[^<>]*>/, '</p>'], date: SPELLED, tag: [/>(?=(?:News|Models|Ecosystem|Research|Archive|Developer Tools)<)/, '<'] }),
    keep: (i) => !has(i, 'archive') && !/ x arcee\b/i.test(i.title) && !GUIDE.test(i.title),
  },

  // Tencent Hy
  {
    id: 'tencent-research', lab: 'tencent', name: 'Hy research and model launches', page: 'https://hy.tencent.com/research', parse: hyPosts, type: 'research', hosts: ['hy.tencent.com'],
    url: 'https://api.hunyuan.tencent.com/api/blog/publicList', post: '{"pageNum":1,"pageSize":30,"renderType":0,"lang":"en"}',
  },
  // LG AI Research
  {
    id: 'lg-ai-research-news', lab: 'lg-ai-research', name: 'News and research blog', page: 'https://www.lgresearch.ai/news', parse: lgPosts, type: 'company', hosts: ['lgresearch.ai'],
    url: 'https://www.lgresearch.ai/api/board/blog/list?pg=1&pgSz=20&schExpsYn=Y&schLangTp=en&sordFld=sort&sordMetd=ASC',
    keep: says(/\b(?:aimers|academy|talk concert|expert course|challenge story|connect day|research center)\b/i),
  },

  // Reka
  {
    id: 'reka-ai-news', lab: 'reka-ai', name: 'News', url: 'https://reka.ai/news', type: 'company', describe: true, hosts: ['reka.ai'],
    parse: cards({ from: '<a ', to: '</a>', url: [/\bhref="(?=\.\/news\/)/, '"'], tag: [/>(?=(?:Announcements|Research|Product|Community)\b)/, '<'] }),
    keep: (i) => !has(i, 'community') && !GUIDE.test(i.title),
  },

  // Recursive
  {
    id: 'recursive-updates', lab: 'recursive', name: 'Updates', url: 'https://recursive.com/updates', type: 'company', hosts: ['recursive.com'],
    parse: cards({ from: '<a ', to: '</a>', url: [/\bhref="(?=\.\/updates\/)/, '"'], title: [/<(?:h[1-6]|p)\b[^<>]*>(?!NEW<)/, '</'], summary: [/<p\b[^<>]*>(?=[^<>]{60})/, '</p>'] }),
  },

  // Ideogram: nearly every post is a guide; launches are filed under "Blog"
  {
    id: 'ideogram-blog', lab: 'ideogram', name: 'Blog', url: 'https://ideogram.ai/blog/', type: 'product', hosts: ['ideogram.ai'],
    parse: cards({ from: '<a class="blog-card', to: '</a>', tag: [/<span\b[^<>]*>/, '</span>'], summary: [/<p class="blog-card-excerpt"[^<>]*>/, '</p>'] }),
    keep: (i) => !has(i, 'guide', 'case study', 'tool comparison') && !/^how to\b|\bguide\b/i.test(i.title),
  },

  // AMI Labs
  { id: 'ami-labs-updates', lab: 'ami-labs', name: 'Updates', url: 'https://amilabs.xyz/updates', parse: amiUpdates, type: 'company', hosts: ['amilabs.xyz'] },
];
