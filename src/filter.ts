import { ALIASES, LABS, LAB_BY_ID, SOURCES, hasSources } from './labs.ts';
import { familyOf } from './parse.ts';
import type { Entry, EntryType, Stage, Weights } from './types.ts';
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
  weights: WeightsChoice[];
  type: EntryType[];
  stage: Stage[];
  country: string[];
  days: number | null;
  q: string;
}

export interface Option {
  value: string;
  label: string;
}

export type Facet = 'lab' | 'weights' | 'type' | 'stage' | 'country';

export const TYPES: readonly { value: EntryType; label: string }[] = [
  { value: 'model', label: 'Model release' },
  { value: 'api', label: 'API and developers' },
  { value: 'product', label: 'Product' },
  { value: 'research', label: 'Research' },
  { value: 'safety', label: 'Safety and policy' },
  { value: 'company', label: 'Company' },
];
export const STAGES: readonly { value: Stage; label: string }[] = [
  { value: 'preview', label: 'Preview or beta' },
  { value: 'ga', label: 'Generally available' },
  { value: 'retired', label: 'Deprecated or retired' },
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
  weights: (v) => WEIGHTS.some((o) => o.value === v),
  type: (v) => TYPES.some((o) => o.value === v),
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

/** The first facet that has values, none of them known. */
export function unknownFilter(params: URLSearchParams): Facet | null {
  return FACETS.find((facet) => {
    const values = given(params, facet);
    return values.length > 0 && !values.some(ALLOWED[facet]);
  }) ?? null;
}

/** Reads the query string. Unknown values are dropped. */
export function parseFilters(params: URLSearchParams): Filters {
  const pick = <T extends string>(facet: Facet): T[] => given(params, facet).filter(ALLOWED[facet]) as T[];
  // without the script, the form can send a lab the chosen scope leaves out
  const lab = pick<string>('lab').filter((id) => params.get('scope') !== 'frontier' || inScope('frontier', id));
  // a link to a lab outside the frontier group implies the wider scope
  const scope: Scope = params.get('scope') === 'all' || lab.some((id) => !inScope('frontier', id)) ? 'all' : 'frontier';
  const days = Number(params.get('days'));
  return {
    scope,
    lab,
    weights: pick<WeightsChoice>('weights'),
    type: pick<EntryType>('type'),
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
  for (const key of ['lab', 'weights', 'type', 'stage', 'country'] as const) for (const v of f[key]) p.append(key, v);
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

export const weightsOf = (e: Entry): WeightsChoice | null => e.weights ?? (e.type === 'model' ? 'none' : null);

const valueOf: Record<Facet, (e: Entry) => string | null> = {
  lab: (e) => e.lab,
  weights: weightsOf,
  type: (e) => e.type,
  stage: (e) => e.stage,
  country: (e) => LAB_BY_ID.get(e.lab)?.country ?? null,
};
const FACETS: readonly Facet[] = ['lab', 'weights', 'type', 'stage', 'country'];

const fold = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

const folded = new WeakMap<Entry, string>();
/** What a search looks through, folded once per entry. */
function searchable(e: Entry): string {
  let text = folded.get(e);
  if (text === undefined) {
    text = fold(`${e.title} ${e.summary} ${LAB_BY_ID.get(e.lab)?.name ?? ''} ${ALIASES[e.lab] ?? ''}`);
    folded.set(e, text);
  }
  return text;
}

function matches(e: Entry, f: Filters, now: number, terms: string[], skip?: Facet): boolean {
  if (!inScope(f.scope, e.lab)) return false;
  if (f.days && e.published < now - f.days * 86400) return false;
  for (const facet of FACETS) {
    if (facet === skip) continue;
    const chosen = f[facet] as string[];
    if (chosen.length === 0) continue;
    const v = valueOf[facet](e);
    if (v === null || !chosen.includes(v)) return false;
  }
  if (terms.length > 0) {
    const text = searchable(e);
    if (!terms.every((t) => text.includes(t))) return false;
  }
  return true;
}

const termsOf = (q: string): string[] => fold(q).replace(/["“”]/g, ' ').split(' ').filter(Boolean);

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
      const v = valueOf[facet](e);
      if (v !== null && matches(e, f, now, terms, facet)) map.set(v, (map.get(v) ?? 0) + 1);
    }
    out[facet] = map;
  }
  return out;
}

/** The labs a scope offers: the ones the collector follows. */
export function labOptions(scope: Scope): Option[] {
  return LABS.filter((l) => hasSources(l.id) && inScope(scope, l.id)).map((l) => ({ value: l.id, label: l.name }));
}

export function countryOptions(scope: Scope): Option[] {
  const codes = new Set(LABS.filter((l) => hasSources(l.id) && inScope(scope, l.id)).map((l) => l.country));
  return [...codes].map((c) => ({ value: c, label: countryName(c) })).sort((a, b) => a.label.localeCompare(b.label));
}

/** One line that names the view, for the feed title and the page title. */
export function describe(f: Filters): string {
  const parts: string[] = [];
  if (f.lab.length > 0) parts.push(f.lab.map((id) => LAB_BY_ID.get(id)?.name ?? id).join(', '));
  else parts.push(f.scope === 'all' ? 'All labs' : 'Frontier labs');
  if (f.weights.length > 0) parts.push(f.weights.map((v) => labelOf(WEIGHTS, v)).join(', '));
  if (f.type.length > 0) parts.push(f.type.map((v) => labelOf(TYPES, v)).join(', '));
  if (f.stage.length > 0) parts.push(f.stage.map((v) => labelOf(STAGES, v)).join(', '));
  if (f.country.length > 0) parts.push(f.country.map(countryName).join(', '));
  if (f.days) parts.push(labelOf(PERIODS, f.days));
  if (f.q) parts.push(`“${f.q}”`);
  return parts.join(' · ');
}

const key = (title: string): string => fold(title).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The part before a colon, when there is one. */
const head = (title: string): string => key(title.split(/[:：]/)[0] ?? '');
const DAY = 86400;
const HUB = / weights on Hugging Face$/;

/** Words that turn a model's name into another model's name. */
const SIBLING = /^(?:flash|max|plus|turbo|pro|lite|mini|nano|ultra|omni|realtime|live|tts|asr|coder|code|vl|image|video|audio|embedding|livetranslate|character|highspeed|preview|next|math|ocr|vision|small|large|open|\d+)$/;

/** Whether the text names this model and not a sibling of it. */
function names(text: string, name: string): boolean {
  if (!name) return false;
  const at = ` ${text} `.indexOf(` ${name} `);
  if (at < 0) return false;
  return !SIBLING.test(text.slice(at + name.length).trim().split(' ')[0] ?? '');
}

const OPENING = /^\s*(?:introducing|announcing|announced|released|releasing|previewing|meet)\s+/i;
/** "0813" or "2026-06-22" at the end of a model's name. */
const STAMP = /(?: \d{4} \d\d \d\d| (?:0\d|1[0-2])[0-3]\d)$/;

/** What a model release is about: the title without its parentheses, its
 *  opening verb and everything from the first clause on. */
const subject = (title: string): string =>
  key(
    title
      .replace(/\([^)]*\)/g, ' ')
      .replace(OPENING, '')
      .replace(/\bGemini (?=Nano Banana)/i, '')
      .split(/[:：,–—]|\s(?:is|are|for|with|in|brings|lets|generally|now|available)\s/i)[0] ?? '',
  )
    .replace(/^the /, '')
    .replace(/ (?:release|ga|(?:model )?family)$/, '')
    .replace(STAMP, '')
    // "GPT-6 Sol and GPT-6 Luna" is "GPT-6 Sol and Luna"
    .replace(/^([a-z]+(?: \d+)+ )(.*? and )\1/, '$1$2');

/** A model's name without its trailing version, when the other name has none. */
const unversioned = (name: string, other: string): string => (/\d/.test(other) ? name : name.replace(/(?: \d+)+$/, ''));

/** Same announcement under two titles: equal, or one is the part of the
 *  other that stands before its colon, or both release the same model. */
const sameTitle = (a: Entry, b: Entry): boolean => {
  const [ka, kb] = [key(a.title), key(b.title)];
  const near = Math.abs(a.published - b.published) <= 3 * DAY;
  if (near && (ka === kb || head(a.title) === kb || head(b.title) === ka)) return true;
  return a.type === 'model' && b.type === 'model' && a.stage !== 'retired' && b.stage !== 'retired' && subject(a.title) === subject(b.title) && /\d/.test(subject(a.title));
};

/** A post, then a line in release notes, then one in a developer changelog. */
const NOTES = new Set(['anthropic-changelog', 'anthropic-changelog-feed', 'openai-release-notes', 'google-app', 'google-gemma', 'spacexsi-app', 'minimax-models', 'alibaba-models', 'zai-api']);
const RANK = new Map(SOURCES.map((s) => [s.id, s.type === 'api' ? 2 : NOTES.has(s.id) ? 1 : 0]));
/** "Introducing X" and "X" name the release; "X in Codex" is about a part. */
const plainName = (title: string): boolean => key(title.split(/[:：]/)[0]?.replace(OPENING, '') ?? '') === subject(title);
const better = (a: Entry, b: Entry): boolean => {
  if (CJK.test(a.title) !== CJK.test(b.title)) return CJK.test(b.title);
  const rank = (RANK.get(a.source) ?? 0) - (RANK.get(b.source) ?? 0);
  if (rank !== 0) return rank < 0;
  if (plainName(a.title) !== plainName(b.title)) return plainName(a.title);
  return a.summary.length > b.summary.length;
};

/** Settles what several sources say about one announcement. Input and output
 *  are newest first.
 *
 *  - A model whose weights are on the lab's Hugging Face page is open, also
 *    when the announcement came before the upload.
 *  - An upload made up to three weeks before the announcement (60 days when
 *    the announcement is of that model and nothing else), or two days after it, is part of that announcement and gets no entry of its own.
 *  - Of two entries for one announcement, for example on the blog and in the API
 *    changelog, the post stays. They are one when the titles agree within three
 *    days, or when both release the same model within eight. */
export function resolve(entries: readonly Entry[]): Entry[] {
  const byLab = new Map<string, Entry[]>();
  for (const e of entries) {
    const list = byLab.get(e.lab);
    if (list) list.push(e);
    else byLab.set(e.lab, [e]);
  }
  const drop = new Set<string>();
  const change = new Map<string, Partial<Entry>>();
  for (const list of byLab.values()) {
    const uploads = list.filter((e) => HUB.test(e.title)).map((e) => ({ e, full: key(familyOf(e.title.replace(HUB, '').replace(/ /g, '-'))) })).map((u) => ({ ...u, name: u.full.replace(STAMP, '') }));
    const models = list.filter((e) => !HUB.test(e.title)).map((e) => ({ e, text: key(e.title), about: subject(e.title) }));
    for (const u of uploads) {
      for (const m of models) {
        // a post filed as product news is the release when its title is only
        // the model's name: "Introducing Timestral"
        const same = m.e.type === 'model' ? names(m.text, u.full) || names(m.text, u.name) : m.e.type === 'product' && m.about === unversioned(u.name, m.about);
        if (!same) continue;
        if (m.e.weights !== 'open' || m.e.type !== 'model') change.set(m.e.id, { type: 'model', weights: 'open' });
        const after = m.e.published - u.e.published;
        // a repository can be made long before its model is announced
        if (after >= -2 * DAY && after <= (m.about === u.name ? 60 : 21) * DAY) drop.add(u.e.id);
      }
    }
    const kept: Entry[] = [];
    for (const e of list) {
      if (drop.has(e.id)) continue;
      // newest first, so only the end of the list can be near enough
      let twin: Entry | undefined;
      for (let i = kept.length - 1; i >= 0 && !twin; i -= 1) {
        const k = kept[i];
        if (!k || k.published - e.published > 8 * DAY) break;
        if (sameTitle(k, e)) twin = k;
      }
      if (!twin) {
        kept.push(e);
        continue;
      }
      const [stay, go] = better(e, twin) ? [e, twin] : [twin, e];
      drop.add(go.id);
      // a model release outranks the type a second source gives it
      const type = stay.type === 'model' || go.type === 'model' ? 'model' : stay.type;
      // subscribers already have whichever came first, so its id goes on
      const first = [stay, go].sort((a, b) => a.seen - b.seen || (a.id < b.id ? -1 : 1))[0] ?? stay;
      const feedId = change.get(first.id)?.feedId ?? first.id;
      change.set(stay.id, { ...change.get(stay.id), feedId, type, stage: stay.stage ?? go.stage, weights: change.get(go.id)?.weights ?? change.get(stay.id)?.weights ?? stay.weights ?? go.weights });
      if (stay !== twin) kept[kept.indexOf(twin)] = stay;
    }
  }
  return entries.filter((e) => !drop.has(e.id)).map((e) => ({ ...e, ...change.get(e.id) }));
}
