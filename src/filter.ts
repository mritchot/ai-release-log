import { LABS, LAB_BY_ID, SOURCES, hasSources } from './labs.ts';
import { familyOf } from './parse.ts';
import type { Entry, EntryType, Stage, Weights } from './types.ts';
import { CJK, countryName } from './util.ts';

export type Scope = 'frontier' | 'all';

/** What the reader chose. The page, its counts and both feeds read it from
 *  the same query string. */
export interface Filters {
  scope: Scope;
  lab: string[];
  weights: Weights[];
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
export const WEIGHTS: readonly { value: Weights; label: string }[] = [
  { value: 'open', label: 'Open weights' },
  { value: 'closed', label: 'Closed' },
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

/** Reads the query string. Unknown values are dropped. */
export function parseFilters(params: URLSearchParams): Filters {
  const pick = <T extends string>(name: string, allowed: (v: string) => boolean): T[] =>
    [...new Set(params.getAll(name).flatMap((v) => v.split(',')))].filter(allowed) as T[];
  const lab = pick<string>('lab', (v) => LAB_BY_ID.has(v));
  // a link to a lab outside the frontier group implies the wider scope
  const scope: Scope = params.get('scope') === 'all' || lab.some((id) => !inScope('frontier', id)) ? 'all' : 'frontier';
  const days = Number(params.get('days'));
  return {
    scope,
    lab,
    weights: pick<Weights>('weights', (v) => WEIGHTS.some((o) => o.value === v)),
    type: pick<EntryType>('type', (v) => TYPES.some((o) => o.value === v)),
    stage: pick<Stage>('stage', (v) => STAGES.some((o) => o.value === v)),
    country: pick<string>('country', (v) => LABS.some((l) => l.country === v)),
    days: PERIODS.some((p) => p.value === days) ? days : null,
    q: (params.get('q') ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY),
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

const valueOf: Record<Facet, (e: Entry) => string | null> = {
  lab: (e) => e.lab,
  weights: (e) => e.weights,
  type: (e) => e.type,
  stage: (e) => e.stage,
  country: (e) => LAB_BY_ID.get(e.lab)?.country ?? null,
};
const FACETS: readonly Facet[] = ['lab', 'weights', 'type', 'stage', 'country'];

const fold = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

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
    const text = fold(`${e.title} ${e.summary} ${LAB_BY_ID.get(e.lab)?.name ?? ''}`);
    if (!terms.every((t) => text.includes(t))) return false;
  }
  return true;
}

const termsOf = (q: string): string[] => fold(q).split(' ').filter(Boolean);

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

/** What a model release is about: the title without its parentheses, its
 *  opening verb and everything from the first clause on. */
const subject = (title: string): string =>
  key(
    title
      .replace(/\([^)]*\)/g, ' ')
      .replace(/^\s*(?:introducing|announcing|announced|released|releasing|meet)\s+/i, '')
      .split(/[:：,–—]|\s(?:is|are|for|with|in|brings|lets|generally|now|available)\s/i)[0] ?? '',
  );

/** Same announcement under two titles: equal, or one is the part of the
 *  other that stands before its colon, or both release the same model. */
const sameTitle = (a: Entry, b: Entry): boolean => {
  const [ka, kb] = [key(a.title), key(b.title)];
  if (ka === kb || head(a.title) === kb || head(b.title) === ka) return true;
  return a.type === 'model' && b.type === 'model' && a.stage !== 'retired' && b.stage !== 'retired' && subject(a.title) === subject(b.title) && /\d/.test(subject(a.title));
};

/** A post says more than a line in a developer changelog. */
const API = new Set(SOURCES.filter((s) => s.type === 'api').map((s) => s.id));
const better = (a: Entry, b: Entry): boolean => {
  if (CJK.test(a.title) !== CJK.test(b.title)) return CJK.test(b.title);
  if (API.has(a.source) !== API.has(b.source)) return API.has(b.source);
  return a.summary.length > b.summary.length;
};

/** Settles what several sources say about one announcement. Input and output
 *  are newest first.
 *
 *  - A model whose weights are on the lab's Hugging Face page is open, also
 *    when the announcement came before the upload.
 *  - An upload made up to three weeks before the announcement, or a day after
 *    it, is part of that announcement and gets no entry of its own.
 *  - Of two entries for one announcement within three days, for example on the
 *    blog and in the API changelog, the post stays, or the longer summary. */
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
    const uploads = list.filter((e) => HUB.test(e.title)).map((e) => ({ e, name: key(familyOf(e.title.replace(HUB, '').replace(/ /g, '-'))) }));
    const models = list.filter((e) => e.type === 'model' && !HUB.test(e.title)).map((e) => ({ e, text: key(e.title) }));
    for (const u of uploads) {
      for (const m of models) {
        if (!names(m.text, u.name)) continue;
        if (m.e.weights !== 'open') change.set(m.e.id, { weights: 'open' });
        const after = m.e.published - u.e.published;
        if (after >= -2 * DAY && after <= 21 * DAY) drop.add(u.e.id);
      }
    }
    const kept: Entry[] = [];
    for (const e of list) {
      if (drop.has(e.id)) continue;
      // newest first, so only the end of the list can be within three days
      let twin: Entry | undefined;
      for (let i = kept.length - 1; i >= 0 && !twin; i -= 1) {
        const k = kept[i];
        if (!k || k.published - e.published > 3 * DAY) break;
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
      change.set(stay.id, { ...change.get(stay.id), type, stage: stay.stage ?? go.stage, weights: change.get(go.id)?.weights ?? change.get(stay.id)?.weights ?? stay.weights ?? go.weights });
      if (stay !== twin) kept[kept.indexOf(twin)] = stay;
    }
  }
  return entries.filter((e) => !drop.has(e.id)).map((e) => ({ ...e, ...change.get(e.id) }));
}
