import { launchAtHome } from './classify.ts';
import { FAMILY_BY_ID, kindOf, PRODUCT_BY_ID } from './families.ts';
import { ALIASES, LABS, LAB_BY_ID, SOURCES, hasSources } from './labs.ts';
import { familyOf } from './parse.ts';
import { DATED } from './sources/dated.ts';
import type { Entry, EntryType, Kind, Stage, Weights } from './types.ts';
import { CJK, countryName, cut } from './util.ts';

export type Scope = 'frontier' | 'all';
/** Whether a model's weights are out. "none": a model release whose source
 *  does not say. */
export type WeightsChoice = Weights | 'none';

/** What the reader chose. The page, its counts and both feeds read it from
 *  the same query string. */
export interface Filters {
  scope: Scope;
  lab: string[];
  model: string[];
  product: string[];
  weights: WeightsChoice[];
  type: EntryType[];
  kind: Kind[];
  stage: Stage[];
  country: string[];
  days: number | null;
  q: string;
}

export interface Option {
  value: string;
  label: string;
}

export type Facet = 'lab' | 'model' | 'product' | 'weights' | 'type' | 'kind' | 'stage' | 'country';
/** In the order of the query string. */
export const FACETS: readonly Facet[] = ['lab', 'model', 'product', 'weights', 'type', 'kind', 'stage', 'country'];

export const TYPES: readonly { value: EntryType; label: string }[] = [
  { value: 'model', label: 'New model' },
  { value: 'product', label: 'Apps and features' },
  { value: 'api', label: 'For developers' },
  { value: 'pricing', label: 'Pricing and limits' },
  { value: 'research', label: 'Research' },
  { value: 'safety', label: 'Safety, security and policy' },
  { value: 'company', label: 'Company news' },
];
export const KINDS: readonly { value: Kind; label: string }[] = [
  { value: 'text', label: 'Text and multimodal' },
  { value: 'image', label: 'Image' },
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Speech and music' },
  { value: 'other', label: 'Other' },
];
export const STAGES: readonly { value: Stage; label: string }[] = [
  { value: 'preview', label: 'Preview or beta' },
  { value: 'ga', label: 'Available now' },
  { value: 'retired', label: 'Being retired' },
];
export const WEIGHTS: readonly { value: WeightsChoice; label: string }[] = [
  { value: 'open', label: 'Open weights' },
  { value: 'closed', label: 'Closed weights' },
  { value: 'none', label: 'Weights not stated' },
];
export const PERIODS: readonly { value: number; label: string }[] = [
  { value: 7, label: 'Last 7 days' },
  { value: 30, label: 'Last 30 days' },
  { value: 90, label: 'Last 90 days' },
];

export const labelOf = (list: readonly { value: string | number; label: string }[], value: string | number): string =>
  list.find((o) => o.value === value)?.label ?? String(value);

const MAX_QUERY = 80;

const inScope = (scope: Scope, labId: string): boolean => {
  const lab = LAB_BY_ID.get(labId);
  return lab !== undefined && (scope === 'all' || lab.frontier === true);
};

const ALLOWED: Record<Facet, (v: string) => boolean> = {
  lab: (v) => LAB_BY_ID.has(v),
  model: (v) => FAMILY_BY_ID.has(v),
  product: (v) => PRODUCT_BY_ID.has(v),
  weights: (v) => WEIGHTS.some((o) => o.value === v),
  type: (v) => TYPES.some((o) => o.value === v),
  kind: (v) => KINDS.some((o) => o.value === v),
  stage: (v) => STAGES.some((o) => o.value === v),
  country: (v) => LABS.some((l) => l.country !== '' && l.country === v),
};

/** The values given for a facet, in the case the site uses. */
const given = (params: URLSearchParams, facet: Facet): string[] => [
  ...new Set(
    params
      .getAll(facet)
      .flatMap((v) => v.split(','))
      .filter(Boolean)
      .map((v) => (facet === 'country' ? v.toUpperCase() : v.toLowerCase())),
  ),
];

/** The first name that is not a filter, has an unknown value, or has one
 *  outside the chosen scope. */
