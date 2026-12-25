import type { RawItem, Source } from './types.ts';
import { clip, decodeEntities, enclosed, parseDate, plain, plainMarkdown } from './util.ts';

/** Most entries read from one page. The fullest list has about 1,500, and a
 *  broken page of 4 MB can hold a million. Readers of entries that can be a
 *  few characters long stop here, before a page fills the Worker's memory. */
export const MAX_ITEMS = 2000;
/** Longest address read, in characters. A page can give one address to
 *  thousands of entries. */
export const MAX_URL = 2000;

/** The http(s) address of `href` against `base`, fragment included, or null. */
export function absolute(href: string, base: string): string | null {
  if (href.length > MAX_URL) return null;
  try {
    const u = new URL(decodeEntities(href.trim()), base);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Text of the first <name> child, CDATA unwrapped, or ''. */
function tag(xml: string, name: string): string {
  const m = new RegExp(`<${name}(?:\\s[^<>]*)?>`, 'i').exec(xml);
  if (!m) return '';
  const rest = xml.slice(m.index + m[0].length);
  const end = rest.search(new RegExp(`</${name}>`, 'i'));
  if (end < 0) return '';
  const inner = rest.slice(0, end);
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(inner);
  // text outside CDATA is escaped once; inside, it is the HTML itself
  return cdata ? (cdata[1] ?? '') : decodeEntities(inner);
}

/** RSS 2.0 and Atom. */
export function parseFeed(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const out: RawItem[] = [];
  const open = /<(item|entry)(?:\s[^<>]*)?>/gi;
  for (let m = open.exec(body); m; m = open.exec(body)) {
    const end = body.indexOf(`</${m[1]}>`, open.lastIndex);
    if (end < 0) break;
    const xml = body.slice(open.lastIndex, end);
    open.lastIndex = end;
    const atomLinks = [...xml.matchAll(/<link\b([^<>]*?)\/?>/gi)].map((l) => l[1] ?? '');
    const alt = atomLinks.find((a) => /rel=["']alternate["']/i.test(a)) ?? atomLinks.find((a) => /href=/i.test(a) && !/rel=/i.test(a));
    const href = /href=["']([^"']+)["']/i.exec(alt ?? '')?.[1] ?? (tag(xml, 'link').trim() || tag(xml, 'guid').trim());
    const url = absolute(href, source.url);
    const date = parseDate(tag(xml, 'pubDate') || tag(xml, 'published') || tag(xml, 'dc:date') || tag(xml, 'updated'));
    const title = plain(tag(xml, 'title'));
    if (!url || !date || !title) continue;
    const tags = enclosed(xml, /<category\b([^<>]*?)(\/>|>)/i, /<\/category>/i, (c) => c[2] === '/>')
      .map(([c, inner]) => plain((inner ?? '').replace(/<!\[CDATA\[|\]\]>/g, '') || (/term=["']([^"']+)["']/i.exec(c[1] ?? '')?.[1] ?? '')).toLowerCase())
      .filter(Boolean);
    const summary = plain(tag(xml, 'description') || tag(xml, 'summary') || tag(xml, 'content:encoded') || tag(xml, 'content'));
    out.push({ url, title, summary: clip(summary), ...date, tags });
  }
  return out;
}

/** The page's own description, from its meta tags. */
export function parseDescription(html: string): string {
  const head = html.slice(0, 400_000);
  for (const name of ['og:description', 'description', 'twitter:description']) {
    for (const m of head.matchAll(/<meta\b[^<>]*>/gi)) {
      const t = m[0];
      if (!new RegExp(`(?:name|property)=["']${name}["']`, 'i').test(t)) continue;
      const content = /content="([^"]*)"/i.exec(t)?.[1] ?? /content='([^']*)'/i.exec(t)?.[1];
      if (content?.trim()) return clip(plain(decodeEntities(content)));
    }
  }
  return '';
}

/** The first paragraph of a page's Markdown copy: not a heading, a quote, a
 *  list, a "Source:" line, or a line all in italics, which gives the stage. */
export function parseLead(md: string): string {
  const lead = md
    .slice(0, 20_000)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p !== '' && !/^(?:#|>|[-*+] |\d+\. |\||```|Source: )/.test(p) && !/^\*[^*\n]+\*$/.test(p));
  return clip(plainMarkdown(lead ?? ''));
}

/** The publication date a page states about itself. */
export function parsePublished(html: string): { published: number; hasTime: boolean } | null {
  const raw = /"datePublished":\s*"([^"]+)"/.exec(html)?.[1] ?? /(?:article:published_time|name="published_time)" content="([^"]+)"/.exec(html)?.[1];
  return raw ? parseDate(raw) : null;
}

/** The data a Next.js page streams into itself, as one string. */
export function flight(html: string): string {
  let out = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try {
      out += JSON.parse(m[1] ?? '""') as string;
    } catch {
      // a chunk that is not valid JSON holds nothing to read
    }
  }
  return out;
}

/** The body of a JSON string literal, as text. */
function unquote(inner: string): string {
  try {
    return JSON.parse(`"${inner}"`) as string;
  } catch {
    return inner;
  }
}

/** Each JSON object in `text` that begins where `start` matches; with `outer`,
 *  without those inside one already read. Real pages are read less than once
 *  over; the budget ends the search in a broken one. */
export function objects(text: string, start: RegExp, outer = false): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let budget = text.length * 5;
  let next = 0;
  for (const m of text.matchAll(start)) {
    if (budget <= 0) break;
    const from = m.index ?? 0;
    if (outer && from < next) continue;
    let depth = 0;
    let quoted = false;
    for (let i = from; i < text.length && budget > 0; i += 1, budget -= 1) {
      const c = text[i];
      if (quoted) {
        if (c === '\\') i += 1;
        else if (c === '"') quoted = false;
        continue;
      }
      if (c === '"') quoted = true;
      else if (c === '{') depth += 1;
      else if (c === '}') {
        depth -= 1;
        if (depth === 0) {
          try {
            out.push(JSON.parse(text.slice(from, i + 1)) as Record<string, unknown>);
            next = i + 1;
          } catch {
            // not an object on its own
          }
          break;
        }
      }
    }
  }
  return out;
}

