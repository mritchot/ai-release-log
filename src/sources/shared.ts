/** What several source files use. */
import { item, MAX_ITEMS, parseHub, present } from '../parse.ts';
import type { RawItem, Source } from '../types.ts';
import { clip, hash, plainMarkdown } from '../util.ts';

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const rec = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {});
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The first sentence, as a title for entries that have none. */
export function firstSentence(text: string, max = 110): string {
  const m = /^(.+?[a-z0-9)\]”"'])[.:](?=\s|$)/i.exec(text);
  return clip((m?.[1] ?? text).replace(/\.$/, ''), max).replace(/\.$/, '');
}

/** A title from the first sentence, and the rest as the summary. */
export function titled(text: string): { title: string; summary: string } {
  const title = firstSentence(text);
  const rest = text.startsWith(title) ? text.slice(title.length).replace(/^[.:\s]+/, '') : text;
  return { title, summary: rest };
}

/** A link that opens the page at the first words of an entry, for pages whose
 *  entries have no anchor. A browser without text fragments opens the page. */
export const textAt = (page: string, text: string): string => {
  const words = text.replace(/…$/, '').split(' ').slice(0, 8).join(' ');
  return `${page}#:~:text=${encodeURIComponent(words).replace(/-/g, '%2D')}`;
};

const dashed = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
export const slug = (s: string): string => dashed(s).slice(0, 60);

/** The key of an entry that has no address of its own, from its date and
 *  title. A long one is cut, and a hash of the whole tells it from others that
 *  start alike. */
export const keyOf = (s: string): string => {
  const full = dashed(s);
  return full.length > 60 ? `${full.slice(0, 60)}-${hash(full)}` : full;
};

/** Mintlify "<Update label="December 15, 2026">" blocks with headings. */
export function mintlifyUpdates(body: string, source: Pick<Source, 'url'>): RawItem[] {
  const page = source.url.replace(/\.md$/, '');
  const out: (RawItem | null)[] = [];
  // split, not one expression over the page: an unclosed tag would make that slow
  for (const part of body.split('<Update ').slice(1)) {
    const u = /^label="([^"]{1,200})"[^<>]*>/.exec(part);
    const end = part.indexOf('</Update>');
    if (!u || end < 0) continue;
    const inner = part.slice(u[0].length, end).replace(/^[ \t]+/gm, '');
    for (const m of inner.matchAll(/^#{2,3} (.+)\n([\s\S]*?)(?=^#{2,3} |(?![\s\S]))/gm)) {
      if (out.length === MAX_ITEMS) return present(out);
      const title = plainMarkdown(m[1] ?? '');
      out.push(item({ url: `${page}#${slug(u[1] ?? '')}`, key: keyOf(`${u[1]} ${title}`), title, date: u[1] ?? '', summary: plainMarkdown(m[2] ?? '') }, page));
    }
  }
  return present(out);
}

/** The weights an organization uploads to Hugging Face. */
export const hub = (lab: string, org: string, extra: Partial<Source> = {}): Source => ({
  id: `${lab}-hub${org.toLowerCase() === lab ? '' : `-${org.toLowerCase()}`}`,
  lab,
  name: 'Open weights on Hugging Face',
  url: `https://huggingface.co/api/models?author=${org}&sort=createdAt&direction=-1&limit=40`,
  page: `https://huggingface.co/${org}`,
  parse: parseHub,
  type: 'model',
  openWeights: true,
  dateFirstSeen: true,
  hosts: ['huggingface.co'],
  ...extra,
});
