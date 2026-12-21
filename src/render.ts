import {
  countryOptions,
  describe,
  FACETS,
  KINDS,
  labelOf,
  labOf,
  labOptions,
  parseFilters,
  PERIODS,
  STAGES,
  topicName,
  topicOptions,
  toQuery,
  TYPES,
  WEIGHTS,
  weightsOf,
  without,
  type Counts,
  type Facet,
  type Filters,
  type Option,
  type TopicOptions,
  type WeightsChoice,
} from './filter.ts';
import { FAMILIES, type Family } from './families.ts';
import { BAR, FRONTIER, REVIEWED } from './frontier.ts';
import { ALIASES, LABS, LAB_BY_ID, SOURCES } from './labs.ts';
import { CONTACT_EMAIL, SITE_DESCRIPTION, SITE_NAME, SITE_ORIGIN, USER_AGENT } from './site.ts';
import { browserNote, movedNote, uncheckedNote, type Stats, type Tally, type Traffic } from './stats.ts';
import type { Entry, Lab, SourceState } from './types.ts';
import { clock, countryName, esc, fmt, isoDay, langOf, longDay, shortDay } from './util.ts';

/** Rows shown first, and added by each "Show more". */
export const PAGE = 40;
/** Rows a single page can show. */
export const MAX_SHOW = 2000;

type Path = '/' | '/labs/' | '/feeds/' | '/contact/';

const NAV: readonly { href: Path; label: string }[] = [
  { href: '/', label: 'Changelog' },
  { href: '/labs/', label: 'Labs' },
  { href: '/feeds/', label: 'Feeds' },
  { href: '/contact/', label: 'Contact' },
];

const ext = 'target="_blank" rel="noopener noreferrer"';

interface Shell {
  path: Path | null;
  title: string;
  description: string;
  /** Query string the page's alternate feed links carry. */
  feedQuery?: string;
  main: string;
  noindex?: boolean;
  /** Path of the page search engines should index; left out on pages that
   *  are not indexed. */
  canonical?: string;
  /** Origin for the site's own links, on a page served from another host. */
  site?: string;
}

function shell({ path, title, description, feedQuery = '', main, noindex, canonical, site = '' }: Shell): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<script src="/theme.js"></script>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">\n' : canonical ? `<link rel="canonical" href="${SITE_ORIGIN}${esc(canonical)}">\n` : ''}<link rel="alternate" type="application/rss+xml" title="${SITE_NAME} (RSS)" href="${site}/feed.xml${esc(feedQuery)}">
<link rel="alternate" type="application/atom+xml" title="${SITE_NAME} (Atom)" href="${site}/atom.xml${esc(feedQuery)}">
<link rel="preload" href="/fonts/newsreader-latin-500.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/hanken-grotesk-latin-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/fonts.css">
<link rel="stylesheet" href="/css/site.css">
<script src="/changelog.js" defer></script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-head">
  <div class="frame">
    <a class="home" href="${site}/"><svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><path class="logo-fill" d="M3 3h16v16H3z"/><path class="logo-line" d="M14.5 22.5v5h13v-13h-5"/></svg>${SITE_NAME}</a>
    <nav aria-label="Site"><ul class="sections">
${NAV.map((n) => `      <li><a href="${site}${n.href}"${n.href === path ? ' aria-current="page"' : ''}>${n.label}</a></li>`).join('\n')}
    </ul></nav>
  </div>
</header>
<main id="main">
<div class="frame shell">
${main}
</div>
</main>
<footer class="site-foot">
  <div class="frame">
    <ul>
      <li><a href="${site}/feeds/">Feeds</a></li>
    </ul>
    <div class="foot-end">
    <a href="https://ritchot.me/" ${ext}>Made by Michael Ritchot</a>
    <button class="theme-toggle" type="button" aria-label="Theme: Auto. Activate for Light.">Theme <span class="theme-state">Auto</span></button>
    </div>
  </div>
