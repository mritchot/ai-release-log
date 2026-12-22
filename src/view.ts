/** What the stats page and the Thursday digest show: the same figures,
 *  sections, lists and order, so the two cannot differ. render.ts draws it
 *  as a page and digest.ts as a mail. */
import { movedNote, unnamedNote, type Stats, type Traffic } from './stats.ts';
import { countryName, fmt } from './util.ts';

export interface ListRow {
  name: string;
  n: number;
  /** An announcement's address and lab. */
  url?: string;
  by?: string;
}

export interface List {
  title: string;
  rows: ListRow[];
}

export interface View {
  figures: { label: string; value: string; note: string }[];
  /** The chart's days, oldest first; the last is today so far. */
  days: Stats['days'];
  /** Two lists stand side by side; a third runs under them. */
  sections: { title: string; lists: List[] }[];
  /** What the subscriber figures leave out. */
  notes: string[];
}

/** The days behind the lists: the feed lists come from `Subscribers`, which
 *  counts the last complete day. */
export const LISTS_COVER = 'Lists cover the last 30 days, and feed lists cover yesterday.';
/** Rows a list shows before it folds. */
export const LIST_ROWS = 6;
/** Rows a list holds at most: visitors choose the names of the sites they
 *  come from, so nothing else bounds it. */
const TALLY_MAX = 100;
/** The fewest days the chart draws, so a new site's few bars stay narrow. */
const MIN_CHART_DAYS = 14;

/** Visitors per day, from the first day with a visitor. */
function chartDays(all: Stats['days']): Stats['days'] {
  const first = all.findIndex((d) => d.visitors > 0);
  return all.slice(Math.min(first < 0 ? all.length : first, all.length - MIN_CHART_DAYS));
}

export function statsView(s: Stats, t: Traffic): View {
  const sub = s.subscribers;
  return {
    figures: [
      { label: 'Visitors, 7 days', value: fmt(s.week), note: `${fmt(s.lastWeek)} the week before` },
      { label: 'Visitors, 30 days', value: fmt(s.month), note: `${fmt(s.allTime)} all time` },
      { label: 'Opened an announcement', value: `${s.month > 0 ? Math.round((t.opened / s.month) * 100) : 0}%`, note: 'of visitors, 30 days' },
      { label: 'Feed subscribers', value: fmt(sub.total), note: t.subscribersBefore === null ? 'yesterday' : `${fmt(t.subscribersBefore)} a week before` },
    ],
    days: chartDays(s.days),
    sections: [
      {
        title: 'Where they come from',
        lists: [
          { title: 'Sources', rows: t.sources.map((r) => ({ name: r.name || 'Direct or unknown', n: r.n })) },
          { title: 'Countries', rows: t.countries.map((r) => ({ name: r.name ? countryName(r.name) : 'Unknown', n: r.n })) },
        ],
      },
      {
        title: 'What they look for',
        lists: [
          { title: 'Labs', rows: t.labs },
          { title: 'Models', rows: t.models },
          { title: 'Announcements opened', rows: t.announcements.map((a) => ({ name: a.title, n: a.n, url: a.url, by: a.lab })) },
        ],
      },
      {
        title: 'Feed subscribers',
        lists: [
          { title: 'Feeds followed', rows: sub.feeds },
          { title: 'Reader apps', rows: sub.apps },
        ],
      },
    ].map(({ title, lists }) => ({ title, lists: lists.map((l) => ({ ...l, rows: l.rows.slice(0, TALLY_MAX) })) })),
    notes: [
      ...(sub.unnamed > 0 ? [unnamedNote(sub.unnamed)] : []),
      ...(sub.moved.length > 0 ? [movedNote(sub.moved)] : []),
    ],
  };
}
