import { classify } from './classify.ts';
import type { Env } from './env.ts';
import { SOURCES } from './labs.ts';
import { parseDescription } from './parse.ts';
import type { Entry, RawItem, Source, SourceState } from './types.ts';
import { hash } from './util.ts';

/** Sent with every request, so a lab can see what reads its site. */
const USER_AGENT = 'ai-labs-changelog/0.1 (feed collector)';
const TIMEOUT_MS = 15_000;
/** Largest response read, in bytes. */
const MAX_BYTES = 6_000_000;
/** Announcements older than this are left out of the first collection. */
export const BACKFILL_DAYS = 180;
/** Pages read for a missing summary, per source and run. */
const DESCRIBE_LIMIT = 12;
/** Sources read at the same time; a Worker allows six open connections. */
const PARALLEL = 5;

/** Identity of an announcement: its address without tracking parameters,
 *  a trailing slash or "www". The fragment stays, because some changelogs
 *  give each entry only an anchor. */
export function canonical(url: string): string {
  const u = new URL(url);
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref$|source$|fbclid|gclid)/i.test(k)) u.searchParams.delete(k);
  u.protocol = 'https:';
  u.hostname = u.hostname.replace(/^www\./, '');
  return u.href.replace(/\/(?=$|[?#])/, '');
}

/** The address, or the source's own key when several items share one. */
export const identity = (item: RawItem, source: Pick<Source, 'id'>): string => (item.key ? `${source.id}|${item.key}` : canonical(item.url));

/** Applies the source's own rules and the checks every source shares. */
export function accept(items: readonly RawItem[], source: Source, now: number): RawItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    let u: URL;
    try {
      u = new URL(item.url);
    } catch {
      return false;
    }
    if (u.protocol !== 'https:') return false;
    if (!source.hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) return false;
    // a future date is a typo or a placeholder; a day of slack covers zones
    if (item.published > now + 86400 || item.published < now - BACKFILL_DAYS * 86400) return false;
    if (source.keep && !source.keep(item)) return false;
    const id = identity(item, source);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** `known` is true when the source has been collected before, so an item that
 *  is new to the database has just appeared. */
export function toEntry(item: RawItem, source: Source, now: number, known = false): Entry {
  const appeared = known && source.dateFirstSeen === true && item.published > now - 60 * 86400;
  return {
    id: `${source.lab}-${hash(identity(item, source))}`,
    lab: source.lab,
    source: source.id,
    url: item.url,
    title: item.title.slice(0, 300),
    summary: item.summary,
    // a day-only date can be ahead of UTC; never show a time to come
    published: appeared ? now : Math.min(item.published, now),
    hasTime: item.hasTime,
    ...classify(item, source),
  };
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

const get = (url: string, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(url, { headers: { 'user-agent': USER_AGENT, accept: '*/*', ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });

async function collectSource(env: Env, source: Source, prev: SourceState | undefined, now: number): Promise<number> {
  const conditional: Record<string, string> = {};
  if (prev?.ok && prev.etag) conditional['if-none-match'] = prev.etag;
  if (prev?.ok && prev.lastModified) conditional['if-modified-since'] = prev.lastModified;
  const res = await get(source.url, conditional);
  if (res.status === 304) {
    await env.DB.prepare('UPDATE source_state SET checked = ?1, ok = 1, last_ok = ?1, error = NULL WHERE source = ?2').bind(now, source.id).run();
    return 0;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let body = await read(res);
  if (source.follow) {
    const next = source.follow(body);
    if (!next || !source.hosts.some((h) => new URL(next).hostname.endsWith(h))) throw new Error('the page no longer points to its list');
    const list = await get(next);
    if (!list.ok) throw new Error(`HTTP ${list.status} for the list`);
    body = await read(list);
  }
  const parsed = source.parse(body, source);
  // a page that parses to nothing has changed its markup: report it
  if (parsed.length === 0) throw new Error('no announcements found in the response');
  const entries = accept(parsed, source, now).map((i) => toEntry(i, source, now, prev?.lastOk != null));

  // a later edit to a title or summary updates the row; the date stays, so an
  // announcement never jumps back to the top
  const insert = env.DB.prepare(
    `INSERT INTO entries (id, lab, source, url, title, summary, published, has_time, type, stage, weights, first_seen, enriched)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
     ON CONFLICT (id) DO UPDATE SET
       title = excluded.title,
       summary = CASE WHEN excluded.summary = '' THEN summary ELSE excluded.summary END,
       type = excluded.type, stage = excluded.stage, weights = excluded.weights
     WHERE source = excluded.source AND (title <> excluded.title OR type <> excluded.type OR stage IS NOT excluded.stage
       OR weights IS NOT excluded.weights OR (excluded.summary <> '' AND summary <> excluded.summary))`,
  );
  const rows = entries.map((e) =>
    insert.bind(e.id, e.lab, e.source, e.url, e.title, e.summary, e.published, e.hasTime ? 1 : 0, e.type, e.stage, e.weights, now, source.describe ? 0 : 1),
  );
  for (let i = 0; i < rows.length; i += 50) await env.DB.batch(rows.slice(i, i + 50));
  await env.DB.prepare(
    `INSERT INTO source_state (source, checked, ok, last_ok, error, items, etag, last_modified) VALUES (?1, ?2, 1, ?2, NULL, ?3, ?4, ?5)
     ON CONFLICT (source) DO UPDATE SET checked = ?2, ok = 1, last_ok = ?2, error = NULL, items = ?3, etag = ?4, last_modified = ?5`,
  )
    .bind(source.id, now, entries.length, res.headers.get('etag'), res.headers.get('last-modified'))
    .run();
  return entries.length;
}

/** Reads the newest pages that still lack a summary, once each. */
async function describeNew(env: Env, source: Source): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT id, url FROM entries WHERE source = ?1 AND enriched = 0 AND summary = '' ORDER BY published DESC LIMIT ?2",
  )
    .bind(source.id, DESCRIBE_LIMIT)
    .all<{ id: string; url: string }>();
  for (const { id, url } of results) {
    let summary = '';
    try {
      const res = await get(url);
      if (res.ok) summary = parseDescription(await read(res));
    } catch {
      // the announcement stands without a summary
    }
    await env.DB.prepare('UPDATE entries SET summary = ?1, enriched = 1 WHERE id = ?2').bind(summary, id).run();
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
      },
    ]),
  );
}

/** One failing source never stops the others. */
export async function collectAll(env: Env, now: number): Promise<void> {
  const states = await loadStates(env.DB);
  const queue = [...SOURCES];
  const worker = async (): Promise<void> => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      try {
        const n = await collectSource(env, s, states.get(s.id), now);
        if (s.describe) await describeNew(env, s);
        console.log(JSON.stringify({ source: s.id, ok: true, items: n }));
      } catch (err) {
        const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        console.warn(JSON.stringify({ source: s.id, ok: false, error: message }));
        await env.DB.prepare(
          `INSERT INTO source_state (source, checked, ok, error) VALUES (?1, ?2, 0, ?3)
           ON CONFLICT (source) DO UPDATE SET checked = ?2, ok = 0, error = ?3`,
        )
          .bind(s.id, now, message)
          .run();
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
}