</footer>
</body>
</html>
`;
}

/** Solid square for closed, outlined square for open. The word always
 *  stands beside it. */
const mark = (w: WeightsChoice): string => (w === 'none' ? '' : `<span class="mark ${w}" aria-hidden="true"></span>`);

const nameOf: Record<Facet, (v: string) => string> = {
  lab: (v) => LAB_BY_ID.get(v)?.name ?? v,
  weights: (v) => labelOf(WEIGHTS, v),
  type: (v) => labelOf(TYPES, v),
  model: (v) => topicName('model', v),
  product: (v) => topicName('product', v),
  kind: (v) => labelOf(KINDS, v),
  stage: (v) => labelOf(STAGES, v),
  country: countryName,
};

const lang = (text: string): string => {
  const l = langOf(text);
  return l ? ` lang="${l}"` : '';
};

/** The address of the changelog with one filter on, in the current scope. */
const only = (scope: Filters['scope'], facet: Facet, value: string): string =>
  `/${esc(toQuery({ ...parseFilters(new URLSearchParams()), scope, [facet]: [value] }))}`;

/** A roundup can name many models; its row shows the first few. */
const MAX_MODEL_TAGS = 3;

function row(e: Entry, scope: Filters['scope']): string {
  const lab = LAB_BY_ID.get(e.lab);
  const weights = weightsOf(e);
  const tag = (facet: Facet, value: string, label: string, before = ''): string =>
    `<li><a class="tag caption" href="${only(scope, facet, value)}">${before}${label}</a></li>`;
  const tags = [
    weights ? tag('weights', weights, labelOf(WEIGHTS, weights), mark(weights)) : '',
    tag('type', e.type, labelOf(TYPES, e.type)),
    e.stage ? tag('stage', e.stage, labelOf(STAGES, e.stage)) : '',
    ...e.models.slice(0, MAX_MODEL_TAGS).map((m) => tag('model', m, esc(topicName('model', m)))),
  ].join('');
  return `<li class="post" id="e-${esc(e.id)}"><article>
<p class="kicker caption"><a href="${only(scope, 'lab', e.lab)}">${esc(lab?.name ?? e.lab)}</a><time datetime="${e.hasTime ? new Date(e.published * 1000).toISOString() : isoDay(e.published)}"><span class="on-day">${shortDay(e.published)}</span>${e.hasTime ? `<span>${clock(e.published)}</span>` : ''}</time></p>
<h3 class="title"><a href="${esc(e.url)}" ${ext}${lang(e.title)}>${esc(e.title)}</a></h3>
${e.summary ? `<p class="summary"${lang(e.summary)}>${esc(e.summary)}</p>\n` : ''}<ul class="tags" aria-label="Filter by">${tags}</ul>
</article></li>`;
}

/** Rows grouped by UTC day, newest first. */
export function days(entries: readonly Entry[]): { day: string; entries: Entry[] }[] {
  const out: { day: string; entries: Entry[] }[] = [];
  for (const e of entries) {
    const day = isoDay(e.published);
    const last = out.at(-1);
    if (last?.day === day) last.entries.push(e);
    else out.push({ day, entries: [e] });
  }
  return out;
}

interface Group {
  facet: Facet;
  label: string;
  options: readonly Option[];
  open: boolean;
  /** Options shown before "Show all". */
  first?: number;
}

/** Options past which a group gets a box to find one by name. */
const FIND_FROM = 40;

const frontierCountries = new Set(countryOptions('frontier').map((o) => o.value));

/** Whether the default view offers this value, so the script can untick the
 *  others when the reader returns to it. */
const isFrontier = (facet: Facet, value: string): boolean =>
  facet === 'country' ? frontierCountries.has(value) : LAB_BY_ID.get(labOf(facet, value) ?? '')?.frontier === true;

function checks(g: Group, f: Filters, counts: Counts): string {
  const chosen = f[g.facet] as string[];
  const option = (o: Option): string => {
    const n = counts[g.facet].get(o.value) ?? 0;
    const on = chosen.includes(o.value);
    const m = g.facet === 'weights' ? mark(o.value as WeightsChoice) : '';
    const also = g.facet === 'lab' && ALIASES[o.value] ? ` data-also="${esc(ALIASES[o.value] ?? '')}"` : '';
    return `<li${also}><label${n === 0 && !on ? ' class="none"' : ''}><input type="checkbox" name="${g.facet}" value="${esc(o.value)}"${on ? ' checked' : ''}${isFrontier(g.facet, o.value) ? ' data-frontier' : ''}><span class="opt">${m}${esc(o.label)}</span><span class="n">${fmt(n)}</span></label></li>`;
  };
  // a chosen value stays in the form when the group does not offer it
  const missing = chosen.filter((v) => !g.options.some((o) => o.value === v)).map((v) => ({ value: v, label: nameOf[g.facet](v) }));
  const split = g.first && g.options.length > g.first + 2 ? g.first : g.options.length;
  const rest = g.options.slice(split);
  const more = rest.length > 0
    ? `<details class="rest" data-facet="${g.facet}-rest"${rest.some((o) => chosen.includes(o.value)) ? ' open' : ''}>
<summary class="caption">${fmt(rest.length)} more</summary>
<ul>${rest.map(option).join('')}</ul>
</details>`
    : '';
  const what = g.label.toLowerCase();
  const find = g.options.length >= FIND_FROM ? `<input class="find" type="search" data-find="${g.facet}" placeholder="Find a ${what}" aria-label="Find a ${what}" autocomplete="off"><p class="none-found caption" role="status"></p>` : '';
  return `<details class="facet" data-facet="${g.facet}"${g.open || chosen.length > 0 ? ' open' : ''}>