export function unknownFilter(params: URLSearchParams): string | null {
  for (const name of new Set(params.keys())) {
    // added to links by mail and advertising tools
    if (/^(?:utm_|fbclid$|gclid$|ref$)/.test(name) || name === 'q' || name === 'show') continue;
    const facet = FACETS.find((x) => x === name);
    const values = facet ? given(params, facet) : params.getAll(name).filter(Boolean);
    const known = (v: string): boolean =>
      facet ? ALLOWED[facet](v) : name === 'scope' ? v === 'frontier' || v === 'all' : name === 'days' && PERIODS.some((p) => String(p.value) === v);
    if (!values.every(known)) return name;
  }
  // what the scope leaves out would be dropped, and the feed would widen
  if (params.get('scope') === 'frontier') {
    for (const facet of ['lab', 'model', 'product'] as const) if (given(params, facet).some((v) => !inScope('frontier', labOf(facet, v) ?? ''))) return facet;
  }
  return null;
}

/** The lab a value belongs to, for the filters that have one. */
export const labOf = (facet: Facet, value: string): string | undefined =>
  facet === 'lab' ? value : facet === 'model' ? FAMILY_BY_ID.get(value)?.lab : facet === 'product' ? PRODUCT_BY_ID.get(value)?.lab : undefined;

/** Reads the query string. Unknown values are dropped. */
export function parseFilters(params: URLSearchParams): Filters {
  const pick = <T extends string>(facet: Facet): T[] => given(params, facet).filter(ALLOWED[facet]) as T[];
  const frontier = (facet: Facet, v: string): boolean => inScope('frontier', labOf(facet, v) ?? '');
  // without the script, the form can send a lab the chosen scope leaves out
  const [lab = [], model = [], product = []] = (['lab', 'model', 'product'] as const).map((facet) => pick<string>(facet).filter((v) => params.get('scope') !== 'frontier' || frontier(facet, v)));
  // a link to a lab outside the frontier group implies the wider scope
  const outside = lab.some((v) => !frontier('lab', v)) || model.some((v) => !frontier('model', v)) || product.some((v) => !frontier('product', v));
  const scope: Scope = params.get('scope') === 'all' || outside ? 'all' : 'frontier';
  const days = Number(params.get('days'));
  return {
    scope,
    lab,
    model,
    product,
    weights: pick<WeightsChoice>('weights'),
    type: pick<EntryType>('type'),
    kind: pick<Kind>('kind'),
    stage: pick<Stage>('stage'),
    country: pick<string>('country'),
    days: PERIODS.some((p) => p.value === days) ? days : null,
    q: cut((params.get('q') ?? '').replace(/\s+/g, ' ').trim(), MAX_QUERY),
  };
}

