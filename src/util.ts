export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/** The first `max` code units, without half of a split character at the end. */
export const cut = (s: string, max: number): string => s.slice(0, max).replace(/[\ud800-\udbff]$/, '');

/** Text for XML 1.0: escaped, without the control characters and the unpaired
 *  surrogates XML forbids. */
export function escXml(s: string): string {
  // eslint-disable-next-line no-control-regex
  return esc(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '').replace(/\p{Cs}/gu, ''));
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', reg: '®', trade: '™', middot: '·', bull: '•', times: '×', eacute: 'é',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
    if (name[0] === '#') {
      const n = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return NAMED[name.toLowerCase()] ?? all;
  });
}

/** Typographic hyphens as the plain one, so names compare and can be found. */
export const hyphens = (s: string): string => s.replace(/[\u2010-\u2012]/g, '-');

/** Text read from one field. Every field is clipped far below this, and the
 *  limit keeps a broken page from holding up the collector. */
export const MAX_TEXT = 20_000;

/** The text without each stretch from `open` to `close`. Stops at the first
 *  one that never closes, so a broken page cannot make this slow. */
export function drop(text: string, open: RegExp, close: RegExp, by = ''): string {
  let out = '';
  let at = 0;
  const from = new RegExp(open.source, `${open.flags.replace('g', '')}g`);
  const to = new RegExp(close.source, `${close.flags.replace('g', '')}g`);
  for (let m = from.exec(text); m; m = from.exec(text)) {
    to.lastIndex = from.lastIndex;
    if (!to.exec(text)) break;
    out += text.slice(at, m.index) + by;
    at = from.lastIndex = to.lastIndex;
  }
  return out + text.slice(at);
}

/** Each match of `open` that `close` follows, with the text between, read in
 *  one pass. This is what `/open([\s\S]*?)close/g` finds when `open` can
 *  match only one way at a given place. When it can match more than one way,
 *  the pattern tries the other ways if no close follows the first; this takes
 *  the first match of `open` and moves on. The pattern also rescans the rest
 *  of the page for every opener that never closes; here the search for
 *  `close` is remembered, so the cost of a broken page rests on `open` and
 *  `close` alone. An opener for which `alone` is true needs no close and has
 *  no text. */
export function enclosed(text: string, open: RegExp, close: RegExp, alone: (m: RegExpExecArray) => boolean = () => false): [RegExpExecArray, string | undefined][] {
  const from = new RegExp(open.source, `${open.flags.replace('g', '')}g`);
  const to = new RegExp(close.source, `${close.flags.replace('g', '')}g`);
  const out: [RegExpExecArray, string | undefined][] = [];
  // `next` is the first close at or after `after`, or null when there is none
  let after = Infinity;
  let next: RegExpExecArray | null = null;
  for (let m = from.exec(text); m; m = from.exec(text)) {
    if (alone(m)) {
      out.push([m, undefined]);
      continue;
    }
    const end = from.lastIndex;
    if (end < after || (next !== null && next.index < end)) {
      to.lastIndex = after = end;
      next = to.exec(text);
    }
    if (!next) {
      from.lastIndex = m.index + 1;
      continue;
    }
    out.push([m, text.slice(end, next.index)]);
    from.lastIndex = next.index + next[0].length;
  }
  return out;
}

/** HTML or Markdown source as one line of plain text. */
export function plain(html: string): string {
  return hyphens(decodeEntities(
    drop(drop(drop(html.slice(0, MAX_TEXT), /<script\b/i, /<\/script\s*>/i, ' '), /<style\b/i, /<\/style\s*>/i, ' '), /<!--/, /-->/)
      // marks inside a word leave no space behind
      .replace(/<\/?(?:wbr|b|strong|em|i|u|mark|code|sub|sup)(?:\s[^<>]*)?\/?>/gi, '')
      // nor do links and spans right before a mark
      .replace(/(?<!>)(?:<\/?(?:a|span)(?:\s[^<>]*)?>)+(?=[.,;:!?)])/gi, '')
      .replace(/<\/?[a-z][^<>]*>/gi, ' '),
  ))
    .replace(/[​‌‍⁠﻿­]/g, '')
    .replace(/\s+/g, ' ')
    // .NET, ./src, !ask, and ?model= are words, so they keep the space
    .replace(/ ([,;)]|[.:!?](?![\w/-]))/g, '$1')
    .trim();
}