<summary class="caption">${g.label}${chosen.length > 0 ? `<span class="n">${chosen.length}</span>` : ''}</summary>
${find}<ul>${[...missing, ...g.options.slice(0, split)].map(option).join('')}</ul>${more}
</details>`;
}

const radio = (name: string, value: string, label: string, on: boolean): string =>
  `<li><label><input type="radio" name="${name}" value="${value}"${on ? ' checked' : ''}><span class="opt">${label}</span></label></li>`;

const SEARCH_ICON =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="6"/><path d="M13 13l4.5 4.5"/></svg>';

function filterForm(f: Filters, counts: Counts, topics: TopicOptions, matched: number): string {
  const frontier = labOptions('frontier').length;
  const all = labOptions('all').length;
  const groups: Group[] = [
    { facet: 'weights', label: 'Model weights', options: WEIGHTS, open: true },
    { facet: 'lab', label: 'Lab', options: labOptions(f.scope), open: false, first: frontier },
    { facet: 'model', label: 'Model', options: topics.model, open: false, first: 10 },
    { facet: 'product', label: 'Product', options: topics.product, open: false, first: 10 },
    { facet: 'type', label: 'Type', options: TYPES, open: false },
    { facet: 'kind', label: 'Kind of model', options: KINDS, open: false },
    { facet: 'stage', label: 'Launch stage', options: STAGES, open: false },
    { facet: 'country', label: 'Country', options: countryOptions(f.scope), open: false },
  ];
  const active = FACETS.reduce((n, facet) => n + f[facet].length, f.days ? 1 : 0);
  const q = esc(toQuery(f));
  const reset = active > 0 || f.q ? `<a href="${f.scope === 'all' ? '/?scope=all' : '/'}">Reset</a>` : '';
  return `<form class="filters controls" id="filters" method="get" action="/" role="search" aria-label="Announcements">
<div class="search">${SEARCH_ICON}<input type="search" id="q" name="q" value="${esc(f.q)}" placeholder="Search" aria-label="Search announcements" maxlength="80" autocomplete="off"></div>
<button class="toggle" type="button" aria-expanded="false" aria-controls="facets">Filter${active > 0 ? `<span class="n">${active}</span>` : ''}</button>
<fieldset class="scope"><legend class="sr-only">Labs shown</legend><ul>
${radio('scope', 'frontier', `Frontier <span class="n">${frontier}</span>`, f.scope === 'frontier')}
${radio('scope', 'all', `All <span class="n">${all}</span>`, f.scope === 'all')}
</ul></fieldset>
<div id="facets">
<div class="filter-head"><h2>Filter</h2>${reset}</div>
<div class="filter-scroll">
${groups.filter((g) => g.options.length > 0 || f[g.facet].length > 0).map((g) => checks(g, f, counts)).join('\n')}
<details class="facet" data-facet="days"${f.days ? ' open' : ''}>
<summary class="caption">Date</summary>
<ul>
${radio('days', '', 'Any time', f.days === null)}
${PERIODS.map((p) => radio('days', String(p.value), p.label, f.days === p.value)).join('\n')}
</ul>
</details>
</div>
<button class="apply" type="submit">Apply filters</button>
<button class="button done" type="button">Show ${fmt(matched)} ${matched === 1 ? 'announcement' : 'announcements'}</button>
</div>
<div class="follow"><p class="caption">Follow this view</p><ul>${(['RSS', 'Atom'] as const)
    .map((n) => {
      const href = `/${n === 'RSS' ? 'feed' : 'atom'}.xml${q}`;
      return `<li><a href="${href}">${n}</a><button class="copy caption" type="button" aria-label="Copy ${n} link" data-name="${n}" data-href="${href}">Copy link</button></li>`;
    })
    .join('')}</ul></div>
</form>`;
}

/** Filters that get a chip of their own. Each chip's link repeats them all. */
const MAX_CHIPS = 20;

function chips(f: Filters): string {
  const out: string[] = [];
  let left = 0;
  const chip = (label: string, next: Filters): void => {
    out.push(`<li><a class="chip tag caption" href="/${esc(toQuery(next))}" aria-label="Remove filter: ${esc(label)}">${esc(label)}<span class="x" aria-hidden="true"></span></a></li>`);
  };
  for (const facet of FACETS) {
    for (const v of f[facet]) {
      if (out.length < MAX_CHIPS) chip(nameOf[facet](v), without(f, facet, v));
      else left += 1;
    }
  }
  if (left > 0) out.push(`<li><span class="tag caption">${fmt(left)} more</span></li>`);
  if (f.days) chip(labelOf(PERIODS, f.days), { ...f, days: null });
  if (f.q) chip(`“${f.q}”`, { ...f, q: '' });
  if (out.length === 0) return '';
  const clear = f.scope === 'all' ? '/?scope=all' : '/';
  return `<ul class="chips" aria-label="Active filters">${out.join('')}${out.length > 1 ? `<li><a class="clear caption" href="${clear}">Clear all</a></li>` : ''}</ul>`;
}

export interface ChangelogView {
  filters: Filters;
  /** Every match, newest first. */
  matches: readonly Entry[];
  counts: Counts;
  topics: TopicOptions;
  show: number;
  /** Unix seconds of the last completed check, or null before the first. */
  checked: number | null;
}

/** The days of a timeline, as the changelog draws them. */
const timeline = (entries: readonly Entry[], scope: Filters['scope']): string =>
  days(entries)
    .map(
      (g, i) => `<div class="day${i === 0 ? ' latest on' : ''}">
