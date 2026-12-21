/** The Thursday digest: the stats page as a mail, then every source that is
 *  failing. Two parts, plain text and HTML, with the same figures. */
import { failingSources, statsData, trafficData, type Mail, type Stats } from './stats.ts';
import type { SourceState } from './types.ts';
import { clock, esc, fmt, isoDay, langOf, longDay, shortDay } from './util.ts';
import { LIST_ROWS, statsView, type List, type View } from './view.ts';

const DAY = 86400;

export async function weeklyReport(db: D1Database, states: Map<string, SourceState>, now: number, site: string): Promise<Mail> {
  const [stats, traffic] = await Promise.all([statsData(db, now), trafficData(db, now)]);
  const view = statsView(stats, traffic);
  const failing = failingSources(states, now);
  const subject = `AI Release Log: week to ${isoDay(now - DAY)}`;
  const lede = `${longDay(now)}, ${clock(now)}. Lists cover the last 30 days.`;
  const page = `${site.replace('://', '://stats.')}/`;
  return { subject, text: text(view, stats, failing, lede, page, site), html: html(view, failing, subject, lede, page, site) };
}

const sourcesTitle = (failing: readonly string[]): string => (failing.length === 0 ? 'Every source is working.' : `Failing for more than a day (${failing.length}):`);

function text(v: View, s: Stats, failing: readonly string[], lede: string, page: string, site: string): string {
  const list = (l: List): string[] => [
    '',
    l.title,
    ...l.rows.slice(0, LIST_ROWS).map((r) => `- ${r.name}${r.by ? ` (${r.by})` : ''}: ${fmt(r.n)}${r.url ? `\n  ${r.url}` : ''}`),
    ...(l.rows.length === 0 ? ['None yet'] : []),
    ...(l.rows.length > LIST_ROWS ? [`${fmt(l.rows.length - LIST_ROWS)} more on the stats page`] : []),
  ];
  return [
    lede,
    '',
    'READERS',
    '',
    ...v.figures.map((f) => `${f.label}: ${f.value} (${f.note})`),
    '',
    'Visitors per day',
    // the seven complete days of the week, newest first
    ...s.days.slice(-8, -1).reverse().map((d) => `- ${d.day}: ${fmt(d.visitors)}`),
    ...v.sections.flatMap((x) => ['', x.title.toUpperCase(), ...x.lists.flatMap(list)]),
    ...(v.notes.length > 0 ? ['', ...v.notes] : []),
    '',
    'SOURCES',
    '',
    sourcesTitle(failing),
    ...failing,
    '',
    `Stats: ${page}`,
    `Sources: ${site}/labs/`,
  ].join('\n');
}

// --- HTML ---
//
// Mail clients load no stylesheet and some drop <style>, so the light design
// is inline and stands alone. The <style> block adds the dark palette and,
// from 600px, sets the lists side by side. The colors are tokens.css's.

const LIGHT = { ground: '#f7f4ef', ink: '#1e1c19', soft: '#57534b', faint: '#7d786e', line: '#d9d3c7', ai: '#2f5fb3', now: '#a7b8d7' };
const DARK = { ground: '#101014', ink: '#e6e2d9', soft: '#a49f93', faint: '#767268', line: '#2c2c34', ai: '#78a0f0', now: '#3a4a6c' };
const SANS = "'Hanken Grotesk',system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "Newsreader,Georgia,'Times New Roman',serif";
/** For figures: Georgia's numerals are old-style, so it is left out. */
const FIGURES = "Newsreader,Charter,'Iowan Old Style','Times New Roman',serif";
const TABLE = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
/** The chart's height in px. */
const CHART = 120;

/** Each class with the property it recolors in the dark. */
const DARK_RULES = [
  ['bg', 'background-color', DARK.ground],
  ['ink', 'color', DARK.ink],
  ['soft', 'color', DARK.soft],
  ['faint', 'color', DARK.faint],
  ['rule', 'border-color', DARK.line],
  ['bar', 'background-color', DARK.ink],
  ['now', 'background-color', DARK.now],
  ['link', 'border-color', DARK.ai],
] as const;