/** An item from loose field values, or null when one is unusable. */
export function item(
  f: { url: string; title: string; date: string; summary?: string; tags?: string[]; key?: string },
  base: string,
): RawItem | null {
  const url = absolute(f.url, base);
  const date = parseDate(f.date);
  const title = plain(f.title);
  return url && date && title ? { url, title, summary: clip(plain(f.summary ?? '')), ...date, tags: f.tags ?? [], ...(f.key ? { key: f.key } : {}) } : null;
}

export const present = (items: (RawItem | null)[]): RawItem[] => items.filter((i): i is RawItem => i !== null);

/** The first matches of `pattern`, as many as a page may have entries. */
export function matches(text: string, pattern: RegExp): RegExpExecArray[] {
  const out: RegExpExecArray[] = [];
  for (const m of text.matchAll(pattern)) {
    if (out.length === MAX_ITEMS) break;
    out.push(m);
  }
  return out;
}

/** Every match of `pattern` that gives a usable address, title and date.
 *  The pattern names its groups url, title, date and, optionally, summary. */
export function parsePattern(
  text: string,
  base: string,
  pattern: RegExp,
  opts: { json?: boolean; tags?: string[] } = {},
): RawItem[] {
  const out: RawItem[] = [];
  const read = (s: string | undefined): string => plain(opts.json ? unquote(s ?? '') : (s ?? ''));
  for (const m of text.matchAll(pattern)) {
    const g = m.groups ?? {};
    const url = absolute(opts.json ? unquote(g.url ?? '') : (g.url ?? ''), base);
    const date = parseDate(read(g.date));
    const title = read(g.title);
    if (!url || !date || !title) continue;
    out.push({ url, title, summary: clip(read(g.summary)), ...date, tags: opts.tags ?? [] });
  }
  return out;
}

/** Draft, encoder and prompt-rewriting models that ship beside a release. */
const HELPER = /^(?:eagle3?|dflash|dspark|sae)[-_]|(?:^|[-_])(?:P?-?EAGLE3?|PE|SAE|DFlash\d?|DSpark)(?:$|[-_])|-nfe\d/i;

interface HubModel {
  id?: unknown;
  createdAt?: unknown;
  tags?: unknown;
  pipeline_tag?: unknown;
  private?: unknown;
}

/** Marks of another file format or precision of the same model, anywhere in
 *  its name. */
const FORMAT =
  /[-_.](?:fp8|fp16|bf16|fp4|nf4|int4|int8|w4a(?:4|16|fp8)|w8a(?:8|16)|nvfp4(?:a16)?|mxfp[48]|[qt]?\d{1,2}bit|q[48](?:_[0k](?:_[ms])?)?|gguf|gptq|awq|mlx|onnx|autoround|executorch|pte|exl2|unquantized|safetensors|diffusers|comfyui|vllm|litert(?:[-_]lm)?|coreml|rl|mopd|mtp|dspark|dflash|eagle3?|draft|assistant|hf|pytorch|qat)(?=$|[-_.])/gi;
/** Training stages, one or more. They name a variant only at the end:
 *  elsewhere "it" is Italian and "Thinking" a product. The run is read from
 *  its first mark only, so a long one is read once. */
const STAGES = /(?<![-_.](?:base|instruct|it|chat|thinking))(?:[-_.](?:base|instruct|it|chat|thinking))+$/i;
const SIZE = /[-_.](?:e?\d+(?:\.\d+)?[bmt]|a\d+(?:\.\d+)?b)(?=$|[-_.])/gi;
/** Separators left at the end, read from the first of them. */
const TRAILING = /(?<![-_.])[-_.]+$/;

/** Whether a repository's name marks another format of a model. */
export const isFormat = (name: string): boolean => name.search(FORMAT) >= 0;

