import {
  countryOptions,
  describe,
  labelOf,
  labOptions,
  PERIODS,
  STAGES,
  toQuery,
  TYPES,
  WEIGHTS,
  without,
  type Counts,
  type Facet,
  type Filters,
  type Option,
} from './filter.ts';
import { FRONTIER_NOTE, INDEX_DATE, LABS, LAB_BY_ID, SOURCES } from './labs.ts';
import { SITE_DESCRIPTION, SITE_NAME } from './site.ts';
import type { Entry, Lab, SourceState } from './types.ts';
import { clock, countryName, esc, fmt, isoDay, langOf, longDay } from './util.ts';

/** Rows shown first, and added by each "Show more". */
export const PAGE = 40;

type Path = '/' | '/labs/' | '/feeds/';

const NAV: readonly { href: Path; label: string }[] = [
  { href: '/', label: 'Changelog' },
  { href: '/labs/', label: 'Labs' },
  { href: '/feeds/', label: 'Feeds' },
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
}

function shell({ path, title, description, feedQuery = '', main, noindex }: Shell): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<script src="/theme.js"></script>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<link rel="alternate" type="application/rss+xml" title="${SITE_NAME} (RSS)" href="/feed.xml${esc(feedQuery)}">
<link rel="alternate" type="application/atom+xml" title="${SITE_NAME} (Atom)" href="/atom.xml${esc(feedQuery)}">
<link rel="preload" href="/fonts/source-serif-4-latin-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/fonts.css">
<link rel="stylesheet" href="/css/layout.css">
<link rel="stylesheet" href="/css/site.css">
<script src="/changelog.js" defer></script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header>
  <nav class="frame" aria-label="Site">
    <a class="home" href="/"><span class="name">${SITE_NAME}</span><span class="role">by Michael Ritchot</span></a>
    <ul class="sections">
${NAV.map((n) => `      <li><a href="${n.href}"${n.href === path ? ' aria-current="page"' : ''}>${n.label}</a></li>`).join('\n')}
    </ul>
    <div class="aside"><a href="https://ritchot.me/" ${ext}>ritchot.me<span class="arrow" aria-hidden="true">↗</span></a></div>
  </nav>
</header>
<main id="main" class="leaf">
${main}
</main>
<footer>
  <div class="inner frame">
    <p class="left"><a href="/feed.xml">RSS</a><a href="/atom.xml">Atom</a></p>
    <div class="end">
      <p class="rights">Independent. Not affiliated with any lab.</p>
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
const mark = (w: 'open' | 'closed'): string => `<span class="mark ${w}" aria-hidden="true"></span>`;

function weightsHtml(e: Entry): string {
  return e.weights ? `<span class="weights">${mark(e.weights)}${labelOf(WEIGHTS, e.weights)}</span>` : '';
}

const lang = (text: string): string => {
  const l = langOf(text);
  return l ? ` lang="${l}"` : '';
};

function row(e: Entry): string {
  const lab = LAB_BY_ID.get(e.lab);
  const meta = [labelOf(TYPES, e.type), ...(e.stage ? [labelOf(STAGES, e.stage)] : [])];
  const weights = weightsHtml(e);
  return `<li class="row" id="e-${esc(e.id)}">
  <article>
    <div>
      <p class="row-lab label">${esc(lab?.name ?? e.lab)}</p>
      <h3><a class="row-title" href="${esc(e.url)}" ${ext}${lang(e.title)}>${esc(e.title)}</a></h3>
      ${e.summary ? `<p class="row-summary"${lang(e.summary)}>${esc(e.summary)}</p>` : ''}
    </div>
    <p class="row-meta label">${meta.map((m) => `<span>${m}</span>`).join('')}${weights}</p>
  </article>
</li>`;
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
  /** Explains a filter whose reach is not plain from its name. */
  hint?: string;
}

