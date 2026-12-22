/** Labs that publish a dated list on their own site and no feed. One reader
 *  serves nearly all of them, with a few short patterns for each site. */
import { flight, item, matches, objects, parsePattern, present } from '../parse.ts';
import type { Lab, RawItem, Source } from '../types.ts';
import { decodeEntities, enclosed, plain, plainMarkdown } from '../util.ts';
import { arr, rec, slug, str } from './shared.ts';

// --- readers ---

/** A field: group 1 of a pattern, or the text from an opener to the first
 *  close after it. The pair reads the card once where the pattern would read
 *  on from every opener that never closes. */
type Field = RegExp | readonly [open: RegExp, close: RegExp];

/** The text from a field's opener to the first close after it. The card ends
 *  at its last close first, so no opener can run past every close. */
function between(card: string, [open, close]: readonly [RegExp, RegExp]): string | undefined {
  const after = new RegExp(close.source, `${close.flags.replace('g', '')}g`);
  let end = 0;
  while (after.test(card)) end = after.lastIndex;
  return enclosed(card.slice(0, end), open, close)[0]?.[1];
}

/** Where a card starts, and where its fields are. */
interface Card {
  each: RegExp;
  url?: Field;
  title?: Field;
  date?: Field;
  summary?: Field;
  tag?: Field;
}

const HREF = /\bhref="([^"]+)"/;
const HEADING = /<h[1-6]\b[^<>]*>((?:(?!<h[1-6]\b)[\s\S])*?)<\/h[1-6]>/;
const TIME = /<time\b[^<>]*\bdatetime="([^"]+)"/i;
/** "Dec 16, 2026" or "16 December 2026" as the text of an element. */
const SPELLED = />\s*((?:[A-Z][a-z]{2,8}\.? \d{1,2}, 20\d\d)|(?:\d{1,2} [A-Z][a-z]{2,8} 20\d\d))\b/;

/** Longest card read, which also bounds the work on a broken page. */
const MAX_CARD = 12_000;

/** The day alone. Content systems store midnight in the lab's own zone, so
 *  the time they give is not when the post went out. */
function dayOf(raw: string): string {
  const s = plain(raw);
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (dotted) return `${dotted[3]}-${dotted[2]}-${dotted[1]}`;
  // "2026" above "12/08", as two elements
  const stacked = /^(\d{4}) (\d\d) ?\/ ?(\d\d)$/.exec(s);
  if (stacked) return `${stacked[1]}-${stacked[2]}-${stacked[3]}`;
  return /^\d{4}-\d\d-\d\dT/.test(s) ? s.slice(0, 10) : s;
}

const cards = (c: Card) => (body: string, source: Pick<Source, 'url'>): RawItem[] => {
  const starts = [...body.matchAll(c.each)].map((m) => m.index ?? 0);
  return present(
    starts.map((from, i) => {
      const card = body.slice(from, Math.min(starts[i + 1] ?? body.length, from + MAX_CARD));
      const read = (f: Field | undefined): string => (f instanceof RegExp ? f.exec(card)?.[1] : f && between(card, f)) ?? '';
      const url = read(c.url ?? HREF);
      const title = read(c.title ?? HEADING);
      const summary = read(c.summary);
      const tag = plain(read(c.tag)).toLowerCase();
      // an empty address would resolve to the list itself
      return url ? item({ url, title, date: dayOf(read(c.date ?? TIME)), summary: plain(summary) === plain(title) ? '' : summary, tags: tag ? [tag] : [] }, source.url) : null;
    }),
  );
};

/** The properties an Astro page hands to its scripts, where every value is
 *  wrapped as [0, value]. The pattern sees them unwrapped. */
