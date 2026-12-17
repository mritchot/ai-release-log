import { describe, KINDS, labelOf, STAGES, topicName, toQuery, TYPES, WEIGHTS, type Filters } from './filter.ts';
import { LAB_BY_ID } from './labs.ts';
import { SITE_NAME } from './site.ts';
import type { Entry } from './types.ts';
import { escXml, langOf } from './util.ts';

/** Every feed holds the last 14 days, at least 60 and at most 1,000 items. */
export const FEED_DAYS = 14;
export const FEED_MIN = 60;
export const FEED_MAX = 1000;
/** An older announcement found late still goes out, up to this age. */
const LATE_DAYS = 30;

export function feedItems(entries: readonly Entry[], now: number): Entry[] {
  const from = now - FEED_DAYS * 86400;
  return entries.filter((e, i) => i < FEED_MIN || e.published >= from || (e.seen >= from && e.published >= now - LATE_DAYS * 86400)).slice(0, FEED_MAX);
}

export interface FeedView {
  entries: readonly Entry[];
  filters: Filters;
  origin: string;
  /** Unix seconds of the last collection. */
  checked: number;
}

const idOf = (e: Entry): string => e.feedId ?? e.id;

const labName = (e: Entry): string => LAB_BY_ID.get(e.lab)?.name ?? e.lab;

/** The lab leads the title, because a feed reader shows nothing else. */
export function feedTitle(e: Entry): string {
  const lab = labName(e);
  return e.title.toLowerCase().startsWith(lab.toLowerCase()) ? e.title : `${lab}: ${e.title}`;
}

function categories(e: Entry): string[] {
  return [
    labName(e),
    labelOf(TYPES, e.type),
    ...(e.stage ? [labelOf(STAGES, e.stage)] : []),
    ...(e.type === 'model' && e.weights ? [labelOf(WEIGHTS, e.weights)] : []),
    ...(e.kind ? [labelOf(KINDS, e.kind)] : []),
    ...e.models.map((m) => topicName('model', m)),
    ...e.products.map((p) => topicName('product', p)),
  ];
}

const title = (f: Filters): string => `${SITE_NAME} · ${describe(f)}`;

export function rss({ entries: items, filters: f, origin }: FeedView): string {
  const self = `${origin}/feed.xml${toQuery(f)}`;
  const latest = items[0] ? `\n    <lastBuildDate>${new Date(items[0].published * 1000).toUTCString()}</lastBuildDate>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${escXml(title(f))}</title>
    <link>${escXml(`${origin}/${toQuery(f)}`)}</link>
    <description>Announcements from AI labs, each linked to the lab's own page.</description>
    <language>en</language>${latest}
    <ttl>15</ttl>
    <atom:link href="${escXml(self)}" rel="self" type="application/rss+xml"/>
${items
  .map(
    (e) => `    <item>
      <title>${escXml(feedTitle(e))}</title>
      <link>${escXml(e.url)}</link>
      <guid isPermaLink="false">${escXml(idOf(e))}</guid>
      <pubDate>${new Date(e.published * 1000).toUTCString()}</pubDate>
      <dc:creator>${escXml(labName(e))}</dc:creator>
${categories(e).map((c) => `      <category>${escXml(c)}</category>`).join('\n')}
      <description>${escXml(escXml(e.summary))}</description>
    </item>`,
  )
  .join('\n')}
  </channel>
</rss>
`;
}

const lang = (text: string): string => {
  const l = langOf(text);
  return l ? ` xml:lang="${l}"` : '';
};

export function atom({ entries: items, filters: f, origin, checked }: FeedView): string {
  const self = `${origin}/atom.xml${toQuery(f)}`;
  const iso = (sec: number): string => new Date(sec * 1000).toISOString();
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">
  <title>${escXml(title(f))}</title>
  <subtitle>Announcements from AI labs, each linked to the lab's own page.</subtitle>
  <id>${escXml(self)}</id>
  <link rel="self" type="application/atom+xml" href="${escXml(self)}"/>
  <link rel="alternate" type="text/html" href="${escXml(`${origin}/${toQuery(f)}`)}"/>
  <updated>${iso(items[0]?.published ?? checked)}</updated>
  <author><name>${escXml(SITE_NAME)}</name></author>
${items
  .map(
    (e) => `  <entry>
    <title${lang(e.title)}>${escXml(feedTitle(e))}</title>
    <id>urn:ai-lab-releases:${escXml(idOf(e))}</id>
    <link rel="alternate" type="text/html" href="${escXml(e.url)}"/>
    <published>${iso(e.published)}</published>
    <updated>${iso(e.published)}</updated>
    <author><name>${escXml(labName(e))}</name></author>
${categories(e).map((c) => `    <category term="${escXml(c)}"/>`).join('\n')}
    <summary type="text"${lang(e.summary)}>${escXml(e.summary)}</summary>
  </entry>`,
  )
  .join('\n')}
</feed>
`;
}