/** Inline Markdown as plain text. */
export function plainMarkdown(md: string): string {
  return plain(
    md
      .slice(0, MAX_TEXT)
      .replace(/!\[[^[\]]*\]\([^()]*\)/g, '')
      .replace(/\[([^[\]]*)\]\([^()]*\)/g, '$1')
      .replace(/`([^`]*)`/g, (_, code: string) => code.replace(/</g, '&lt;'))
      .replace(/(\*\*|__)(.+?)\1/g, '$2')
      .replace(/^[ \t]*(?:[-*+]|\d+\.|#+|>)\s+/gm, ''),
  );
}

/** At most `max` characters, cut at a sentence end when one falls late
 *  enough, otherwise at a word and with "…" added. */
export function clip(text: string, max = 240): string {
  if (text.length <= max) return text;
  const head = cut(text, max + 1);
  // Chinese and Japanese have no space after a sentence; a quote can end there
  const ends = [...head.matchAll(/[.!?](?=\s)|[。！？](?=[^\p{Pe}\p{Pf}"'])/gu)].map((m) => (m.index ?? 0) + 1);
  const end = ends.at(-1) ?? 0;
  if (end >= max * 0.4) return head.slice(0, end);
  const space = head.lastIndexOf(' ');
  return `${cut(head, space > max * 0.6 ? space : max).replace(/(?<![\s,;:.–—-])[\s,;:.–—-]+$/, '')}…`;
}

/** FNV-1a over UTF-16 code units, twice with different offsets: a short
 *  stable id, not a security measure. */
export function hash(s: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return (a >>> 0).toString(36).padStart(7, '0') + (b >>> 0).toString(36).padStart(7, '0');
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Reads the date forms the sources use. A date with no time gives midnight
 *  UTC and hasTime false. Returns null for anything else, and for text over
 *  100 characters: a page can give one date to thousands of entries. */
export function parseDate(raw: string): { published: number; hasTime: boolean } | null {
  if (raw.length > 100) return null;
  const s = raw.trim().replace(/(\d)(st|nd|rd|th)\b/gi, '$1');
  const day = (y: number, m: number, d: number) => {
    const t = Date.UTC(y, m - 1, d);
    const back = new Date(t);
    return back.getUTCMonth() === m - 1 && back.getUTCDate() === d ? { published: t / 1000, hasTime: false } : null;
  };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s) ?? /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(s);
  if (m) return day(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(?:[a-z]+,\s*)?([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(s);
  if (m) {
    const i = MONTHS.indexOf((m[1] ?? '').slice(0, 3).toLowerCase());
    return i < 0 ? null : day(Number(m[3]), i + 1, Number(m[2]));
  }
  m = /^(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(\d{4})$/i.exec(s);
  if (m) {
    const i = MONTHS.indexOf((m[2] ?? '').slice(0, 3).toLowerCase());
    return i < 0 ? null : day(Number(m[3]), i + 1, Number(m[1]));
  }
  // a full timestamp: ISO 8601 or RFC 822, always with a time
  if (!/\d{1,2}:\d{2}/.test(s)) return null;
  const t = Date.parse(/^\d{4}-\d\d-\d\d[T ][\d:.]+$/.test(s) ? `${s.replace(' ', 'T')}Z` : s);
  if (!Number.isFinite(t)) return null;
  const published = Math.floor(t / 1000);
  // midnight exactly means the source stores days
  return { published, hasTime: published % 86400 !== 0 };
}

const NUMBER = new Intl.NumberFormat('en-US');
export const fmt = (n: number): string => NUMBER.format(n);

const DAY = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const SHORT_DAY = new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

export const isoDay = (sec: number): string => new Date(sec * 1000).toISOString().slice(0, 10);
export const longDay = (sec: number): string => DAY.format(new Date(sec * 1000));
export const shortDay = (sec: number): string => SHORT_DAY.format(new Date(sec * 1000));
export const clock = (sec: number): string => `${CLOCK.format(new Date(sec * 1000))} UTC`;

const REGION = new Intl.DisplayNames(['en'], { type: 'region' });
const SHORT: Record<string, string> = { US: 'United States', HK: 'Hong Kong', AE: 'UAE', KR: 'South Korea' };
/** The name for a two-letter country code. Any other code is its own name,
 *  because `REGION.of` throws on it. */
export function countryName(code: string): string {
  // Cloudflare's code for a visitor on the Tor network
  if (code === 'T1') return 'Tor';
  if (!/^[A-Z]{2}$/.test(code)) return code;
  return SHORT[code] ?? REGION.of(code) ?? code;
}

/** Han, kana or hangul: the text is not in English. */
export const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** BCP 47 tag for text that is not in the page's language, or null. */
export function langOf(text: string): string | null {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  return /\p{Script=Han}/u.test(text) ? 'zh' : null;
}

/** The HTML attribute that gives the text's language, or nothing. */
export const lang = (text: string): string => {
  const l = langOf(text);
  return l ? ` lang="${l}"` : '';
};
