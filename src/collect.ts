import { classify } from './classify.ts';
import type { Env } from './env.ts';
import { SOURCES } from './labs.ts';
import { USER_AGENT } from './site.ts';
import { familyOf, isFormat, MAX_ITEMS, MAX_URL, parseDescription, parseLead, parsePublished } from './parse.ts';
import type { Entry, RawItem, Source, SourceState } from './types.ts';
import { cut, hash, isoDay } from './util.ts';

/** Longest time for one address, its redirects and body included. */
const TIMEOUT_MS = 25_000;
/** Largest response read, in bytes. */
const MAX_BYTES = 4_000_000;
/** Announcements older than this are left out of the first collection. */
const BACKFILL_DAYS = 180;
/** How old a source's own date can be, in seconds, when the entry is new and
 *  gets the time it was first seen. */
const LATE = 60 * 86400;
/** Pages read for a missing summary, per source and run. */
const DESCRIBE_LIMIT = 12;
/** Wait before a failed connection is tried once more. */
const RETRY_MS = 5000;
/** New announcements accepted from a source at once, plus five for each day
 *  since it was last read. More than that is an archive with new addresses. */
const MAX_NEW = 40;
/** The same for any 24 hours, however many reads they hold. */
const MAX_DAY = 60;
/** Announcements kept from one read, the newest first, so that a source's
 *  first read has a limit too. */
const MAX_KEPT = 500;
/** Sources read at the same time; a Worker allows six open connections. */
const PARALLEL = 5;

/** Identity of an announcement: its address without tracking parameters,
 *  a trailing slash or "www". The fragment stays, because some changelogs
 *  give each entry only an anchor. */