function checks(g: Group, f: Filters, counts: Counts): string {
  const chosen = f[g.facet] as string[];
  const rows = g.options
    .map((o) => {
      const n = counts[g.facet].get(o.value) ?? 0;
      const on = chosen.includes(o.value);
      const m = g.facet === 'weights' ? mark(o.value as 'open' | 'closed') : '';
      return `<li><label${n === 0 && !on ? ' class="none"' : ''}><input type="checkbox" name="${g.facet}" value="${esc(o.value)}"${on ? ' checked' : ''}${g.facet === 'lab' && LAB_BY_ID.get(o.value)?.frontier ? ' data-frontier' : ''}><span class="opt">${m}${esc(o.label)}</span><span class="n">${fmt(n)}</span></label></li>`;
    })
    .join('');
  return `<details class="facet" data-facet="${g.facet}"${g.open || chosen.length > 0 ? ' open' : ''}>
<summary>${g.label}${chosen.length > 0 ? `<span class="n">${chosen.length}</span>` : ''}</summary>
${g.hint ? `<p class="hint">${g.hint}</p>` : ''}<ul>${rows}</ul>
</details>`;
}

const radio = (name: string, value: string, label: string, on: boolean): string =>
  `<li><label><input type="radio" name="${name}" value="${value}"${on ? ' checked' : ''}><span class="opt">${label}</span></label></li>`;

function filterForm(f: Filters, counts: Counts): string {
  const frontier = labOptions('frontier').length;
  const all = labOptions('all').length;
  const groups: Group[] = [
    { facet: 'weights', label: 'Model weights', options: WEIGHTS, open: true, hint: 'Announcements that name a model.' },
    { facet: 'lab', label: 'Lab', options: labOptions(f.scope), open: true },
    { facet: 'type', label: 'Type', options: TYPES, open: true },
    { facet: 'stage', label: 'Launch stage', options: STAGES, open: false },
    { facet: 'country', label: 'Country', options: countryOptions(f.scope), open: false },
  ];
  const active = f.lab.length + f.weights.length + f.type.length + f.stage.length + f.country.length + (f.days ? 1 : 0);
  return `<form class="filters" id="filters" method="get" action="/" role="search" aria-label="Filter announcements">
<label class="sr-only" for="q">Search announcements</label>
<input type="search" id="q" name="q" value="${esc(f.q)}" placeholder="Search" maxlength="80" autocomplete="off">
<button class="toggle" type="button" aria-expanded="false" aria-controls="facets">Filters${active > 0 ? `<span class="n">${active}</span>` : ''}</button>
<div id="facets">
<fieldset class="scope"><legend class="sr-only">Labs shown</legend><ul>
${radio('scope', 'frontier', `Frontier labs <span class="n">${frontier}</span>`, f.scope === 'frontier')}
${radio('scope', 'all', `All labs <span class="n">${all}</span>`, f.scope === 'all')}
</ul></fieldset>
${groups.map((g) => checks(g, f, counts)).join('\n')}
<details class="facet" data-facet="days"${f.days ? ' open' : ''}>
<summary>Date</summary>
<ul>
${radio('days', '', 'Any time', f.days === null)}
${PERIODS.map((p) => radio('days', String(p.value), p.label, f.days === p.value)).join('\n')}
</ul>
</details>
<button class="apply" type="submit">Apply filters</button>
</div>
</form>`;
}

function chips(f: Filters): string {
  const out: string[] = [];
  const chip = (label: string, next: Filters): void => {
    out.push(`<li><a class="chip" href="/${esc(toQuery(next))}" aria-label="Remove filter: ${esc(label)}">${esc(label)}<span class="x" aria-hidden="true"></span></a></li>`);
  };
  const names: Record<Facet, (v: string) => string> = {
    lab: (v) => LAB_BY_ID.get(v)?.name ?? v,
    weights: (v) => labelOf(WEIGHTS, v),
    type: (v) => labelOf(TYPES, v),
    stage: (v) => labelOf(STAGES, v),
    country: countryName,
  };
  for (const facet of ['lab', 'weights', 'type', 'stage', 'country'] as const) {
    for (const v of f[facet]) chip(names[facet](v), without(f, facet, v));
  }
  if (f.days) chip(labelOf(PERIODS, f.days), { ...f, days: null });
  if (f.q) chip(`“${f.q}”`, { ...f, q: '' });
  if (out.length === 0) return '';
  const clear = f.scope === 'all' ? '/?scope=all' : '/';
  return `<ul class="chips" aria-label="Active filters">${out.join('')}${out.length > 1 ? `<li><a class="clear" href="${clear}">Clear all</a></li>` : ''}</ul>`;
}