/** A repository's name without the marks of one of its versions. */
function plainModel(name: string): string {
  const out = name.replace(/(?<=\d)(?<!q\d)_(?=\d(?:$|[-_]))/g, '.').replace(FORMAT, '').replace(STAGES, '');
  return out.replace(TRAILING, '') || name;
}

/** The name shared by the versions of one release. */
export function familyOf(name: string): string {
  const out = plainModel(name);
  return out.replace(SIZE, '').replace(SIZE, '').replace(TRAILING, '') || out;
}

const TASKS: Record<string, string> = {
  'text-generation': 'Text model',
  'image-text-to-text': 'Vision and language model',
  'any-to-any': 'Multimodal model',
  'text-to-image': 'Image model',
  'image-to-image': 'Image editing model',
  'text-to-video': 'Video model',
  'image-to-video': 'Video model',
  'text-to-speech': 'Speech model',
  'automatic-speech-recognition': 'Speech recognition model',
  'audio-text-to-text': 'Audio model',
  'text-to-audio': 'Audio model',
  'feature-extraction': 'Embedding model',
  'sentence-similarity': 'Embedding model',
  'text-ranking': 'Ranking model',
  robotics: 'Robotics model',
  'image-to-3d': '3D model',
};

/** Hugging Face's public list of an organization's models. Uploads of one
 *  family within a week, and later uploads in other formats, become a single
 *  announcement, dated and linked to the first. */
export function parseHub(body: string): RawItem[] {
  const list = JSON.parse(body) as HubModel[];
  if (!Array.isArray(list)) return [];
  const groups: { family: string; shared: string; first: number; names: string[]; labels: Set<string>; label: string; url: string; task: string; license: string }[] = [];
  // a date code at the end says when, which the announcement's date does
  const spaced = (name: string): string => name.replace(/[-_]+/g, ' ').replace(/ (?:20)?\d{6}$/, '').trim();
  const models = list
    .slice(0, MAX_ITEMS)
    .filter((m): m is HubModel & { id: string; createdAt: string } => typeof m.id === 'string' && m.id.length <= 200 && typeof m.createdAt === 'string' && m.private !== true)
    .map((m) => ({ ...m, at: Math.floor(Date.parse(m.createdAt) / 1000) }))
    .filter((m) => Number.isFinite(m.at) && !HELPER.test(m.id.split('/')[1] ?? ''))
    .sort((a, b) => a.at - b.at);
  for (const m of models) {
    const name = m.id.split('/')[1] ?? m.id;
    const shared = familyOf(name);
    const family = shared.toLowerCase();
    const tags = Array.isArray(m.tags) ? m.tags.filter((t): t is string => typeof t === 'string') : [];
    const license = tags.find((t) => t.startsWith('license:') && t !== 'license:unknown')?.slice(8) ?? '';
    const label = spaced(plainModel(name)) || name;
    const size = label.toLowerCase();
    // the same size again is another format, however late; another size within
    // a week is the same release
    const g = groups.find((x) => x.labels.has(size) || (x.family === family && m.at - x.first <= 7 * 86400));
    if (g) {
      g.names.push(name);
      g.labels.add(size);
      g.license ||= license;
      continue;
    }
    groups.push({
      family,
      shared: spaced(shared),
      first: m.at,
      names: [name],
      labels: new Set([size]),
      label,
      url: `https://huggingface.co/${m.id}`,
      task: TASKS[String(m.pipeline_tag)] ?? 'Model',
      license,
    });
  }
  return groups.map((g) => {
    // a release that names no license gets no sentence about one
    const license = g.license ? ` ${g.license === 'other' ? 'Custom' : licenseName(g.license)} license.` : '';
    const main = [...g.names].sort((a, b) => a.length - b.length)[0] ?? '';
    const others = g.names.length - 1;
    const also = others > 0 ? ` ${others + 1} versions uploaded, including ${g.names.filter((n) => n !== main).sort((a, b) => a.length - b.length)[0]}.` : '';
    return {
      // the plainest name is the main repository
      url: g.url.slice(0, g.url.lastIndexOf('/') + 1) + main,
      // several sizes are announced under the name they share
      title: `${g.labels.size > 1 ? g.shared : g.label} weights on Hugging Face`,
      summary: `${g.task} with downloadable weights.${license}${also}`,
      published: g.first,
      hasTime: true,
      tags: ['open weights'],
      key: `${g.family}-${new Date(g.first * 1000).toISOString().slice(0, 10)}`,
    };
  });
}

function licenseName(id: string): string {
  const known: Record<string, string> = { mit: 'MIT', 'apache-2.0': 'Apache 2.0', gemma: 'Gemma', 'cc-by-4.0': 'CC BY 4.0', 'cc-by-nc-4.0': 'CC BY-NC 4.0', 'cc-by-sa-4.0': 'CC BY-SA 4.0', 'cc-by-nc-sa-4.0': 'CC BY-NC-SA 4.0', 'openmdw-1.1': 'OpenMDW 1.1', 'openrail': 'OpenRAIL', 'apple-amlr': 'Apple research', 'h-research': 'H Company research' };
  return known[id] ?? id;
}