<h2 class="when caption"><time datetime="${g.day}">${shortDay(g.entries[0]?.published ?? 0)}</time></h2>
<ol class="posts">
${g.entries.map((e) => row(e, scope)).join('\n')}
</ol>
</div>`,
    )
    .join('\n');

export function renderChangelog({ filters: f, matches, counts, topics, show, checked }: ChangelogView): string {
  const shown = matches.slice(0, show);
  const more = matches.length - shown.length;
  const nextId = matches[show]?.id;
  const list = timeline(shown, f.scope);
  const empty = `<div class="empty"><h2>No announcements match these filters</h2><p><a href="${f.scope === 'all' ? '/?scope=all' : '/'}">Reset the filters</a></p></div>`;
  const count = `${fmt(matches.length)} ${matches.length === 1 ? 'announcement' : 'announcements'}`;
  const isDefault = toQuery(f) === '';
  const active = chips(f);
  return shell({
    path: '/',
    canonical: '/',
    title: isDefault ? SITE_NAME : `${describe(f)} · ${SITE_NAME}`,
    description: SITE_DESCRIPTION,
    feedQuery: toQuery(f),
    // one indexable page; each filter combination is a view of it
    noindex: !isDefault,
    main: `<div class="lead">
<div><h1>Changelog</h1><p class="lede">${checked ? `Sources last checked <time datetime="${new Date(checked * 1000).toISOString()}">${longDay(checked)}, ${clock(checked)}</time>` : 'Sources not checked yet'}</p></div>
${filterForm(f, counts, topics, matches.length)}
</div>
<div class="body">
<p class="sr-only" id="count" role="status">${count}</p>
<div class="results" id="results">
${active ? `<div class="active"><p class="caption">${count}</p>${active}</div>` : ''}
${matches.length > 0 ? list : empty}
${more > 0 && show >= MAX_SHOW ? `<p class="more">${fmt(more)} older announcements are not shown. Choose a lab, a model or a type to reach them.</p>` : more > 0 ? `<p class="more"><a class="button" href="/${esc(toQuery(f, { show: String(show + PAGE) }))}#e-${esc(nextId ?? '')}">Show ${fmt(Math.min(PAGE, more))} more</a></p>` : ''}
</div>
</div>`,
  });
}

const OPENNESS: Record<Lab['openness'], string> = {
  open: 'Open weights',
  closed: 'Closed weights',
  both: 'Open and closed weights',
  none: 'No public models yet',
};

/** The rule for the frontier group, above its labs. */
const frontierNote = (): string =>
  `A lab is frontier when its best model matches or beats every model that was already out 12 months before the review, within a margin of error. Scores are from the <a href="https://epoch.ai/benchmarks/eci" ${ext}>Epoch Capabilities Index</a> by Epoch AI (<a href="https://creativecommons.org/licenses/by/4.0/" ${ext}>CC BY</a>), read on ${longDay(REVIEWED)}, with the margin of error in parentheses. The score to match was ${BAR.score.toFixed(1)}, from ${esc(BAR.model)}.</p>