const astro = (pattern: RegExp) => (body: string, source: Pick<Source, 'url'>): RawItem[] => {
  const out: RawItem[] = [];
  for (const m of body.matchAll(/<astro-island\b[^<>]*?\bprops="([^"]*)"/g)) {
    out.push(...parsePattern(decodeEntities(m[1] ?? '').replace(/\[0,("(?:[^"\\]|\\.)*")\]/g, '$1'), source.url, pattern, { json: true }));
  }
  return out;
};

/** JSON objects in a Next.js page's data. */
const stream = (start: RegExp, read: (o: Record<string, unknown>) => Parameters<typeof item>[0]) => (body: string, source: Pick<Source, 'url'>): RawItem[] =>
  present(objects(flight(body), start).map((o) => item(read(o), source.url)));

function speechmaticsArticles(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const json = /<script id="__NEXT_DATA__"[^<>]*>([^<]*)<\/script>/.exec(body)?.[1];
  if (!json) return [];
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  return present(
    arr(rec(rec(rec(data).props).pageProps).articles).map((a) => {
      const o = rec(a);
      return item(
        { url: `/company/articles-and-news/${str(o.slug)}`, title: str(o.listingTitle) || str(o.title), date: str(o.date).slice(0, 10), summary: str(o.description), tags: [str(rec(o.type).slug)].filter(Boolean) },
        source.url,
      );
    }),
  );
}

/** The lead posts put the link inside the title; the rest are links. */
const apodexBlog = (body: string, source: Pick<Source, 'url'>): RawItem[] => [
  ...cards({ each: /<time datetime=/g, title: /<h2\b[^<>]*>((?:(?!<h2\b)[\s\S])*?)<\/h2>/, summary: /<p\b[^<>]*>([^<>]{40,})</ })(body, source),
  ...cards({ each: /<a [^<>]*href="\.\/blog\/[^"]+"/g })(body, source),
];

/** Each card carries the whole text of its post in an attribute. */
const generalistBlog = (body: string, source: Pick<Source, 'url'>): RawItem[] =>
  cards({ each: /<a class="blog-entry"/g, date: SPELLED, summary: [/blog-entry-excerpt">/, /<\/p>/] })(body.replace(/ data-search="[^"]*"/g, ''), source);

/** "**Jev 1.16**", its date on the next line, then the changes. */
function jevReleases(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const page = source.url.replace(/\.md$/, '');
  return present(
    matches(body, /^\*\*(.+)\*\*\n\n([A-Z][a-z]+ \d{1,2}, \d{4})\n\n([\s\S]*?)(?=^\*\*|(?![\s\S]))/gm).map((m) => {
      const title = plainMarkdown(m[1] ?? '');
      return item({ url: `${page}#${slug(title)}`, title, date: m[2] ?? '', summary: plainMarkdown((m[3] ?? '').replace(/^\* Model ID.*\n/m, '')) }, page);
    }),
  );
}

// --- the list ---

export const PAGES_B_LABS: readonly Lab[] = [];

export const PAGES_B: readonly Source[] = [
  // language models
  { id: 'apodex-blog', lab: 'apodex', name: 'Blog', url: 'https://www.apodex.com/blog', parse: apodexBlog, type: 'research', hosts: ['apodex.com'] },
  { id: 'celeris-blog', lab: 'celeris', name: 'Blog', url: 'https://celeris.ai/blog', parse: cards({ each: /<a class="post-row"/g, date: SPELLED, summary: [/<p class="dek">/, /<\/p>/] }), type: 'model', hosts: ['celeris.ai'], keep: (i) => /^Introducing\b|^Celeris-\d[^:]*:/.test(i.title) },
  { id: 'deep-cogito-research', lab: 'deep-cogito', name: 'Research', url: 'https://www.deepcogito.com/research', parse: cards({ each: /<a href="\/research\//g, title: /blogTitle(?:(?!blogTitle)[^<>])*>([^<>]+)</, date: /_date__(?:(?!_date__)[^<>])*>([^<>]+)</, summary: /blogSubTitle(?:(?!blogSubTitle)[^<>])*>([^<>]+)</ }), type: 'model', hosts: ['deepcogito.com'], describe: true },
  // half of the list is about quantum computing
  { id: 'multiverse-computing-news', lab: 'multiverse-computing', name: 'News', url: 'https://multiversecomputing.com/news', parse: cards({ each: /<article\b/g, url: /\bhref="(\/news\/[^"]+)"/ }), type: 'company', hosts: ['multiversecomputing.com'], describe: true, keep: (i) => /\b(?:launch\w*|introduc\w+|releas\w+|open-sourc\w+|raises|series [a-h]|acquir\w+|partners? to)\b/i.test(i.title) && !/quantum|encryption|quantic/i.test(i.title) },
  { id: 'naver-tech', lab: 'naver', name: 'HyperCLOVA X tech blog', url: 'https://clova.ai/en/tech-blog', parse: cards({ each: /<div class="thumbnail\b/g, url: /\bhref="(\/en\/tech-blog\/[^"]+)"/, date: SPELLED, summary: /<p class="line-clamp-4\b[^<>]*><a\b[^<>]*>([^<>[]+)/ }), type: 'research', hosts: ['clova.ai'], keep: (i) => !/\bAI Day\b|forward deployed|interview|recap/i.test(i.title) },
  // mostly events and contests
  { id: 'openbmb-news', lab: 'openbmb', name: 'Newsroom', url: 'https://openbmb.cn/en/newsroom', parse: cards({ each: /<li><time\b/g, title: /<strong>((?:(?!<strong>)[\s\S])*?)<\/strong>/, summary: /<\/a>：([^<]+)</ }), type: 'company', hosts: ['openbmb.cn'], keep: (i) => /open[- ]sourc|\breleas|\bintroduc|\blaunch|MiniCPM-|VoxCPM/i.test(i.title) && !/program|forum|recap|ambassador|techday/i.test(i.title) },
  {
    id: 'shanghai-innovation-institute-news', lab: 'shanghai-innovation-institute', name: 'Research progress (in Chinese)', url: 'https://www.sii.edu.cn/kydt/list.htm', type: 'research', hosts: ['sii.edu.cn'],
    parse: cards({ each: /<li class="news\b/g, title: /<div class="news_title\b[^<>]*>([^<>]+)</, date: /<div class="news_day">(\d{4}<\/div>\s*<div class="news_month">\d\d<span>\/<\/span>\d\d)</, summary: /<div class="news_text\b[^<>]*>([^<>]+)</ }),
    keep: (i) => /发布|开源|上线|推出/.test(i.title) && !/榜单|招聘|招生|论坛/.test(i.title),
  },
  {
    // the rest of the blog is sales material for insurers and shippers
    id: 'upstage-blog', lab: 'upstage', name: 'Blog, Solar models', url: 'https://www.upstage.ai/blog', type: 'model', hosts: ['upstage.ai'], describe: true,
    parse: cards({ each: /<a [^<>]*class="all-blog-card-v2\b/g, url: /\bhref="(\/blog\/en\/[^"]+)"/, date: SPELLED, tag: /class="blog-card-pill">([^<>]+)</ }),
    keep: (i) => i.tags.includes('announcements') && /\bSolar\b/.test(i.title),
  },
  { id: 'upstage-news', lab: 'upstage', name: 'News', url: 'https://www.upstage.ai/news', parse: cards({ each: /<a [^<>]*class="all-blog-card-v2\b/g, date: SPELLED }), type: 'company', hosts: ['upstage.ai'], describe: true, keep: (i) => !/\bSolar\b/.test(i.title) },
  // two spaces part a headline from its second line
  { id: 'sensetime-news', lab: 'sensetime', name: 'News', url: 'https://www.sensetime.com/en/news', parse: cards({ each: /<a class="NewsCenter_card__/g, title: /_cardTitle__(?:(?!_cardTitle__)[^<>])*>((?:[^<>\s]|\s(?!\s|New model delivers))+)/, date: /<time\b[^<>]*>([^<>]+)</, summary: /_cardSummary__(?:(?!_cardSummary__)[^<>])*>([^<>]+)</ }), type: 'company', hosts: ['sensetime.com'], keep: (i) => /\b(?:launch\w*|open-sourc\w+|releas\w+|unveil\w*|introduc\w+|business update|results)\b/i.test(i.title) && !/summit|co-host|\brank/i.test(i.title) },
  { id: 'preferred-networks-news', lab: 'preferred-networks', name: 'News', url: 'https://www.preferred.jp/en/news', parse: cards({ each: /<article class="sec">/g, summary: /<p class="mb-8[^<>]*>([^<>]+)</, tag: /category\/([a-z-]+)"/ }), type: 'company', hosts: ['preferred.jp'], describe: true, keep: (i) => i.tags.includes('news-release') },
  // leaves out hiring, customers and updates of one business app
  { id: 'elyza-news', lab: 'elyza', name: 'News (in Japanese)', url: 'https://elyza.ai/news', parse: cards({ each: /<a class="[^"]*" href="\/news\/\d/g, title: /_title">([^<>]+)</ }), type: 'company', hosts: ['elyza.ai'], keep: (i) => !/募集|事例|特許|ELYZA Works|利用を開始|登壇/.test(i.title) },
  { id: 'yandex-news', lab: 'yandex', name: 'Company news, AI posts', url: 'https://yandex.com/company/news', parse: cards({ each: /<a class="news-feed-item__link"/g, date: /\/company\/news\/(\d{4}-\d\d-\d\d)/ }), type: 'company', hosts: ['yandex.com'], describe: true, keep: (i) => /\b(?:AI|(?:language|neural) (?:model|network)s?)\b/.test(i.title) && !/conference|graduates|data cent(?:er|re)/i.test(i.title) },
  { id: 'bharatgen-blog', lab: 'bharatgen', name: 'Blog', url: 'https://bharatgen.com/blogs/', parse: cards({ each: /<a class="bcard\b/g, title: /<h3>([^<]+)</, date: /(\d{1,2} [A-Z][a-z]+ 20\d\d)</, summary: [/class="bsum">/, /<\/span>/], tag: /data-tags="([^"]*)"/ }), type: 'research', hosts: ['bharatgen.com'], keep: (i) => !i.tags.includes('case-studies') },
  { id: 'soket-ai-news', lab: 'soket-ai', name: 'News', url: 'https://soket.ai/news', parse: cards({ each: /<a class="BlogIndex_/g, date: SPELLED, summary: /blog_description(?:(?!blog_description)[^<>])*>([^<>]+)</ }), type: 'company', hosts: ['soket.ai'] },
  { id: 'pleias-blog', lab: 'pleias', name: 'Blog', url: 'https://pleias.ai/blog', parse: cards({ each: /<a class="pcard"/g, title: /<b>((?:(?!<b>)[\s\S])*?)<\/b>/, date: SPELLED, summary: [/class="ex">/, /<\/span>/] }), type: 'research', hosts: ['pleias.ai'] },
  // leaves out use cases and buying guides
  { id: 'lighton-blog', lab: 'lighton', name: 'Blog', url: 'https://blog.lighton.ai/', parse: cards({ each: /<a id="block-blog-posts-/g, title: />([^<>]+)<\/a>/, date: /<span class="date">([^<>]+)</ }), type: 'research', hosts: ['lighton.ai'], describe: true, keep: (i) => /\w[a-z](?<!\bLight)On\b|rerank|\bOCR\b|\b(?:introduc\w+|extends|releas\w+|raises|acquir\w+)\b/.test(i.title) },
  { id: 'inflection-ai-blog', lab: 'inflection-ai', name: 'Blog', url: 'https://inflection.ai/blog', parse: cards({ each: /<a [^<>]*href="\.\/blog\/[^"]+"/g }), type: 'company', hosts: ['inflection.ai'], keep: (i) => /\bInflection\b|open safety|^introducing/i.test(i.title) && !/is shaping/i.test(i.title) },
  { id: 'elorian-blog', lab: 'elorian', name: 'Blog', url: 'https://elorian.ai/blog/', parse: cards({ each: /<article class="post-card\b|<p class="featured-cover-eyebrow"/g, date: SPELLED, summary: [/class="(?:post-card|featured-cover)-dek">/, /<\/p>/] }), type: 'research', hosts: ['elorian.ai'] },
  { id: 'humans-blog', lab: 'humans', name: 'Blog', url: 'https://humansand.ai/blogs/', parse: cards({ each: /<a class="post"/g, summary: /<p>((?:(?!<p>)[\s\S])*?)<\/p>/ }), type: 'research', hosts: ['humansand.ai'] },
  { id: 'hark-articles', lab: 'hark', name: 'Articles', url: 'https://hark.com/articles', parse: stream(/\{"_key":"[^"]+","coverImageAsset"/g, (o) => ({ url: `/articles/${str(o.slug)}`, title: str(o.title), date: str(o.publicationDate) })), type: 'product', hosts: ['hark.com'], describe: true },
  { id: 'core-automation-blog', lab: 'core-automation', name: 'Blog', url: 'https://www.coreauto.com/', parse: cards({ each: /<article class="post-list__entry"/g, date: SPELLED, summary: [/post-list__subtitle">/, /<\/p>/] }), type: 'research', hosts: ['coreauto.com'], keep: (i) => !/intern(?:ship)?\b|hiring/i.test(i.title) },
  // science and mathematics
  { id: 'isomorphic-labs-news', lab: 'isomorphic-labs', name: 'News', url: 'https://www.isomorphiclabs.com/news', parse: cards({ each: /<a [^<>]*href="\/articles\/[^"]+"/g, date: /(\d\d\.\d\d\.20\d\d)</ }), type: 'company', hosts: ['isomorphiclabs.com'] },
  { id: 'periodic-labs-news', lab: 'periodic-labs', name: 'News', url: 'https://periodic.com/news', parse: cards({ each: /<a [^<>]*href="\.\/news\/[^"]+"/g, title: /<p\b[^<>]*>((?:(?!<p\b)[\s\S])*?)<\/p>/, summary: /<\/p>(?:(?!<\/?p\b)[\s\S])*<p\b[^<>]*>([\s\S]*?)<\/p>/ }), type: 'research', hosts: ['periodic.com'] },
  { id: 'harmonic-news', lab: 'harmonic', name: 'News', url: 'https://www.harmonic.fun/news/', parse: cards({ each: /<li data-category="/g, tag: /data-category="([^"]*)"/ }), type: 'research', hosts: ['harmonic.fun'], describe: true },
  { id: 'axiom-math-blog', lab: 'axiom-math', name: 'Research blog', url: 'https://axiommath.ai/research/blog/', parse: stream(/\{"key":"[^"]*","category":"Blog"/g, (o) => ({ url: str(o.href), title: str(o.title), date: str(o.date), summary: str(o.excerpt).replace(/^\$undefined$/, '') })), type: 'research', hosts: ['axiommath.ai'] },
  // robots and world models
  { id: 'generalist-ai-blog', lab: 'generalist-ai', name: 'Blog', url: 'https://generalistai.com/blog', parse: generalistBlog, type: 'research', hosts: ['generalistai.com'] },
  { id: 'skild-ai-blog', lab: 'skild-ai', name: 'Blog', url: 'https://www.skild.ai/blogs', parse: cards({ each: /<a class="[a-z]+-post"/g, date: /([A-Z][a-z]{2} \d{1,2}, 20\d\d)</, summary: [/-excerpt">/, /<\/p>/] }), type: 'research', hosts: ['skild.ai'] },
  { id: 'figure-news', lab: 'figure', name: 'News', url: 'https://www.figure.ai/news', parse: cards({ each: /<a class="article-list-item"/g }), type: 'company', hosts: ['figure.ai'], describe: true, keep: (i) => !/^Notice\b/.test(i.title) },
  { id: 'odyssey-writing', lab: 'odyssey', name: 'Writing', url: 'https://odyssey.systems/writing', parse: cards({ each: /<a [^<>]*href="\.\/[^"]+"/g, title: /<p\b[^<>]*>((?:(?!<p\b)[\s\S])*?)<\/p>/, date: SPELLED }), type: 'research', hosts: ['odyssey.systems'], describe: true },
  // images and video
  { id: 'krea-blog', lab: 'krea', name: 'Blog', url: 'https://www.krea.ai/blog', parse: cards({ each: /<a href="\/blog\/[^"]+" class="post-card"/g, tag: /data-category="([^"]*)"/ }), type: 'product', hosts: ['krea.ai'], describe: true, keep: (i) => /^(?:product|research)$/.test(i.tags[0] ?? '') && !/seedance|seedream|benchmark|what is/i.test(i.title) },
  // nearly all of the blog is search articles and other labs’ models
  { id: 'recraft-blog', lab: 'recraft', name: 'Blog', url: 'https://www.recraft.ai/blog', parse: cards({ each: /<a href="\/blog\/[^"]+" class="link-block-10\b/g, date: SPELLED, summary: [/<p class="paragraph-2 blog">/, /<\/p>/] }), type: 'product', hosts: ['recraft.ai'], keep: (i) => /^(?:Meet|Introducing|Announcing) |^Recraft V[\d.]+(?: \w+)*:/.test(i.title) },
  { id: 'pixverse-news', lab: 'pixverse', name: 'News', url: 'https://pixverse.ai/en/news', parse: astro(/"date":"(?<date>[^"]+)","title":"(?<title>(?:[^"\\]|\\.)*)"(?:(?!"date":")[^{}])*?"href":"(?<url>[^"]+)"/g), type: 'company', hosts: ['pixverse.ai'], describe: true, keep: (i) => /\b(?:PixVerse|introducing)\b/i.test(i.title) && !/winner|prize|workshop|takeaway|named|kicks off|competition|collaborate/i.test(i.title) },
  { id: 'sand-ai-research', lab: 'sand-ai', name: 'Research', url: 'https://sand.ai/research', parse: cards({ each: /<a class="[^"]*researchRoot"/g, title: /(?:<h2\b[^<>]*>|_featuredTitle">)([^<>]+)</, date: /([A-Z][a-z]+ \d{1,2}, 20\d\d)</ }), type: 'research', hosts: ['sand.ai'] },
  { id: 'twelve-labs-releases', lab: 'twelve-labs', name: 'Model releases', url: 'https://www.twelvelabs.io/research', parse: cards({ each: /<p class="gal-card__meta"/g, tag: /data-category="([^"]*)"/, summary: /class="gal-card__sum"(?:(?!class="gal-card__sum")[^<>])*>((?:(?!class="gal-card__sum")[\s\S])*?)<\/p>/ }), type: 'model', hosts: ['twelvelabs.io'], keep: (i) => i.tags.includes('release') },
  // speech
  { id: 'kyutai-blog', lab: 'kyutai', name: 'Blog', url: 'https://kyutai.org/blog/', parse: cards({ each: /<li class="aspect-square\b/g, title: /<span class="font-semibold[^<>]*>([^<>]+)</, date: />(\d{4}-\d\d-\d\d)</, summary: /text-sm block">([^<>]+)</ }), type: 'research', hosts: ['kyutai.org'] },
  { id: 'cartesia-blog', lab: 'cartesia', name: 'Blog', url: 'https://www.cartesia.ai/blog', parse: astro(/"href":"(?<url>\/blog\/[^"]+)","title":"(?<title>(?:[^"\\]|\\.)*)","excerpt":"(?<summary>(?:[^"\\]|\\.)*)"(?:(?!"href":"\/blog\/)[^{}])*?"publishedAtIso":"(?<date>[^"]+)"/g), type: 'product', hosts: ['cartesia.ai'], keep: (i) => /^(?:Introducing|Announcing|New to|From Tokens)\b|\b(?:Sonic|Ink|Mamba)-\d|raises|series [a-h]\b/i.test(i.title) },
  { id: 'soniox-blog', lab: 'soniox', name: 'Blog', url: 'https://soniox.com/blog', parse: cards({ each: /<a class="group [^<>]*href="\/blog\//g, date: /(?:>|\/blog\/)([A-Z][a-z]+ \d{1,2}, 20\d\d|\d{4}-\d\d-\d\d)/, summary: [/<p class="[^"]*leading-\[1[34]0%\][^<>]*>/, /<\/p>/] }), type: 'product', hosts: ['soniox.com'] },
  { id: 'boson-ai-blog', lab: 'boson-ai', name: 'Blog', url: 'https://www.boson.ai/blog', parse: cards({ each: /<a class="Entries_entry__|<li class="PostList_item__|<article\b/g, url: /\bhref="(\/blog\/[^"]+)"/, title: [/<h\d\b[^<>]*>|(?:Entries|PostList)_title__[^<>]*>/, /<\/(?:h\d|span|b)>/], summary: /<\/h\d><p>((?:(?!<\/h\d><p>)[\s\S])*?)<\/p>/, tag: /<\/time><span>([^<>]+)</ }), type: 'product', hosts: ['boson.ai'], describe: true, keep: (i) => !/^Build|\btops\b|hackathon|guide|leaderboard/i.test(i.title) },
  { id: 'hume-ai-blog', lab: 'hume-ai', name: 'Blog', url: 'https://www.hume.ai/blog', parse: cards({ each: /<a class="group flex flex-col" href="\/blog\/|<article class="group\b/g, tag: /<span class="text-gray-600">([^<>]+)</ }), type: 'product', hosts: ['hume.ai'], describe: true, keep: (i) => !i.tags.includes('article') },
  { id: 'resemble-ai-blog', lab: 'resemble-ai', name: 'Resources', url: 'https://www.resemble.ai/resources', parse: cards({ each: /<a data-category="/g, title: /text-xl(?:(?!text-xl)[^<>])*>([^<>]+)</, date: SPELLED, summary: /class="text-md clamp">([^<>]+)</, tag: /data-category="([^"]*)"/ }), type: 'product', hosts: ['resemble.ai'], keep: (i) => i.tags.includes('research') || /\b(?:introduc\w+|launch\w*|releas\w+|raises|chatterbox)\b/i.test(i.title) },
  { id: 'speechmatics-blog', lab: 'speechmatics', name: 'Articles and news', url: 'https://www.speechmatics.com/company/articles-and-news/articles', parse: speechmaticsArticles, type: 'product', hosts: ['speechmatics.com'], keep: (i) => i.tags.includes('product') && !/more easily|no-code|\bLiveKit\b/i.test(i.title) },
  // changelogs
  { id: 'assemblyai-changelog', lab: 'assemblyai', name: 'Changelog, new releases', url: 'https://www.assemblyai.com/changelog', parse: cards({ each: /<article id="/g, url: /\bhref="(#[^"]+)"/, title: /<h2\b(?:(?!<\/span>|<h2\b)[\s\S])*<\/span>((?:(?!<h2\b)[\s\S])*?)<\/h2>/, summary: /class="changelog-summary-line(?:(?!class="changelog-summary-line)[^<>])*>((?:(?!class="changelog-summary-line)[\s\S])*?)<\/p>/, tag: /data-type="([^"]*)"/ }), type: 'api', hosts: ['assemblyai.com'], keep: (i) => i.tags.includes('new') && /^(?:AssemblyAI[- ]|Universal-\d|Introducing )|\b(?:Beta|Generally Available)\b/.test(i.title) && !/OpenRouter|LLM Gateway/.test(i.title) },
  { id: 'typesafe-ai-changelog', lab: 'typesafe-ai', name: 'Model changelog', url: 'https://docs.typesafe.ai/changelog.md', page: 'https://docs.typesafe.ai/changelog', parse: jevReleases, type: 'model', hosts: ['docs.typesafe.ai'] },
];