/** The shortest query string for these filters, '' for the default view. */
export function toQuery(f: Filters, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams();
  if (f.scope === 'all') p.set('scope', 'all');
  for (const key of FACETS) for (const v of f[key]) p.append(key, v);
  if (f.days) p.set('days', String(f.days));
  if (f.q) p.set('q', f.q);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** The same filters with one value taken out. */
export function without(f: Filters, facet: Facet, value: string): Filters {
  return { ...f, [facet]: (f[facet] as string[]).filter((v) => v !== value) };
}

export const weightsOf = (e: Entry): WeightsChoice | null => (e.type === 'model' ? (e.weights ?? 'none') : null);

const some = (v: string | null | undefined): readonly string[] => (v ? [v] : []);
const valuesOf: Record<Facet, (e: Entry) => readonly string[]> = {
  lab: (e) => [e.lab],
  model: (e) => e.models,
  product: (e) => e.products,
  weights: (e) => some(weightsOf(e)),
  type: (e) => [e.type],
  kind: (e) => some(e.kind),
  stage: (e) => some(e.stage),
  country: (e) => some(LAB_BY_ID.get(e.lab)?.country),
};

const fold = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
/** For search, "GPT-6", "gpt 6" and "gpt_6" are the same words. */
const loose = (s: string): string => fold(s).replace(/[-_\u2010-\u2015]/g, ' ');

const folded = new WeakMap<Entry, string>();
/** What a search looks through, folded once per entry. */
function searchable(e: Entry): string {
  let text = folded.get(e);
  if (text === undefined) {
    text = loose(`${e.title} ${e.summary} ${LAB_BY_ID.get(e.lab)?.name ?? ''} ${ALIASES[e.lab] ?? ''} ${e.models.map((m) => FAMILY_BY_ID.get(m)?.name ?? '').join(' ')}`);
    folded.set(e, text);
  }
  return text;
}

function matches(e: Entry, f: Filters, now: number, terms: RegExp[], skip?: Facet): boolean {
  if (!inScope(f.scope, e.lab)) return false;
  if (f.days && e.published < now - f.days * 86400) return false;
  for (const facet of FACETS) {
    if (facet === skip) continue;
    const chosen = f[facet] as string[];
    if (chosen.length === 0) continue;
    if (!valuesOf[facet](e).some((v) => chosen.includes(v))) return false;
  }
  if (terms.length > 0) {
    const text = searchable(e);
    if (!terms.every((t) => t.test(text))) return false;
  }
  return true;
}

/** Each different word of a search, found at the start of a word or a number:
 *  "ring" is not in "string", and "6" is not in "5.6". */
const termsOf = (q: string): RegExp[] =>
  [...new Set(loose(q).split(/[\s,;:!?"“”()]+/))]
    .filter(Boolean)
    .map((t) => new RegExp((CJK.test(t) ? '' : '(?<![\\p{L}\\p{N}]|\\p{N}\\.)') + t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'), 'u'));

export function applyFilters(entries: readonly Entry[], f: Filters, now: number): Entry[] {
  const terms = termsOf(f.q);
  return entries.filter((e) => matches(e, f, now, terms));
}

export type Counts = Record<Facet, Map<string, number>>;

/** How many entries each option would show, given the other filters. */
export function countOptions(entries: readonly Entry[], f: Filters, now: number): Counts {
  const terms = termsOf(f.q);
  const out = {} as Counts;
  for (const facet of FACETS) {
    const map = new Map<string, number>();
    for (const e of entries) {
      if (matches(e, f, now, terms, facet)) for (const v of valuesOf[facet](e)) map.set(v, (map.get(v) ?? 0) + 1);
    }
    out[facet] = map;
  }
  return out;
}

/** The labs a scope offers: the ones the collector follows. */
export function labOptions(scope: Scope): Option[] {
  return LABS.filter((l) => hasSources(l.id) && inScope(scope, l.id))
    .sort((a, b) => Number(b.frontier ?? false) - Number(a.frontier ?? false) || (a.frontier ? 0 : a.name.localeCompare(b.name)))
    .map((l) => ({ value: l.id, label: l.name }));
}

export interface TopicOptions {
  model: Option[];
  product: Option[];
}
/** The model families and products that have announcements from the chosen
 *  labs, or from the scope when none is chosen. Most announcements first. */
export function topicOptions(entries: readonly Entry[], f: Pick<Filters, 'scope' | 'lab'>): TopicOptions {
  const list = (facet: 'model' | 'product'): Option[] => {
    const counts = new Map<string, number>();
    for (const e of entries) if (f.lab.length > 0 ? f.lab.includes(e.lab) : inScope(f.scope, e.lab)) for (const v of valuesOf[facet](e)) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts.entries()]
      .map(([value, n]) => ({ value, n, label: topicName(facet, value) }))
      .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
      .map(({ value, label }) => ({ value, label }));
  };
  return { model: list('model'), product: list('product') };
}
export const topicName = (facet: 'model' | 'product', id: string): string => (facet === 'model' ? FAMILY_BY_ID : PRODUCT_BY_ID).get(id)?.name ?? id;

export function countryOptions(scope: Scope): Option[] {
  const codes = new Set(LABS.filter((l) => l.country && hasSources(l.id) && inScope(scope, l.id)).map((l) => l.country));
  return [...codes].map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label));
}

/** One line that names the view, for the feed title and the page title. */
export function describe(f: Filters): string {
  const parts: string[] = [];
  if (f.lab.length > 0) parts.push(f.lab.map((id) => LAB_BY_ID.get(id)?.name ?? id).join(', '));
  else parts.push(f.scope === 'all' ? 'All' : 'Frontier');
  if (f.model.length > 0) parts.push(f.model.map((v) => topicName('model', v)).join(', '));
  if (f.product.length > 0) parts.push(f.product.map((v) => topicName('product', v)).join(', '));
  if (f.weights.length > 0) parts.push(f.weights.map((v) => labelOf(WEIGHTS, v)).join(', '));
  if (f.type.length > 0) parts.push(f.type.map((v) => labelOf(TYPES, v)).join(', '));
  if (f.kind.length > 0) parts.push(f.kind.map((v) => labelOf(KINDS, v)).join(', '));
  if (f.stage.length > 0) parts.push(f.stage.map((v) => labelOf(STAGES, v)).join(', '));
  if (f.country.length > 0) parts.push(f.country.map(countryName).join(', '));
  if (f.days) parts.push(labelOf(PERIODS, f.days));
  if (f.q) parts.push(`“${f.q}”`);
  return parts.join(' · ');
}

/** Remembers what a function made of each title: `resolve` asks more than once,
 *  and again each time the list is read. It starts over after 1.5 million
 *  characters, so that long titles cannot fill the memory. */
const once = <T>(f: (title: string) => T): ((title: string) => T) => {
  const held = new Map<string, T>();
  let size = 0;
  return (title) => {
    let v = held.get(title);
    if (v === undefined) {
      size += title.length;
      if (size > 1_500_000) {
        held.clear();
        size = title.length;
      }
      held.set(title, (v = f(title)));
    }
    return v;
  };
};

/** A title has 300 characters at most, but one sign can fold to eighteen. */
const letters = (title: string): string => fold(title).slice(0, 600);
const plain = (title: string): string => letters(title).replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const key = once(plain);
/** The part before a colon, when there is one. */
const head = once((title) => plain(title.split(/[:：]/)[0] ?? ''));
const DAY = 86400;
const HUB = / weights on Hugging Face$/;
/** Sources that list no uploads, whatever a title of theirs says. */
const NO_UPLOADS = new Set(SOURCES.filter((s) => !s.openWeights).map((s) => s.id));
const isUpload = (e: Entry): boolean => HUB.test(e.title) && !NO_UPLOADS.has(e.source);

/** Names a lab uploads under while it announces another. */
const ALIAS: readonly (readonly [RegExp, string])[] = [[/^NemoChonk\b/i, 'Mistral 5']];
const aliased = (label: string): string => ALIAS.reduce((l, [re, to]) => l.replace(re, to), label);
/** "Mistral 5 Nano and Flash" also names "Mistral 5 Flash". */
const both = (text: string): string[] => {
  const m = /^(.*?) (\S+) and (\S+)$/.exec(text);
  return m ? [text, `${m[1]} ${m[3]}`] : [text];
};
/** A name without the stage its upload carries: "X Preview" is X. */
const unstaged = (name: string): string => name.replace(/ (?:preview|beta|experimental)$/, '');

/** Words that turn a model's name into another model's name. */
const SIBLING = /^(?:flash|max|plus|turbo|pro|lite|mini|nano|ultra|omni|realtime|live|tts|asr|coder|code|vl|image|video|audio|embedding|livetranslate|character|highspeed|preview|next|math|ocr|vision|small|large|open|\d+)$/;

/** Finds which of the names a text gives, anywhere, and not as the start of a
 *  sibling's name. A name is tried only where its first word stands. Titles
 *  have about 30 words and two names; it reads 60 words, for names of up to 20,
 *  and stops at 20 names. */
function finder(names: ReadonlySet<string>): (text: string) => string[] {
  // how many words the names have that start with a word
  const lengths = new Map<string, Set<number>>();
  for (const name of names) {
    const words = name.split(' ');
    const first = words[0];
    if (first && words.length <= 20) lengths.set(first, (lengths.get(first) ?? new Set<number>()).add(words.length));
  }
  return (text) => {
    const words = text.split(' ', 60);
    const found = new Set<string>();
    for (let i = 0; i < words.length && found.size < 20; i += 1) {
      for (const n of lengths.get(words[i] ?? '') ?? []) {
        const name = words.slice(i, i + n).join(' ');
        if (names.has(name) && !SIBLING.test(words[i + n] ?? '')) found.add(name);
      }
    }
    return [...found];
  };
}

const sizes = once((title): string[] => letters(title).match(/(?<![\p{L}\p{N}.])(?:e?\d+(?:\.\d+)?[bmt]|a\d+(?:\.\d+)?b)(?![\p{L}\p{N}])/gu)?.slice(0, 9) ?? []);
/** A name in one spelling: "Patram1.5 7B", "Patram 1.5"; "v3.0", "3". */
const norm = once((title) =>
  plain(letters(title).replace(/(?<![\p{L}\p{N}.])(?:e?\d+(?:\.\d+)?[bmt]|a\d+(?:\.\d+)?b)(?![\p{L}\p{N}])/gu, ' ').replace(/(\d)\.0(?![\d.])/g, '$1').replace(/(\p{L})(?=\d)/gu, '$1 '))
    .replace(/(^| )v (?=\d)/g, '$1')
    .replace(STAMP, ''));
/** The parts of a title, in that spelling: a model's name ends at a colon or a
 *  dash. Titles have about three; it reads nine. */
const parts = once((title) => title.split(/[:：–—]|\s-\s/, 9).map(norm));

/** A title without its parentheses. Nothing after the last ")" is looked at: a
 *  long row of "(" would be searched again from each one. */
const unbracketed = (title: string): string => {
  const end = title.lastIndexOf(')') + 1;
  return title.slice(0, end).replace(/\([^)]*\)/g, ' ') + title.slice(end);
};

const OPENING = /^\s*(?:introducing|announcing|announced|released|releasing|previewing|meet)\s+/i;
/** "0813" or "2026-06-22" at the end of a model's name. */
const STAMP = /(?: \d{4} \d\d \d\d| (?:0\d|1[0-2])[0-3]\d)$/;

/** What a model release is about: the title without its parentheses, its
 *  opening verb and everything from the first clause on. */
const subject = once((title) =>
  plain(
    unbracketed(title)
      .replace(OPENING, '')
      .replace(/\bGemini (?=Nano Banana)/i, '')
      .split(/[:：,–—]|\s(?:is|are|for|with|in|brings|lets|generally|now|available)\s/i)[0] ?? '',
  )
    .replace(/^the /, '')
    .replace(/ (?:release|ga|(?:model )?family)$/, '')
    .replace(STAMP, '')
    // "GPT-6 Sol and GPT-6 Luna" is "GPT-6 Sol and Luna"
    .replace(/^([a-z]+(?: \d+)+ )(.*? and )\1/, '$1$2'));

/** A model's name without its trailing version, when the other name has none. */
const unversioned = (name: string, other: string): string => (/\d/.test(other) ? name : name.replace(/(?: \d+)+$/, ''));

/** Availability in one place: "Grok 4.5 available in the EU", "now free on
 *  Tinker". It is news of its own. */
const PLACE = /\b(?:available|free|now) (?:in|on|for|to) (?!(?:the )?(?:(?:public|private|open|limited|research) )?(?:beta|preview|api)\b)/i;

/** What a launch names once its opening and its availability are gone. */
const launch = once((title) =>
  plain(
    unbracketed(title)
      .replace(/^\s*what[’']s new: /i, '')
      .replace(/^\s*(?:(?:introducing|announcing|releasing|previewing|launching|meet)\s+)(?:the |our )?/i, '')
      .split(/[:：—–]/)[0]
      ?.replace(/\s+(?:(?:is|are)\s+)?(?:now\s+)?(?:(?:generally\s+)?available|released|(?:in\s+)?(?:(?:public|private|open|limited|research)\s+)?(?:beta|preview))\b.*$/i, '')
      .replace(/ models?$/i, '') ?? '',
  ));
/** The same without the lab's name: "Introducing Claude Ship" and "Claude Ship
 *  is now available in beta", "Introducing Rerank 5: ..." and "Announcing
 *  Cohere's Rerank 5 Models". */
const launched = (title: string, lab: string): string => {
  if (PLACE.test(title)) return key(title);
  const name = launch(title);
  const own = key(LAB_BY_ID.get(lab)?.name ?? '');
  const rest = own && name.startsWith(`${own} `) ? name.slice(own.length + 1).replace(/^s /, '') : name;
  return rest.length > 3 ? rest : name;
};

/** The title of an entry, or its part before the lab's own platform: "Introducing
 *  Composer 3 in Cursor" is the launch of Composer 3. */
const titleOf = (e: Entry): string => (e.type === 'model' ? launchAtHome(e.lab, e.title) : null) ?? e.title;

/** Same announcement under two titles: equal, or one is the part of the other
 *  that stands before its colon, or two sources launch the same, or both release
 *  the same model. Each entry stands under its marks, which hold for a number of
 *  days. Given the lab's sources, these are the marks its twin would have. */
function marks(e: Entry, sources?: readonly string[]): [mark: string, days: number][] {
  const title = titleOf(e);
  const out: [string, number][] = [[`= ${key(title)}`, 3], [`: ${sources ? key(title) : head(title)}`, 3]];
  if (sources) out.push([`= ${head(title)}`, 3]);
  if (e.stage === 'retired') return out;
  const what = launched(title, e.lab);
  if (what.length > 3) for (const s of sources?.filter((s) => s !== e.source) ?? [e.source]) out.push([`${s} ${what}`, 3]);
  const model = subject(title);
  if (e.type === 'model' && /\d/.test(model)) out.push([`${PLACE.test(title) ? '@' : '#'} ${model}`, 8]);
  return out;
}

/** A post, then a line in release notes, then one in a developer changelog. */
const NOTES = new Set([...DATED.map((s) => s.id), 'anthropic-changelog', 'anthropic-changelog-feed', 'openai-release-notes', 'google-app', 'google-gemma', 'spacexsi-app', 'minimax-models', 'alibaba-models', 'zai-api']);
const RANK = new Map(SOURCES.map((s) => [s.id, s.type === 'api' ? 2 : NOTES.has(s.id) ? 1 : 0]));
/** "Introducing X" and "X" name the release; "X in Codex" is about a part, and
 *  "Gemini 5 on Vertex AI" about where to find the model. */
const plainName = (e: Entry): boolean => {
  const name = e.title.split(/[:：]/)[0]?.replace(OPENING, '') ?? '';
  return key(name) === subject(e.title) && !launchAtHome(e.lab, `Introducing ${name}`);
};
const better = (a: Entry, b: Entry): boolean => {
  if (CJK.test(a.title) !== CJK.test(b.title)) return CJK.test(b.title);
  const rank = (RANK.get(a.source) ?? 0) - (RANK.get(b.source) ?? 0);
  if (rank !== 0) return rank < 0;
  if (plainName(a) !== plainName(b)) return plainName(a);
  return a.summary.length > b.summary.length;
};

const add = <K, V>(map: Map<K, V[]>, k: K, v: V, most = Infinity): void => {
  const list = map.get(k);
  if (!list) map.set(k, [v]);
  else if (list.length < most) list.push(v);
};
/** More posts under one name, or variants of one upload, than a lab ever has. */
const MANY = 200;

/** Settles what several sources say about one announcement. Input and output
 *  are newest first. Titles are looked up in maps, not compared pair by pair,
 *  so that a source with thousands of entries cannot hold up a page.
 *
 *  - A model whose weights are on the lab's Hugging Face page is open, also
 *    when the announcement came before the upload.
 *  - An upload made up to three weeks before the announcement (90 days when
 *    the announcement is of that model and nothing else), or two days after it, is part of that announcement and gets no entry of its own.
 *  - Variants of a model that one page lists on the same day are one entry.
 *  - Of two entries for one announcement, for example on the blog and in the API
 *    changelog, the post stays. They are one when the titles agree within three
 *    days, or when both release the same model within eight. */
export function resolve(entries: readonly Entry[]): Entry[] {
  const byLab = new Map<string, Entry[]>();
  for (const e of entries) add(byLab, e.lab, e);
  const drop = new Set<string>();
  const change = new Map<string, Partial<Entry>>();
  // announcements of a model whose weights are uploaded
  const uploaded = new Set<string>();
  // of the entries merged into one, the one collected first
  const earliest = new Map<string, Entry>();
  // an upload states the kind of its model; the entries it joins may not
  const join = (upload: Entry, into: readonly Entry[]): void => {
    drop.add(upload.id);
    const kind = kindOf(upload, upload.models);
    if (kind) for (const e of into) if (!change.get(e.id)?.kind) change.set(e.id, { ...change.get(e.id), kind });
  };
  for (const list of byLab.values()) {
    const uploads = list.filter(isUpload).map((e) => ({ e, label: aliased(e.title.replace(HUB, '')) })).map((u) => ({ ...u, sizes: sizes(u.label), spelling: norm(u.label), full: key(familyOf(u.label.replace(/ /g, '-'))) })).map((u) => ({ ...u, name: u.full.replace(STAMP, '') }));
    const posts = (uploads.length > 0 ? list : []).filter((e) => !isUpload(e)).map((e) => ({ e, sizes: sizes(e.title), text: key(e.title), about: subject(titleOf(e)) })).map((p) => ({ ...p, spelling: norm(p.about) }));
    // the posts by the names of uploads they give: in the title, in either
    // reading of it, in a part of it, or as all that the post is about
    const titled = new Map<string, typeof posts>();
    const named = new Map<string, typeof posts>();
    const spelled = new Map<string, typeof posts>();
    const about = new Map<string, typeof posts>();
    const namesIn = finder(new Set(uploads.flatMap((u) => [u.full, u.name, unstaged(u.name), key(u.label), u.spelling])));
    for (const p of posts) {
      for (const name of namesIn(p.text)) add(titled, name, p, MANY);
      if (p.e.type === 'model') {
        for (const name of new Set(both(p.text).flatMap(namesIn))) add(named, name, p, MANY);
        for (const name of new Set(parts(p.e.title).flatMap(namesIn))) add(spelled, name, p, MANY);
      } else if (p.e.type === 'product' || p.e.type === 'research' || p.e.type === 'safety') {
        add(about, p.about, p, MANY);
      }
    }
    for (const u of uploads) {
      const found = new Set([u.full, u.name, unstaged(u.name)].flatMap((name) => named.get(name) ?? []));
      // in another spelling, a size both give must be the same
      if (/ |^\p{L}{5,}$/u.test(u.spelling)) for (const p of spelled.get(u.spelling) ?? []) if (p.sizes.length === 0 || u.sizes.length === 0 || u.sizes.some((s) => p.sizes.includes(s))) found.add(p);
      // a post filed as product news is the release when its title is only
      // the model's name: "Introducing Timestral"
      for (const name of [u.name, unversioned(u.name, '')]) if (name === unversioned(u.name, name)) for (const p of about.get(name) ?? []) found.add(p);
      for (const { e } of found) {
        if (uploaded.has(e.id)) continue;
        uploaded.add(e.id);
        if (e.weights !== 'open' || e.type !== 'model') change.set(e.id, { ...change.get(e.id), type: 'model', weights: 'open' });
      }
      // "LFM2.5-2.6B" is the post about that size, when there is one
      const exact = (titled.get(key(u.label)) ?? []).filter((p) => found.has(p));
      const spelling = norm(u.name);
      const into = (exact.length > 0 ? exact : [...found]).filter((p) => {
        const after = p.e.published - u.e.published;
        // a repository can be made long before its model is announced
        const days = p.about === u.name || (p.spelling === spelling && (p.sizes.length === 0 || u.sizes.length > 0)) ? 90 : 21;
        return after >= -2 * DAY && after <= days * DAY;
      });
      if (into.length > 0) join(u.e, into.map((p) => p.e));
    }
    // variants a lab put out the same day, "X" with "X Turbo" and "X Base", are
    // one release, which lists them
    const whole = new Map(list.filter((e) => !drop.has(e.id) && e.type === 'model' && (HUB.test(e.title) || !/\s/.test(e.title))).map((e) => [e, key(e.title.replace(HUB, ''))] as const));
    const known = new Set(whole.values());
    const longer = new Map<string, Entry[]>();
    for (const [e, name] of whole) for (let at = name.indexOf(' '); at > 0; at = name.indexOf(' ', at + 1)) if (known.has(name.slice(0, at))) add(longer, name.slice(0, at), e, MANY);
    for (const [e, name] of whole) {
      if (drop.has(e.id)) continue;
      const variants = (longer.get(name) ?? []).filter((v) => v.source === e.source && Math.abs(v.published - e.published) <= DAY && !drop.has(v.id));
      if (variants.length < 2) continue;
      for (const v of variants) join(v, [e]);
      change.set(e.id, { ...change.get(e.id), summary: `${e.summary} Also released: ${variants.map((v) => v.title.replace(HUB, '')).join(', ')}.`.trim() });
    }
    const sources = [...new Set(list.map((e) => e.source))];
    // launches on the lab's own platform, by the marks of their whole title
    const launches = new Map<string, Entry[]>();
    for (const e of list) if (titleOf(e) !== e.title) for (const [mark] of marks({ ...e, type: 'api' })) add(launches, mark, e, MANY);
    // "Composer 3 in Cursor" is the line about "Introducing Composer 3 in Cursor",
    // so it has the marks of that launch too
    const marked = (e: Entry, given?: readonly string[]): [mark: string, days: number][] => {
      if (launches.size > 0) for (const [mark, days] of marks(e, sources)) {
        const launch = launches.get(mark)?.find((x) => Math.abs(x.published - e.published) <= days * DAY);
        if (launch) return [...marks(e, given), ...marks({ ...e, title: launch.title, type: 'model' }, given)];
      }
      return marks(e, given);
    };
    const kept: Entry[] = [];
    const place = new Map<Entry, number>();
    // the entries that stand under each mark, by their place in `kept`
    const under = new Map<string, { e: Entry; n: number }[]>();
    const put = (e: Entry, n: number): void => {
      kept[n] = e;
      place.set(e, n);
      for (const [mark] of marked(e)) {
        const there = under.get(mark) ?? [];
        let i = there.length;
        while (i > 0 && (there[i - 1]?.n ?? 0) > n) i -= 1;
        there.splice(i, 0, { e, n });
        under.set(mark, there);
      }
    };
    let passed = 0;
    let from = 0;
    for (const e of list) {
      if (drop.has(e.id)) continue;
      // the search goes back to the last entry that is over eight days newer
      for (let x = list[passed]; x && x.published - e.published > 8 * DAY; x = list[(passed += 1)]) {
        const n = place.get(x) ?? -1;
        if (kept[n] === x) from = Math.max(from, n + 1);
      }
      let n = -1;
      for (const [mark, days] of marked(e, sources)) {
        const there = under.get(mark) ?? [];
        let last = there.at(-1);
        // one that is replaced or too far off now is so for every later entry
        while (last && (kept[last.n] !== last.e || last.e.published - e.published > days * DAY)) {
          there.pop();
          last = there.at(-1);
        }
        n = Math.max(n, last?.n ?? -1);
      }
      const twin = n >= from ? kept[n] : undefined;
      if (!twin) {
        put(e, kept.length);
        continue;
      }
      const [stay, go] = better(e, twin) ? [e, twin] : [twin, e];
      drop.add(go.id);
      if (uploaded.has(go.id)) uploaded.add(stay.id);
      // both as an upload or an earlier merge left them
      const [s, g] = [{ ...stay, ...change.get(stay.id) }, { ...go, ...change.get(go.id) }];
      // a model release outranks the type a second source gives it
      const type = s.type === 'model' || g.type === 'model' ? 'model' : s.type;
      // subscribers already have whichever came first, so its id goes on
      const first = [stay, go].map((x) => earliest.get(x.id) ?? x).sort((a, b) => a.seen - b.seen || (a.id < b.id ? -1 : 1))[0] ?? stay;
      earliest.set(stay.id, first);
      const both = (k: 'models' | 'products'): string[] => [...new Set([...s[k], ...g[k]])];
      change.set(stay.id, { ...change.get(stay.id), feedId: first.id, type, models: both('models'), products: both('products'), stage: s.stage ?? g.stage, weights: uploaded.has(stay.id) ? 'open' : s.weights ?? g.weights, kind: s.kind ?? g.kind });
      if (stay !== twin) put(stay, n);
    }
  }
  return entries
    .filter((e) => !drop.has(e.id))
    .map((e) => ({ ...e, ...change.get(e.id) }))
    .map((e) => ({ ...e, kind: e.type === 'model' ? kindOf(e, e.models) ?? e.kind : null }));
}