export interface ChangelogView {
  filters: Filters;
  /** Every match, newest first. */
  matches: readonly Entry[];
  counts: Counts;
  show: number;
  /** Unix seconds of the last completed check, or null before the first. */
  checked: number | null;
}

export function renderChangelog({ filters: f, matches, counts, show, checked }: ChangelogView): string {
  const shown = matches.slice(0, show);
  const more = matches.length - shown.length;
  const q = esc(toQuery(f));
  const nextId = matches[show]?.id;
  const groups = days(shown)
    .map(
      (g) => `<section class="day" aria-labelledby="d-${g.day}">
<h2 class="day-label label" id="d-${g.day}"><time datetime="${g.day}">${longDay(g.entries[0]?.published ?? 0)}</time></h2>
<ol class="entries">
${g.entries.map(row).join('\n')}
</ol>
</section>`,
    )
    .join('\n');
  const empty = `<div class="empty"><p>No announcements match these filters.</p><p><a href="${f.scope === 'all' ? '/?scope=all' : '/'}">Clear all filters</a></p></div>`;
  const count = `${fmt(matches.length)} ${matches.length === 1 ? 'announcement' : 'announcements'}`;
  const isDefault = toQuery(f) === '';
  return shell({
    path: '/',
    title: isDefault ? SITE_NAME : `${describe(f)} · ${SITE_NAME}`,
    description: SITE_DESCRIPTION,
    feedQuery: toQuery(f),
    // one indexable page; each filter combination is a view of it
    noindex: !isDefault,
    main: `<div class="changelog span">
<div class="intro">
<h1>Changelog</h1>
<p class="lede">What the AI labs announced, from their own sites.</p>
</div>
<div class="side">
${filterForm(f, counts)}
</div>
<div class="results" id="results">
<div class="bar label">
<p role="status">${count}</p>
<p class="follow">Follow this view: <a href="/feed.xml${q}">RSS</a> <a href="/atom.xml${q}">Atom</a></p>
</div>
${chips(f)}
${matches.length > 0 ? groups : empty}
${more > 0 ? `<p class="more"><a class="button" href="/${esc(toQuery(f, { show: String(show + PAGE) }))}#e-${esc(nextId ?? '')}">Show ${fmt(Math.min(PAGE, more))} more</a></p>` : ''}
<p class="checked label">${checked ? `Sources last checked <time datetime="${new Date(checked * 1000).toISOString()}">${longDay(checked)}, ${clock(checked)}</time>. Dates are in UTC.` : 'Sources not checked yet.'}</p>
</div>
</div>`,
  });
}

const OPENNESS: Record<Lab['openness'], string> = {
  open: 'Open weights',
  closed: 'Closed',
  both: 'Open and closed',
  none: 'No public models yet',
};

function opennessHtml(lab: Lab): string {
  const m = lab.openness === 'both' ? mark('open') + mark('closed') : lab.openness === 'none' ? '' : mark(lab.openness);
  return `<span class="weights">${m}${OPENNESS[lab.openness]}</span>`;
}

function labRow(lab: Lab, states: Map<string, SourceState>, counts: Map<string, number>): string {
  const sources = SOURCES.filter((s) => s.lab === lab.id);
  const n = counts.get(lab.id) ?? 0;
  const list = sources
    .map((s) => {
      const st = states.get(s.id);
      const state = !st ? 'not checked yet' : st.ok ? `checked ${clock(st.checked)}` : `failing since ${st.lastOk ? longDay(st.lastOk) : 'the first check'}`;
      return `<li><a href="${esc(s.page ?? s.url)}" ${ext}>${esc(s.name)}</a> <span class="state${st && !st.ok ? ' bad' : ''}">${state}</span></li>`;
    })
    .join('');
  return `<li class="lab-row" id="${esc(lab.id)}">
<div>
<h3><a class="row-title" href="${esc(lab.homepage)}" ${ext}>${esc(lab.name)}</a></h3>
<p class="row-summary">${esc(lab.focus)}</p>
${sources.length > 0 ? `<ul class="sources label">${list}</ul>` : ''}
</div>
<p class="lab-note label">${lab.country ? `<span>${esc(countryName(lab.country))}</span>` : ''}${opennessHtml(lab)}${lab.score ? `<span>Index ${Math.round(lab.score)}, ${esc(lab.best ?? '')}</span>` : ''}${sources.length > 0 ? `<a href="/?${lab.frontier ? '' : 'scope=all&amp;'}lab=${esc(lab.id)}">${fmt(n)} ${n === 1 ? 'announcement' : 'announcements'}</a>` : lab.news ? `<a href="${esc(lab.news)}" ${ext}>News page</a>` : ''}</p>
</li>`;
}