<p>The list is reviewed every quarter. A lab joins at the first review it passes and leaves after it misses two in a row. The changelog shows these labs by default.`;

function labRow(lab: Lab, states: Map<string, SourceState>, counts: Map<string, number>, anchor: boolean): string {
  const sources = SOURCES.filter((s) => s.lab === lab.id);
  const n = counts.get(lab.id) ?? 0;
  const best = FRONTIER[lab.id];
  const list = sources
    .map((s) => {
      const st = states.get(s.id);
      const state = !st ? 'Not checked yet' : st.ok ? `Checked ${shortDay(st.lastOk ?? st.checked)}, ${clock(st.lastOk ?? st.checked)}` : `Failing since ${st.lastOk ? longDay(st.lastOk) : 'the first check'}`;
      return `<li><a href="${esc(s.page ?? s.url)}" ${ext}>${esc(s.name)}</a><span${st && !st.ok ? ' class="bad"' : ''}>${state}</span></li>`;
    })
    .join('');
  const marks = lab.openness === 'both' ? mark('open') + mark('closed') : lab.openness === 'none' ? '' : mark(lab.openness);
  const facts = [
    lab.country ? esc(countryName(lab.country)) : '',
    `${marks}${OPENNESS[lab.openness]}`,
    best && !anchor ? `${esc(best.model)}: ${best.score.toFixed(1)} (${best.low.toFixed(1)} to ${best.high.toFixed(1)})` : '',
  ].filter(Boolean);
  const link =
    sources.length > 0
      ? `<a class="tag caption" href="/?${lab.frontier ? '' : 'scope=all&amp;'}lab=${esc(lab.id)}">${fmt(n)} ${n === 1 ? 'announcement' : 'announcements'}</a>`
      : lab.news
        ? `<a class="tag caption" href="${esc(lab.news)}" ${ext}>News page</a>`
        : '';
  return `<li${anchor ? ` id="${esc(lab.id)}"` : ''}>
<h3 class="title"><a href="${sources.length > 0 ? `/labs/${esc(lab.id)}/` : esc(lab.homepage)}"${sources.length > 0 ? '' : ` ${ext}`}>${esc(lab.name)}</a></h3>
<p class="summary">${esc(lab.focus)}</p>
<ul class="tags">${facts.map((x) => `<li><span class="tag caption">${x}</span></li>`).join('')}${link ? `<li>${link}</li>` : ''}</ul>
${sources.length > 0 ? `<ul class="sources caption">${list}</ul>` : ''}</li>`;
}

export function renderLabs(states: Map<string, SourceState>, counts: Map<string, number>): string {
  const byName = (a: Lab, b: Lab): number => a.name.localeCompare(b.name);
  const groups: { id: string; title: string; note: string; labs: Lab[] }[] = [
    { id: 'frontier', title: 'Frontier', note: frontierNote(), labs: LABS.filter((l) => l.frontier).sort(byName) },
    { id: 'all', title: 'All', note: 'Every lab this site knows, the frontier labs included.', labs: [...LABS].sort(byName) },
  ];
  return shell({
    path: '/labs/',
    canonical: '/labs/',
    title: `Labs · ${SITE_NAME}`,
    description: 'The AI labs this site knows, their openness, and the sources it reads.',
    main: `<div class="lead">
<div><h1>Labs</h1></div>
<ul class="jump">${groups.map((g) => `<li><a href="#${g.id}">${g.title}<span class="n">${g.labs.length}</span></a></li>`).join('')}</ul>
</div>
<div class="body">
${groups
  .map(
    (g) => `<section class="group" id="${g.id}">
<h2>${g.title} <span class="n">${g.labs.length}</span></h2>
<p>${g.note}</p>
<ol class="lab-rows">${g.labs.map((l) => labRow(l, states, counts, g.id === 'all')).join('\n')}</ol>
</section>`,
  )
  .join('\n')}
</div>`,
  });
}

/** Announcements a lab or model page lists before it sends the reader to
 *  the changelog. */
const TOPIC_SHOW = 60;

interface TopicPage {
  /** The page one level up: its address and name. */
  up: [string, string];
  name: string;
  lede: string;
  facts: [string, string][];
  links: [string, string, boolean][];
  /** Filters of the changelog view with the same announcements. */
  query: string;
  canonical: string;
  side: string;
  entries: readonly Entry[];
}

function topicPage({ up, name, lede, facts, links, query, canonical, side, entries }: TopicPage): string {
  const more = entries.length - TOPIC_SHOW;
  return shell({
    path: null,
    canonical,
    title: `${name} · ${SITE_NAME}`,
    description: `Every announcement about ${name}, from its own sources.`,
    feedQuery: query,
    main: `<div class="lead">