export function canonical(url: string): string {
  const u = new URL(url);
  const query = [...u.searchParams];
  const kept = query.filter(([k]) => !/^(utm_|ref$|source$|fbclid|gclid)/i.test(k));
  // written once: each delete would read and write the whole address again
  if (kept.length < query.length) u.search = new URLSearchParams(kept).toString();
  u.protocol = 'https:';
  u.hostname = u.hostname.replace(/^www\./, '');
  return u.href.replace(/\/(?=$|[?#])/, '');
}

/** The address, or the source's own key when several items share one. */
const identity = (item: RawItem, source: Pick<Source, 'id'>): string => (item.key ? `${source.id}|${item.key}` : canonical(item.url));
const idOf = (item: RawItem, source: Pick<Source, 'id' | 'lab'>): string => `${source.lab}-${hash(identity(item, source))}`;

/** Whether an address is on one of the source's hosts, or below one. */
export function onHost(url: string, source: Pick<Source, 'hosts'>): boolean {
  const { hostname } = new URL(url);
  return source.hosts.some((h) => hostname === h || hostname.endsWith(`.${h}`));
}

/** The newest `max` items. The page's own order stays when all fit. */
const newest = (items: RawItem[], max: number): RawItem[] => (items.length > max ? [...items].sort((a, b) => b.published - a.published).slice(0, max) : items);

/** Applies the source's own rules and the checks every source shares. */
export function accept(items: readonly RawItem[], source: Source, now: number): RawItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (item.url.length > MAX_URL) return false;
    let u: URL;
    try {
      u = new URL(item.url);
    } catch {
      return false;
    }
    if (u.protocol !== 'https:') return false;
    if (!onHost(u.href, source)) return false;
    // a future date is a typo or a placeholder; a day of slack covers zones
    if (item.published > now + 86400 || item.published < now - BACKFILL_DAYS * 86400) return false;
    if (source.keep && !source.keep(item)) return false;
    const id = identity(item, source);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** `lastOk` is the source's last good check. An item that is new to the
 *  database since then has just appeared, whatever date its source gives. */
export function toEntry(raw: RawItem, source: Source, now: number, lastOk: number | null = null): Entry {
  // each page loads every stored row, so no source may store a long one
  const item = { ...raw, title: cut(raw.title, 300), summary: cut(raw.summary, 300), tags: raw.tags.slice(0, 20).map((t) => cut(t, 100)) };
  // a day-only date can be ahead of UTC; never show a time to come
  let published = Math.min(item.published, now);
  if (lastOk !== null && source.dateFirstSeen && item.published > now - LATE) {
    // after an outage the item appeared at some point since the last check
    published = now - lastOk < 2 * 3600 ? now : Math.max(published, lastOk);
  }
  return {
    id: idOf(item, source),
    lab: source.lab,
    source: source.id,
    url: item.url,
    title: item.title,
    summary: item.summary,
    published,
    hasTime: item.hasTime,
    seen: now,
    tags: item.tags,
    ...classify(item, source),
    // worked out from the stored row when it is read, so a new family in
    // families.ts reaches old announcements too
    models: [],
    products: [],
    kind: null,
  };
}

/** A model list shows only the newest uploads. When the first upload of a
 *  release leaves it, or a release gains another format, the rest looks like a
 *  new release. This leaves those out. A repository older than the last read
 *  may have been private until now, so its age alone does not make it one of
 *  the rest. `listed` has the id of every release on the list. */
function newUploads(entries: readonly Entry[], items: readonly RawItem[], stored: readonly { id: string; url: string; title: string }[], lastOk: number, listed: ReadonlySet<string>): Entry[] {
  const known = new Map(stored.map((r) => [r.id, r.url]));
  const label = (title: string): string => title.replace(/ weights on Hugging Face$/, '').toLowerCase().replace(/ /g, '-');
  const gone = new Set(stored.filter((r) => !listed.has(r.id)).map((r) => label(r.title)));
  const kept = entries.filter((e, i) => {
    if (known.has(e.id)) return true;
    // a release that is still on the list already holds its later formats, so
    // the same title there is another release
    if (gone.has(label(e.title))) return false;
    const { published = 0, key = '' } = items[i] ?? {};
    if (published > lastOk) return true;
    // several sizes were stored under the name they share, so a late format of
    // one is known only by that name
    if (isFormat(e.url.slice(e.url.lastIndexOf('/') + 1)) && gone.has(familyOf(label(e.title)))) return false;
    // sizes within a week are one release, stored under the day of the first
    for (let d = -7; d <= 7; d += 1) {
      const id = idOf({ ...e, key: key.slice(0, -10) + isoDay(published + d * 86400) }, { id: e.source, lab: e.lab });
      if (known.has(id) && !listed.has(id)) return false;
    }
    return true;
  });
  // the main repository has the shortest name, and is the first to leave
  return kept.map((e) => {
    const url = known.get(e.id);
    return url !== undefined && url.length <= e.url.length ? { ...e, url } : e;
  });
}

const words = (title: string): Set<string> => new Set(title.toLowerCase().split(/[^\p{L}\p{N}.]+/u).filter(Boolean));

/** Changelogs without an address for each entry are told apart by date and
 *  title. When a lab rewords a title, this finds the stored row: gone from the
 *  same day of the same source, with at least half of its words in common. The
 *  closest pairs go first, so a new line does not take the row of another.
 *  `items` have the dates the source gives. A row dated by when it was first
 *  seen can be up to `late` seconds newer.
 *  The entries come back with the stored ids. */
export function reworded(entries: readonly Entry[], stored: readonly { id: string; title: string; published: number }[], items: readonly Pick<RawItem, 'key' | 'published'>[] = entries, late = 0): Entry[] {
  const current = new Set(entries.map((e) => e.id));
  const known = new Set(stored.map((r) => r.id));
  const gone = stored.filter((r) => !current.has(r.id)).map((r) => ({ ...r, words: words(r.title) }));
  const pairs: { e: Entry; id: string; score: number }[] = [];
  entries.forEach((e, i) => {
    if (known.has(e.id)) return;
    const { key = '', published } = items[i] ?? { published: e.published };
    // an entry under a month has the day of its last edit, so its row can have
    // any day of that month; a row read before its day began has the time of
    // the read
    const from = /^[a-z]+-\d{4}-/.test(key) ? Date.parse(isoDay(published).slice(0, 7)) / 1000 : published - 86399;
    const a = words(e.title);
    for (const r of gone) {
      if (r.published < from || r.published > published + late) continue;
      const shared = [...a].filter((w) => r.words.has(w)).length;
      const score = shared / (a.size + r.words.size - shared);
      if (score >= 0.5) pairs.push({ e, id: r.id, score });
    }
  });
  const ids = new Map<Entry, string>();
  const taken = new Set<string>();
  for (const { e, id } of pairs.sort((a, b) => b.score - a.score)) {
    if (ids.has(e) || taken.has(id)) continue;
    ids.set(e, id);
    taken.add(id);
  }
  return entries.map((e) => ({ ...e, id: ids.get(e) ?? e.id }));
}

async function read(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error(`response over ${MAX_BYTES} bytes`);
    }
    out += decoder.decode(value, { stream: true });
  }
}

/** Redirects followed for one address. */
const MAX_REDIRECTS = 5;
const REDIRECT = new Set([301, 302, 303, 307, 308]);

/** Reads an address of the source. Redirects are followed one at a time, at
 *  most five, and each must stay on https, on the default port, and on the
 *  host first asked or one of the source's hosts. An address that names
 *  another port is refused before it is asked. */
export async function get(url: string, source: Source, headers: Record<string, string> = {}): Promise<Response> {
  const first = new URL(url).hostname;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let at = new URL(url);
  // a parsed https address leaves out ":443", so only another port is named
  if (at.port !== '') throw new Error(`${at.host} is not on the default port`);
  let body = url === source.url ? source.post : undefined;
  for (let hop = 0; ; hop += 1) {
    const post = body === undefined ? {} : { method: 'POST', body };
    const type: Record<string, string> = body === undefined ? {} : { 'content-type': 'application/json' };
    const res = await fetch(at.href, { ...post, headers: { 'user-agent': USER_AGENT, accept: '*/*', ...type, ...headers }, redirect: 'manual', signal });
    const location = res.headers.get('location');
    if (!REDIRECT.has(res.status) || location === null) return res;
    await res.body?.cancel();
    if (hop === MAX_REDIRECTS) throw new Error(`more than ${MAX_REDIRECTS} redirects`);
    let next: URL;
    try {
      next = new URL(location, at);
    } catch {
      throw new Error('redirected to a malformed address');
    }
    if (next.protocol !== 'https:') throw new Error(`redirected to ${next.protocol}//${next.hostname}, not https`);
    if (next.port !== '') throw new Error(`redirected to ${next.host}, not the default port`);
    if (next.hostname !== first && !onHost(next.href, source)) throw new Error(`redirected to ${next.hostname}`);
    if (body !== undefined) {
      // 307 and 308 send the body again, so only to the host that had it
      if (res.status !== 307 && res.status !== 308) body = undefined;
      else if (next.hostname !== at.hostname) throw new Error(`a ${res.status} to ${next.hostname} would send the request body there`);
    }
    at = next;
  }
}

interface Answer {
  res: Response;
  text: () => Promise<string>;
}

/** Several labs post on one Hugging Face feed. Sources that read the same
 *  address with the same validators in one run share the answer. */
function sharing(): (source: Source, headers: Record<string, string>) => Promise<Answer> {
  const uses = new Map<string, number>();
  for (const s of SOURCES) uses.set(s.url, (uses.get(s.url) ?? 0) + 1);
  const held = new Map<string, Promise<Answer>>();
  return (source, headers) => {
    const ask = async (): Promise<Answer> => {
      // some hosts answer from several servers, not all of them set up right
      const res = await get(source.url, source, headers).catch(async (err: unknown) => {
        if (!/TLS|Network connection/i.test(String(err))) throw err;
        await new Promise((done) => setTimeout(done, RETRY_MS));
        return get(source.url, source, headers);
      });
      let body: Promise<string> | undefined;
      return { res, text: () => (body ??= read(res)) };
    };
    if ((uses.get(source.url) ?? 0) < 2) return ask();
    const id = JSON.stringify([source.url, headers]);
    const answer = held.get(id) ?? ask();
    held.set(id, answer);
    return answer;
  };
}

/** The text of a page's copy, or '' when there is none. A copy that is gone can
 *  lead to a web page. */
async function readCopy(url: string, source: Source): Promise<string> {
  const res = await get(url, source);
  const text = res.ok ? await read(res) : '';
  return /^\s*</.test(text) ? '' : text;
}

/** A lab's index can list a page before the page is up, when only its text copy
 *  answers. The entry links to the copy until the page is there. A draft, whose
 *  copy still has "[TBD", is left out until then. Only new entries and those
 *  that link to a copy are checked. `waiting` is true while one of them has no
 *  page, so that the list is read in full again. */
async function linkCopies(env: Env, source: Source, entries: readonly Entry[]): Promise<{ entries: Entry[]; waiting: boolean }> {
  const { results } = await env.DB.prepare('SELECT id, url FROM entries WHERE source = ?1').bind(source.id).all<{ id: string; url: string }>();
  const stored = new Map(results.map((r) => [r.id, r.url]));
  const out: Entry[] = [];
  let waiting = false;
  let left = DESCRIBE_LIMIT;
  for (const e of entries) {
    const old = stored.get(e.id);
    const copy = `${e.url}.md`;
    if (left === 0 || (old !== undefined && old !== copy)) {
      out.push(old === copy ? { ...e, url: copy } : e);
      continue;
    }
    left -= 1;
    let up = false;
    let ready = old === copy;
    try {
      const page = await get(e.url, source);
      await page.body?.cancel();
      up = page.ok;
      if (!up && !ready) {
        const text = await readCopy(copy, source);
        ready = text !== '' && !/\[TBD\b/i.test(text);
      }
    } catch {
      // checked again on the next run
    }
    if (!up) waiting = true;
    if (up || ready) out.push(up ? e : { ...e, url: copy });
  }
  return { entries: out, waiting };
}

async function collectSource(env: Env, source: Source, prev: SourceState | undefined, now: number, shared: ReturnType<typeof sharing>): Promise<number> {
  const version = env.VERSION?.id ?? null;
  const conditional: Record<string, string> = {};
  // another version of the Worker can read more from the same page
  if (prev?.ok && prev.version === version) {
    if (prev.etag) conditional['if-none-match'] = prev.etag;
    if (prev.lastModified) conditional['if-modified-since'] = prev.lastModified;
  }
  const { res, text } = await shared(source, conditional);
  if (res.status === 304) {
    await env.DB.prepare('UPDATE source_state SET checked = ?1, ok = 1, last_ok = ?1, error = NULL WHERE source = ?2').bind(now, source.id).run();
    return 0;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let body = await text();
  if (source.follow) {
    const next = source.follow(body);
    if (!next || !onHost(next, source)) throw new Error('the page no longer points to its list');
    const list = await get(next, source);
    if (!list.ok) throw new Error(`HTTP ${list.status} for the list`);
    body = await read(list);
  }
  const parsed = newest(source.parse(body, source), MAX_ITEMS);
  // a page that parses to nothing has changed its markup: report it
  if (parsed.length === 0) throw new Error('no announcements found in the response');
  const items = newest(accept(parsed, source, now), MAX_KEPT);
  const lastOk = prev?.lastOk ?? null;
  const inTime = (i: RawItem): boolean => i.published <= now + 86400 && i.published >= now - BACKFILL_DAYS * 86400;
  // a list whose recent announcements all fail the shared checks has changed;
  // one whose recent announcements are only filtered out is quiet
  if (items.length === 0 && !source.dateFirstSeen && parsed.some(inTime) && accept(parsed, { ...source, keep: undefined }, now).length === 0) throw new Error('no announcement passed the checks');
  let entries = items.map((i) => toEntry(i, source, now, lastOk));
  if (lastOk !== null && items.some((i) => i.key)) {
    // only the Hugging Face lists have both
    const uploads = source.openWeights && source.dateFirstSeen;
    // a lab with two accounts can put a model on the second one later
    const { results } = await env.DB.prepare("SELECT id, url, title, published FROM entries WHERE source = ?1 OR (?2 AND lab = ?3 AND title LIKE '% weights on Hugging Face')")
      .bind(source.id, uploads ? 1 : 0, source.lab)
      .all<{ id: string; url: string; title: string; published: number }>();
    entries = uploads ? newUploads(entries, items, results, lastOk, new Set(parsed.map((i) => idOf(i, source)))) : reworded(entries, results, items, source.dateFirstSeen ? LATE : 0);
  }

  let waiting = false;
  if (source.describe === 'markdown') ({ entries, waiting } = await linkCopies(env, source, entries));

  // an address that two sources share belongs to the one listed first
  const order = SOURCES.filter((s) => s.lab === source.lab).map((s) => s.id);
  const below = JSON.stringify(order.slice(order.indexOf(source.id)));

  // a first read takes the whole list
  const more = lastOk === null ? MAX_KEPT : (5 * (now - lastOk)) / 86400;
  // a read that may pass the daily limit by itself starts the count again, or
  // the next new entries would wait a day
  const countFrom = MAX_NEW + more > MAX_DAY ? now : (prev?.countFrom ?? null);
  const from = Math.max(now - 86400, prev?.countFrom ?? 0);
  // an entry taken from a source below counts here, or two sources of one lab
  // could pass their entries on and never reach the limit
  const row = await env.DB.prepare(
    `SELECT (SELECT count(*) FROM json_each(?1) WHERE value NOT IN (SELECT id FROM entries)) AS fresh,
       (SELECT count(*) FROM entries WHERE id IN (SELECT value FROM json_each(?1)) AND first_seen > ?2 AND source <> ?3 AND source IN (SELECT value FROM json_each(?4))) AS taken`,
  )
    .bind(JSON.stringify(entries.map((e) => e.id)), from, source.id, below)
    .first<{ fresh: number; taken: number }>();
  const { fresh, taken } = row ?? { fresh: 0, taken: 0 };
  if (lastOk !== null && fresh > MAX_NEW + more) throw new Error(`${fresh} new entries at once`);
  if (fresh + taken > 0) {
    const had = await env.DB.prepare('SELECT count(*) AS n FROM entries WHERE source = ?1 AND first_seen > ?2').bind(source.id, from).first<{ n: number }>();
    const day = fresh + taken + (had?.n ?? 0);
    if (day > MAX_DAY + more) throw new Error(`${day} new entries in 24 hours`);
  }

  // a later edit to a title, summary, or address updates the row; the date
  // stays, so an announcement never jumps back to the top, and so do tags that
  // the source no longer gives
  const insert = env.DB.prepare(
    `INSERT INTO entries (id, lab, source, url, title, summary, published, has_time, type, stage, weights, first_seen, enriched, tags)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?15)
     ON CONFLICT (id) DO UPDATE SET
       source = excluded.source, url = excluded.url, title = excluded.title,
       summary = CASE WHEN excluded.summary = '' THEN summary ELSE excluded.summary END,
       type = excluded.type, stage = excluded.stage, weights = excluded.weights,
       tags = CASE WHEN excluded.tags = '[]' AND source = excluded.source THEN tags ELSE excluded.tags END
     WHERE source IN (SELECT value FROM json_each(?14)) AND (source <> excluded.source OR url <> excluded.url OR title <> excluded.title OR type <> excluded.type OR stage IS NOT excluded.stage
       OR weights IS NOT excluded.weights OR (excluded.tags <> '[]' AND tags <> excluded.tags) OR (excluded.summary <> '' AND summary <> excluded.summary))`,
  );
  const rows = entries.map((e) =>
    insert.bind(e.id, e.lab, e.source, e.url, e.title, e.summary, e.published, e.hasTime ? 1 : 0, e.type, e.stage, e.weights, now, source.describe ? 0 : 1, below, JSON.stringify(e.tags)),
  );
  for (let i = 0; i < rows.length; i += 50) await env.DB.batch(rows.slice(i, i + 50));
  // no 304 for an index, which says nothing of the list it points to, and none
  // while an item is dated ahead, which is read again tomorrow, or has no page
  const whole = waiting || source.follow !== undefined || parsed.some((i) => i.published > now + 86400);
  await env.DB.prepare(
    `INSERT INTO source_state (source, checked, ok, last_ok, error, items, count_from, etag, last_modified, version) VALUES (?1, ?2, 1, ?2, NULL, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT (source) DO UPDATE SET checked = ?2, ok = 1, last_ok = ?2, error = NULL, items = ?3, count_from = ?4, etag = ?5, last_modified = ?6, version = ?7`,
  )
    .bind(source.id, now, items.length, countFrom, whole ? null : res.headers.get('etag'), whole ? null : res.headers.get('last-modified'), version)
    .run();
  return entries.length;
}

/** Tries at one page before it is left as it is. */
const DESCRIBE_TRIES = 3;

/** Reads the newest pages that still lack a summary, or a date of their own.
 *  `enriched` is 1 when done, and counts down from 0 while tries fail. */
async function describeNew(env: Env, source: Source, now: number): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT id, url FROM entries WHERE source = ?1 AND enriched BETWEEN ?3 AND 0 ${source.pageDate ? '' : "AND summary = '' "}ORDER BY published DESC LIMIT ?2`,
  )
    .bind(source.id, DESCRIBE_LIMIT, 1 - DESCRIBE_TRIES)
    .all<{ id: string; url: string }>();
  const markdown = source.describe === 'markdown';
  for (const { id, url } of results) {
    let html: string | null = null;
    try {
      if (markdown) html = (await readCopy(url.replace(/(?:\.md)?$/, '.md'), source)) || null;
      else {
        const res = await get(url, source);
        if (res.ok) html = await read(res);
      }
    } catch {
      // tried again on the next run
    }
    if (html === null) {
      await env.DB.prepare('UPDATE entries SET enriched = enriched - 1 WHERE id = ?1').bind(id).run();
      continue;
    }
    const date = source.pageDate ? parsePublished(html) : null;
    const good = date && date.published <= now && date.published > now - BACKFILL_DAYS * 86400 ? date : null;
    await env.DB.prepare(
      "UPDATE entries SET summary = CASE WHEN summary = '' THEN ?1 ELSE summary END, published = ifnull(?3, published), has_time = ifnull(?4, has_time), enriched = 1 WHERE id = ?2",
    )
      .bind(markdown ? parseLead(html) : parseDescription(html), id, good?.published ?? null, good ? Number(good.hasTime) : null)
      .run();
  }
}

export async function loadStates(db: D1Database): Promise<Map<string, SourceState>> {
  const { results } = await db.prepare('SELECT * FROM source_state').all<Record<string, string | number | null>>();
  return new Map(
    results.map((r) => [
      String(r.source),
      {
        source: String(r.source),
        checked: Number(r.checked),
        ok: r.ok === 1,
        lastOk: r.last_ok === null ? null : Number(r.last_ok),
        error: r.error === null ? null : String(r.error),
        items: Number(r.items),
        etag: r.etag === null ? null : String(r.etag),
        lastModified: r.last_modified === null ? null : String(r.last_modified),
        version: r.version === null ? null : String(r.version),
        countFrom: r.count_from === null ? null : Number(r.count_from),
      },
    ]),
  );
}

/** The sources one run reads: a third of them. */
export const RUN_SIZE = Math.ceil(SOURCES.length / 3);

/** One failing source never stops the others. The sources that have waited
 *  longest go first and are marked before they are read, so if a run is cut
 *  short, the next one begins with the sources it did not reach. */
export async function collectAll(env: Env, now: number, size = RUN_SIZE): Promise<void> {
  const states = await loadStates(env.DB);
  const waited = (s: Source): number => states.get(s.id)?.checked ?? 0;
  const queue = [...SOURCES].sort((a, b) => waited(a) - waited(b) || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0)).slice(0, size);
  const shared = sharing();
  const note = async (source: string, error: string | null): Promise<void> => {
    try {
      await env.DB.prepare(
        `INSERT INTO source_state (source, checked, ok, error) VALUES (?1, ?2, 0, ?3)
         ON CONFLICT (source) DO UPDATE SET checked = ?2, ok = CASE WHEN ?3 IS NULL THEN ok ELSE 0 END, error = ifnull(?3, error)`,
      )
        .bind(source, now, error)
        .run();
    } catch (err) {
      console.warn(JSON.stringify({ source, note: err instanceof Error ? err.message : String(err) }));
    }
  };
  const worker = async (): Promise<void> => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      await note(s.id, null);
      try {
        const n = await collectSource(env, s, states.get(s.id), now, shared);
        if (s.describe) await describeNew(env, s, now);
        console.log(JSON.stringify({ source: s.id, ok: true, items: n }));
      } catch (err) {
        const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        console.warn(JSON.stringify({ source: s.id, ok: false, error: message }));
        await note(s.id, message);
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
}