const STYLE = [
  '<style>',
  ':root{color-scheme:light dark;supported-color-schemes:light dark}',
  '@media (min-width:600px){.col{display:table-cell!important;width:50%!important}.left{padding-right:20px!important}.right{padding-left:20px!important}}',
  `@media (prefers-color-scheme:dark){${DARK_RULES.map(([c, p, v]) => `.${c}{${p}:${v}!important}`).join('')}}`,
  '</style>',
].join('\n');

const type = (family: string, size: number, color: string, more = ''): string => `font-family:${family};font-size:${size}px;color:${color}${more}`;
const paragraph = (body: string, margin: string): string => `<p class="soft" style="margin:${margin};${type(SANS, 15, LIGHT.soft, ';line-height:1.5')}">${body}</p>`;
const link = (href: string, body: string): string =>
  `<a class="ink link" href="${esc(href)}" style="color:${LIGHT.ink};text-decoration:none;border-bottom:1px solid ${LIGHT.ai}">${body}</a>`;

const section = (title: string, body: string): string =>
  `<h2 class="ink rule" style="margin:36px 0 0;padding:0 0 10px;border-bottom:1px solid ${LIGHT.line};${type(SANS, 18, LIGHT.ink, ';line-height:1.3;font-weight:600')}">${title}</h2>\n${body}`;

/** Four figures in a row, two to a row on a phone. They stand on one line
 *  when a label wraps. */
function figures(v: View): string {
  const cell = (f: View['figures'][number]): string =>
    `<td valign="bottom" width="50%" style="padding:16px 12px 0 0"><div class="soft" style="${type(SANS, 13, LIGHT.soft, ';line-height:1.4')}">${f.label}</div><div class="ink" style="${type(FIGURES, 32, LIGHT.ink, ';line-height:1.2;font-variant-numeric:tabular-nums lining-nums')}">${f.value}</div><div class="faint" style="${type(SANS, 13, LIGHT.faint, ';line-height:1.4')}">${f.note}</div></td>`;
  const half = (from: number): string => `<td class="col" valign="bottom" style="display:block;width:100%"><table ${TABLE}><tr>${v.figures.slice(from, from + 2).map(cell).join('')}</tr></table></td>`;
  return `<table ${TABLE}><tr>${half(0)}${half(2)}</tr></table>`;
}

/** A bar for each day, drawn with table cells: mail shows no SVG. */
function chart(days: View['days']): string {
  const top = Math.max(1, ...days.map((d) => d.visitors));
  const bars = days
    .map((d, i) => {
      const h = d.visitors === 0 ? 0 : Math.max(1, Math.round((d.visitors / top) * CHART));
      const today = i === days.length - 1;
      return `<td valign="bottom" height="${CHART}" style="height:${CHART}px;padding:0 1px;font-size:0;line-height:0">${h === 0 ? '' : `<table ${TABLE}><tr><td class="${today ? 'now' : 'bar'}" height="${h}" bgcolor="${today ? LIGHT.now : LIGHT.ink}" style="height:${h}px;font-size:0;line-height:0"></td></tr></table>`}</td>`;
    })
    .join('');
  const day = days[0] ? shortDay(Date.parse(`${days[0].day}T00:00:00Z`) / 1000) : '';
  const caption = `padding:8px 0 0;${type(SANS, 13, LIGHT.faint, ';line-height:1.4')}`;
  return `<table ${TABLE} class="rule" style="margin:24px 0 0;table-layout:fixed;border-bottom:1px solid ${LIGHT.line}"><tr>${bars}</tr></table>
<table ${TABLE}><tr class="faint"><td class="faint" style="${caption}">${day}</td><td class="faint" align="center" style="${caption}">Visitors per day, peak ${fmt(top)}</td><td class="faint" align="right" style="${caption}">Today, ${fmt(days.at(-1)?.visitors ?? 0)}</td></tr></table>`;
}

/** A ranked list: each row's rule is drawn in ink up to its share of the
 *  largest figure. Rows past LIST_ROWS are on the page, which can fold. */