<div><p class="caption crumb"><a href="${up[0]}">${esc(up[1])}</a></p><h1>${esc(name)}</h1><p class="lede">${lede}</p></div>
<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
<ul class="links">${links.map(([href, label, out]) => `<li><a href="${href}"${out ? ` ${ext}` : ''}>${label}</a></li>`).join('')}</ul>
${side}
</div>
<div class="body">
${entries.length > 0 ? timeline(entries.slice(0, TOPIC_SHOW), 'all') : '<div class="empty"><h2>No announcements yet</h2></div>'}
${more > 0 ? `<p class="more"><a class="button" href="/${esc(query)}">See all ${fmt(entries.length)} in the changelog</a></p>` : ''}
</div>`,
  });
}

const span = (entries: readonly Entry[]): [string, string][] => {
  const first = entries.at(-1);
  const last = entries[0];
  return first && last
    ? [
        ['Announcements', fmt(entries.length)],
        ['Earliest listed', `<time datetime="${isoDay(first.published)}">${longDay(first.published)}</time>`],
        ['Latest', `<time datetime="${isoDay(last.published)}">${longDay(last.published)}</time>`],
      ]
    : [['Announcements', '0']];
};

const feedLinks = (query: string): [string, string, boolean][] => [
  [`/feed.xml${esc(query)}`, 'RSS', false],
  [`/atom.xml${esc(query)}`, 'Atom', false],
];

/** One lab: what it makes, its models, and its announcements. */
export function renderLab(lab: Lab, entries: readonly Entry[]): string {
  const mine = entries.filter((e) => e.lab === lab.id);
  const best = FRONTIER[lab.id];
  const count = new Map<string, number>();
  for (const e of mine) for (const m of e.models) count.set(m, (count.get(m) ?? 0) + 1);
  const models = FAMILIES.filter((f) => f.lab === lab.id && count.has(f.id)).sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0));
  const query = `?scope=all&lab=${lab.id}`;
  return topicPage({
    up: ['/labs/', 'Labs'],
    name: lab.name,
    lede: esc(lab.focus),
    facts: [
      ['Country', esc(countryName(lab.country))],
      ['Weights', OPENNESS[lab.openness]],
      ...(best ? ([['Frontier score', `${best.score.toFixed(1)}, ${esc(best.model)}`]] as [string, string][]) : []),
      ...span(mine),
    ],
    links: [[esc(lab.homepage), 'Website', true], ...(lab.news ? ([[esc(lab.news), 'News page', true]] as [string, string, boolean][]) : []), ...feedLinks(query)],
    query,
    canonical: `/labs/${lab.id}/`,
    side: models.length > 0 ? `<div><h2 class="caption side-head">Models</h2><ul class="jump">${models.map((f) => `<li><a href="/models/${esc(f.id)}/">${esc(f.name)}<span class="n">${fmt(count.get(f.id) ?? 0)}</span></a></li>`).join('')}</ul></div>` : '',
    entries: mine,
  });
}

/** One model family: its lab, its kind, and every announcement about it. */
export function renderModel(family: Family, entries: readonly Entry[]): string {
  const id = family.id;
  const lab = LAB_BY_ID.get(family.lab);
  const mine = entries.filter((e) => e.models.includes(id));
  const weights = mine.find((e) => e.type === 'model' && e.weights)?.weights;
  const siblings = new Map<string, number>();
  for (const e of entries) if (e.lab === family.lab) for (const m of e.models) if (m !== id) siblings.set(m, (siblings.get(m) ?? 0) + 1);
  const others = FAMILIES.filter((f) => siblings.has(f.id)).sort((a, b) => (siblings.get(b.id) ?? 0) - (siblings.get(a.id) ?? 0)).slice(0, 12);
  const query = `?scope=all&model=${id}`;
  return topicPage({
    up: [`/labs/${esc(family.lab)}/`, lab?.name ?? family.lab],
    name: family.name,
    lede: `${labelOf(KINDS, family.kind)} models from ${esc(lab?.name ?? family.lab)}.`,
    facts: [
      ['Lab', `<a href="/labs/${esc(family.lab)}/">${esc(lab?.name ?? family.lab)}</a>`],
      ['Kind', labelOf(KINDS, family.kind)],
      ['Weights', weights ? `${mark(weights)}${labelOf(WEIGHTS, weights)}` : 'Not stated'],
      ...span(mine),
    ],
    links: feedLinks(query),
    query,
    canonical: `/models/${id}/`,
    side: others.length > 0 ? `<div><h2 class="caption side-head">Other ${esc(lab?.name ?? '')} models</h2><ul class="jump">${others.map((f) => `<li><a href="/models/${esc(f.id)}/">${esc(f.name)}<span class="n">${fmt(siblings.get(f.id) ?? 0)}</span></a></li>`).join('')}</ul></div>` : '',
    entries: mine,
  });
}

export function renderFeeds(entries: readonly Entry[]): string {
  const { model: families } = topicOptions(entries, { scope: 'frontier', lab: [] });
  const line = (name: string, query: string): string =>
    `<li><span>${name}</span><a href="/feed.xml${esc(query)}" aria-label="${name}, RSS">RSS</a><a href="/atom.xml${esc(query)}" aria-label="${name}, Atom">Atom</a></li>`;
  const each = labOptions('all').map((o) => LAB_BY_ID.get(o.value)).filter((l) => l !== undefined);
  return shell({
    path: '/feeds/',
    canonical: '/feeds/',
    title: `Feeds · ${SITE_NAME}`,
    description: 'RSS and Atom feeds for every lab, every model family and every filter.',
    main: `<div class="lead"><div><h1>Feeds</h1></div></div>