export function renderLabs(states: Map<string, SourceState>, counts: Map<string, number>): string {
  const byName = (a: Lab, b: Lab): number => a.name.localeCompare(b.name);
  const groups: { id: string; title: string; note: string; labs: Lab[] }[] = [
    { id: 'frontier', title: 'Frontier', note: FRONTIER_NOTE, labs: LABS.filter((l) => l.frontier).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)) },
    {
      id: 'listed',
      title: 'Other listed labs',
      note: `Also on the <a href="https://artificialanalysis.ai/leaderboards/models" ${ext}>Artificial Analysis language model leaderboard</a> on ${longDay(INDEX_DATE)}.`,
      labs: LABS.filter((l) => !l.frontier && l.listed).sort(byName),
    },
    {
      id: 'added',
      title: 'Added labs',
      note: 'Active labs that train their own models and are missing from that leaderboard. Some appear on its image, video or speech leaderboards.',
      labs: LABS.filter((l) => !l.listed).sort(byName),
    },
  ];
  return shell({
    path: '/labs/',
    title: `Labs · ${SITE_NAME}`,
    description: 'The AI labs this site knows, their openness, and the sources it reads.',
    main: `<div class="labs span">
<div class="intro"><h1>Labs</h1><p class="lede">${LABS.length} labs. The changelog follows ${labOptions('all').length} of them.</p></div>
${groups
  .map(
    (g) => `<section class="lab-group span" id="${g.id}">
<h2 class="lab-label label">${g.title} <span class="n">${g.labs.length}</span></h2>
<p class="lab-intro">${g.note}</p>
<ol class="lab-rows span">${g.labs.map((l) => labRow(l, states, counts)).join('\n')}</ol>
</section>`,
  )
  .join('\n')}
</div>`,
  });
}

export function renderFeeds(origin: string): string {
  const host = origin.replace(/^https?:\/\//, '');
  const line = (k: string, path: string): string => `<li><span class="k">${k}</span> <a href="${esc(path)}">${esc(host + path)}</a></li>`;
  const each = LABS.filter((l) => labOptions('all').some((o) => o.value === l.id));
  return shell({
    path: '/feeds/',
    title: `Feeds · ${SITE_NAME}`,
    description: 'RSS and Atom feeds for every lab and every filter.',
    main: `<div class="feeds">
<h1>Feeds</h1>
<p>Add an address to any feed reader. New announcements arrive after the next check, which runs every 15 minutes.</p>
<h2 class="label">Frontier labs</h2>
<ul class="urls">${line('RSS', '/feed.xml')}${line('Atom', '/atom.xml')}</ul>
<h2 class="label">All labs</h2>
<ul class="urls">${line('RSS', '/feed.xml?scope=all')}${line('Atom', '/atom.xml?scope=all')}</ul>
<h2 class="label">Open-weight model releases</h2>
<ul class="urls">${line('RSS', '/feed.xml?scope=all&weights=open')}${line('Atom', '/atom.xml?scope=all&weights=open')}</ul>
<h2 class="label">Any other view</h2>
<p>Set the filters on the <a href="/">changelog</a>, then use the RSS or Atom link above the list. The feed keeps those filters.</p>
<h2 class="label">One lab</h2>
<ul class="per-lab">${each.map((l) => `<li><span>${esc(l.name)}</span><a href="/feed.xml?${l.frontier ? '' : 'scope=all&amp;'}lab=${l.id}" aria-label="${esc(l.name)} RSS">RSS</a><a href="/atom.xml?${l.frontier ? '' : 'scope=all&amp;'}lab=${l.id}" aria-label="${esc(l.name)} Atom">Atom</a></li>`).join('')}</ul>
</div>`,
  });
}

export function renderNotFound(): string {
  return shell({
    path: null,
    title: `Not found · ${SITE_NAME}`,
    description: 'Page not found.',
    noindex: true,
    main: `<div class="feeds"><h1>Not found</h1><p>There is no page at this address. <a href="/">Go to the changelog</a>.</p></div>`,
  });
}