function list(l: List, page: string): string {
  const top = Math.max(1, ...l.rows.map((r) => r.n));
  const lang = (s: string): string => {
    const code = langOf(s);
    return code ? ` lang="${code}"` : '';
  };
  const rows = l.rows.slice(0, LIST_ROWS).map((r) => {
    const name = r.url ? `<span${lang(r.name)}>${link(r.url, esc(r.name))}</span> <span class="faint" style="color:${LIGHT.faint}">${esc(r.by ?? '')}</span>` : esc(r.name);
    return `<tr><td class="ink" style="padding:8px 12px 7px 0;word-break:break-word;${type(SANS, 15, LIGHT.ink, ';line-height:1.4')}">${name}</td><td class="ink" align="right" valign="top" style="padding:8px 0 7px;white-space:nowrap;${type(SANS, 15, LIGHT.ink, ';line-height:1.4;font-variant-numeric:tabular-nums')}">${fmt(r.n)}</td></tr>
<tr><td class="rule" colspan="2" style="padding:0;border-bottom:1px solid ${LIGHT.line};font-size:0;line-height:0"><div class="bar" style="width:${Math.max(1, Math.round((r.n / top) * 100))}%;height:2px;background-color:${LIGHT.ink};mso-hide:all"></div></td></tr>`;
  });
  const rest = l.rows.length - LIST_ROWS;
  return `<h3 class="soft rule" style="margin:18px 0 0;padding:0 0 8px;border-bottom:1px solid ${LIGHT.line};${type(SANS, 13, LIGHT.soft, ';line-height:1.4;font-weight:400')}">${l.title}</h3>
${rows.length > 0 ? `<table ${TABLE}>${rows.join('\n')}</table>` : paragraph('None yet', '8px 0 0')}${rest > 0 ? paragraph(link(page, `${fmt(rest)} more`), '10px 0 0') : ''}`;
}

function lists(all: readonly List[], page: string): string {
  const [left, right, under] = all;
  const cell = (l: List | undefined, side: string): string => `<td class="col ${side}" valign="top" style="display:block;width:100%;padding:0">${l ? list(l, page) : ''}</td>`;
  return `<table ${TABLE}><tr>${cell(left, 'left')}${cell(right, 'right')}</tr></table>${under ? `\n${list(under, page)}` : ''}`;
}

function html(v: View, failing: readonly string[], subject: string, lede: string, page: string, site: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(subject)}</title>
${STYLE}
</head>
<body class="bg" style="margin:0;padding:0;background-color:${LIGHT.ground}">
<table ${TABLE} class="bg" bgcolor="${LIGHT.ground}" style="background-color:${LIGHT.ground}"><tr><td align="center" style="padding:24px 20px 40px">
<!--[if mso]><table role="presentation" width="640" align="center"><tr><td><![endif]-->
<table ${TABLE} style="max-width:640px"><tr><td align="left">
<p style="margin:0;${type(SERIF, 20, LIGHT.ink)}"><a class="ink" href="${esc(site)}/" style="color:${LIGHT.ink};text-decoration:none">AI Release Log</a></p>
<h1 class="ink" style="margin:28px 0 0;${type(SERIF, 38, LIGHT.ink, ';line-height:1.1;font-weight:500')}">Stats</h1>
${paragraph(lede, '10px 0 0')}
${section('Readers', `${figures(v)}\n${chart(v.days)}`)}
${v.sections.map((s) => section(s.title, lists(s.lists, page))).join('\n')}
${v.notes.map((n, i) => paragraph(esc(n), i === 0 ? '16px 0 0' : '4px 0 0')).join('\n')}
${section('Sources', `${paragraph(sourcesTitle(failing), '14px 0 0')}${failing.map((f) => `\n${paragraph(esc(f.replace(/^- /, '')), '6px 0 0')}`).join('')}`)}
${paragraph(`${link(page, 'Open the stats page')} &nbsp; ${link(`${site}/labs/`, 'Labs and sources')}`, '32px 0 0')}
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}