<div class="body">
<section class="group"><h2>Views</h2>
<ul class="urls">${line('Frontier', '')}${line('All', '?scope=all')}${line('New models, frontier', '?type=model')}${line('New models with open weights, all', '?scope=all&weights=open')}${line('Prices and limits, frontier', '?type=pricing')}${line('Retired models and features, frontier', '?stage=retired')}</ul></section>
<section class="group"><h2>Any other view</h2>
<p>Set the filters on the <a href="/">changelog</a>, then use the RSS or Atom link under them. The feed keeps those filters. To hear only about retirements that concern Claude Opus, for example, use <a href="/feed.xml?model=claude-opus&amp;stage=retired"><code>/feed.xml?model=claude-opus&amp;stage=retired</code></a>.</p></section>
${families.length > 0 ? `<section class="group"><h2>One model family</h2>
<ul class="urls">${families.slice().sort((a, b) => a.label.localeCompare(b.label)).map((m) => line(esc(m.label), `?model=${m.value}`)).join('')}</ul></section>
` : ''}<section class="group"><h2>One lab</h2>
<ul class="urls">${each.map((l) => line(esc(l.name), `?${l.frontier ? '' : 'scope=all&'}lab=${l.id}`)).join('')}</ul></section>
</div>`,
  });
}

export function renderContact(): string {
  const mail = (subject: string, label: string): string =>
    `<a class="button" href="mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`${SITE_NAME}: ${subject}`)}">${label}</a>`;
  return shell({
    path: '/contact/',
    canonical: '/contact/',
    title: `Contact · ${SITE_NAME}`,
    description: 'Report a mistake, suggest a lab or a source, or write about anything else.',
    main: `<div class="lead"><div><h1>Contact</h1></div></div>
<div class="body">
<section class="group"><h2>Report a mistake</h2>
<p>Send the announcement’s link and details about what is wrong.</p>
${mail('correction', 'Email a correction')}</section>
<section class="group"><h2>Suggest a lab or a source</h2>
<p>Send the lab’s name and the address of its news page, changelog or feed. People who work at a lab can use this too. The <a href="/labs/">Labs page</a> lists the sources read now.</p>
${mail('lab or source', 'Email a suggestion')}</section>
<section class="group"><h2>Anything else</h2>
<p>Write to <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>
<ul class="links"><li><a href="https://ritchot.me/" ${ext}>ritchot.me</a></li><li><a href="https://github.com/mritchot" ${ext}>GitHub</a></li><li><a href="https://www.linkedin.com/in/mritchot" ${ext}>LinkedIn</a></li><li><a href="https://x.com/MichaelRitchot" ${ext}>X</a></li></ul></section>
<section class="group"><h2>About this site</h2>
<p>I built this site after Anthropic released its <a href="https://claude.com/changelog" ${ext}>changelog for Claude</a>. If you have tried to keep up with releases, you may have noticed how difficult that can be. I found this format easier to digest so I expanded it to all the AI labs I could collate. One place and easy to read!</p>
<p>The site is independent and I have no connection to any of the AI labs. Titles and summaries come from each lab’s own page. For model weights on a lab’s Hugging Face page, this site writes the title and summary from the model’s listing.</p>
<p>The site reads each lab’s pages as <code>${esc(USER_AGENT)}</code>. A lab that wants its pages read less often, or not at all, can write to <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>
<p>The code is source-available under the <a href="https://fsl.software/" ${ext}>Functional Source License</a>, FSL-1.1-MIT. You may read, run and change it for any purpose except a competing product or service. Two years after each version is published, that version is also available under the MIT license.</p></section>
</div>`,
  });
}

/** Rows a list on the stats page shows before the rest fold. */
const TALLY_ROWS = 6;
/** Rows a list holds at most: visitors choose the names of the sites they
 *  come from, so nothing else bounds it. */
const TALLY_MAX = 100;

/** A ranked list. Each row's rule is drawn over in ink up to its share of
 *  the largest figure. `name` is HTML. */
function tally<T extends { n: number }>(title: string, rows: readonly T[], name: (row: T) => string): string {
  const top = Math.max(1, ...rows.slice(0, 1).map((r) => r.n));
  const list = (part: readonly T[]): string =>
    `<ul class="tally">${part.map((r) => `<li><span>${name(r)}</span><span>${fmt(r.n)}</span><svg viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true"><rect width="${((r.n / top) * 100).toFixed(1)}" height="1"/></svg></li>`).join('')}</ul>`;
  const rest = rows.slice(TALLY_ROWS, TALLY_MAX);
  return `<div><h3>${title}</h3>${rows.length === 0 ? '<p class="none-yet">None yet</p>' : list(rows.slice(0, TALLY_ROWS))}${rest.length > 0 ? `<details class="folded"><summary class="caption">${fmt(rest.length)} more</summary>${list(rest)}</details>` : ''}</div>`;
}

/** The fewest days the chart draws, so a new site's few bars stay narrow. */
const MIN_CHART_DAYS = 14;

/** Visitors per day, from the first day with a visitor. */
function visitorChart(all: Stats['days']): string {
  const first = all.findIndex((d) => d.visitors > 0);
  const shown = all.slice(Math.min(first < 0 ? all.length : first, all.length - MIN_CHART_DAYS));
  const top = Math.max(1, ...shown.map((d) => d.visitors));
  const day = (iso: string): string => shortDay(Date.parse(`${iso}T00:00:00Z`) / 1000);
  const bars = shown
    .map((d, i) => {
      const h = d.visitors === 0 ? 0 : Math.max(1, Math.round((d.visitors / top) * 78));
      return `<rect class="${i === shown.length - 1 ? 'bar now' : 'bar'}" x="${i * 10}" y="${80 - h}" width="8" height="${h}"><title>${day(d.day)}: ${fmt(d.visitors)}</title></rect>`;
    })
    .join('');
  const width = shown.length * 10 - 2;
  return `<figure class="chart"><svg class="days" viewBox="0 0 ${width} 80" preserveAspectRatio="none" role="img" aria-label="Visitors on each of the last ${shown.length} days, at most ${fmt(top)}"><line class="base" x1="0" y1="80" x2="${width}" y2="80"/>${bars}</svg>
