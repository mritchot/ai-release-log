import { FAMILY_BY_ID } from './families.ts';
import { SOURCES } from './labs.ts';
import { SITE_ORIGIN } from './site.ts';
import type { Entry } from './types.ts';
import { escXml } from './util.ts';

/** The indexable pages: the four site pages, every followed lab, and every
 *  model with at least one announcement. A page's date is its newest
 *  announcement. */
export function sitemap(entries: readonly Entry[]): string {
  const newest = new Map<string, number>();
  const seen = (path: string, at: number): void => {
    if (at > (newest.get(path) ?? 0)) newest.set(path, at);
  };
  for (const e of entries) {
    seen('/', e.published);
    seen(`/labs/${e.lab}/`, e.published);
    for (const m of e.models) if (FAMILY_BY_ID.has(m)) seen(`/models/${m}/`, e.published);
  }
  const top = newest.get('/');
  const paths: [string, number | undefined][] = [['/', top], ['/labs/', top], ['/feeds/', top], ['/contact/', undefined]];
  for (const lab of [...new Set(SOURCES.map((s) => s.lab))].sort()) paths.push([`/labs/${lab}/`, newest.get(`/labs/${lab}/`)]);
  for (const [path, at] of [...newest].filter(([p]) => p.startsWith('/models/')).sort(([a], [b]) => a.localeCompare(b))) paths.push([path, at]);
  const day = (at: number): string => new Date(at * 1000).toISOString().slice(0, 10);
  const urls = paths.map(([path, at]) => `<url><loc>${escXml(`${SITE_ORIGIN}${path}`)}</loc>${at ? `<lastmod>${day(at)}</lastmod>` : ''}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