<figcaption><span>${day(shown[0]?.day ?? '')}</span><span>Visitors per day, peak ${fmt(top)}</span><span>Today, ${fmt(shown.at(-1)?.visitors ?? 0)}</span></figcaption></figure>`;
}

/** The author's stats page: who reads the site, where they come from, what
 *  they look for and who follows the feeds. Behind Access. */
export function renderStats(s: Stats, t: Traffic, now: number, site: string): string {
  const figure = (label: string, value: string, note: string): string => `<div><dt>${label}</dt><dd>${value} <span class="was">${note}</span></dd></div>`;
  const plain = (r: Tally): string => esc(r.name);
  const sub = s.subscribers;
  const notes = [
    ...(sub.browsers > 0 ? [browserNote(sub.browsers)] : []),
    ...(sub.unchecked.length > 0 ? [uncheckedNote(sub.unchecked)] : []),
    ...(sub.moved.length > 0 ? [movedNote(sub.moved)] : []),
  ];
  return shell({
    path: null,
    title: `Stats · ${SITE_NAME}`,
    description: 'Visitors and feed subscribers.',
    noindex: true,
    site,
    main: `<div class="lead"><div><h1>Stats</h1><p class="lede">${esc(longDay(now))}, ${esc(clock(now))}. Lists cover the last 30 days.</p></div></div>
<div class="body">
<section class="group"><h2>Readers</h2>
<dl class="figures">${figure('Visitors, 7 days', fmt(s.week), `${fmt(s.lastWeek)} the week before`)}${figure('Visitors, 30 days', fmt(s.month), `${fmt(s.allTime)} all time`)}${figure('Opened an announcement', `${s.month > 0 ? Math.round((t.opened / s.month) * 100) : 0}%`, 'of visitors, 30 days')}${figure('Feed subscribers', fmt(sub.total), t.subscribersBefore === null ? 'yesterday' : `${fmt(t.subscribersBefore)} a week before`)}</dl>
${visitorChart(s.days)}</section>
<section class="group"><h2>Where they come from</h2>
<div class="pair">${tally('Sources', t.sources, (r) => (r.name ? esc(r.name) : 'Direct or unknown'))}${tally('Countries', t.countries, (r) => esc(r.name ? countryName(r.name) : 'Unknown'))}</div></section>
<section class="group"><h2>What they look for</h2>
<div class="pair">${tally('Labs', t.labs, plain)}${tally('Models', t.models, plain)}</div>
${tally('Announcements opened', t.announcements, (r) => `<a href="${esc(r.url)}" ${ext}${lang(r.title)}>${esc(r.title)}</a> <span class="by">${esc(r.lab)}</span>`)}</section>
<section class="group"><h2>Feed subscribers</h2>
<div class="pair">${tally('Feeds followed', sub.feeds, plain)}${tally('Reader apps', sub.apps, plain)}</div>
${notes.map((n) => `<p>${esc(n)}</p>`).join('\n')}</section>
</div>`,
  });
}

export function renderNotFound(site = ''): string {
  return shell({
    path: null,
    title: `Not found · ${SITE_NAME}`,
    description: 'Page not found.',
    noindex: true,
    site,
    main: `<div class="lead"><div><h1>Not found</h1><p class="lede">There is no page at this address. <a href="${site}/">Go to the changelog</a>.</p></div></div>`,
  });
}
