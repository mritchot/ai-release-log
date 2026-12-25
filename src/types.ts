export type Weights = 'open' | 'closed';
export type EntryType = 'model' | 'product' | 'api' | 'pricing' | 'research' | 'safety' | 'company';
/** What a model makes or works on. */
export type Kind = 'text' | 'image' | 'video' | 'audio' | 'other';
export type Stage = 'preview' | 'ga' | 'retired';

/** One announcement as a source gives it, before it is classified. */
export interface RawItem {
  url: string;
  title: string;
  summary: string;
  /** Unix seconds. */
  published: number;
  /** False when the source gives a day and no time. */
  hasTime: boolean;
  /** The source's own categories, lower case. */
  tags: string[];
  /** Identity within the source, when the address is shared by several items. */
  key?: string;
}

/** A stored announcement. */
export interface Entry {
  id: string;
  lab: string;
  source: string;
  url: string;
  title: string;
  summary: string;
  published: number;
  hasTime: boolean;
  type: EntryType;
  stage: Stage | null;
  weights: Weights | null;
  /** The source's own categories, lower case. */
  tags: string[];
  /** Ids from families.ts: what the announcement is about. */
  models: string[];
  products: string[];
  /** Model releases only, null when the source does not say. */
  kind: Kind | null;
  /** Unix seconds when the collector first stored it. */
  seen: number;
  /** Id in the feeds, when a merged entry was first sent under another one. */
  feedId?: string;
}

export interface SourceState {
  source: string;
  checked: number;
  ok: boolean;
  lastOk: number | null;
  error: string | null;
  items: number;
  etag: string | null;
  lastModified: string | null;
  /** The version of the Worker that stored the validators. */
  version: string | null;
  /** Entries first seen after this count toward the daily limit. */
  countFrom: number | null;
}

export interface Source {
  id: string;
  lab: string;
  /** What it covers, shown on the Labs page. */
  name: string;
  /** The address the collector reads. */
  url: string;
  /** JSON to send, for a list that answers only to POST. */
  post?: string;
  /** The page a reader would open, when it differs from `url`. */
  page?: string;
  /** Reads the response body into items. */
  parse: (body: string, source: Source) => RawItem[];
  /** Finds the address that holds the items, when `url` only points to it. */
  follow?: (body: string) => string | null;
  /** Type used when the title and tags do not decide it. */
  type: EntryType;
  /** Every item is a release of downloadable weights. */
  openWeights?: boolean;
  /** The source's dates can run ahead of the public release. An item that
   *  appears after the first collection takes the time it was first seen. */
  dateFirstSeen?: boolean;
  /** Keeps an item when it returns true. */
  keep?: (item: RawItem) => boolean;
  /** Read each new page once for its description; the source gives none. With
   *  'markdown', read the text copy at the same address plus ".md" instead. */
  describe?: boolean | 'markdown';
  /** Take the date from each page, because the list's dates run ahead of it. */
  pageDate?: boolean;
  /** Hosts an item may link to. Anything else is dropped. */
  hosts: string[];
}

export type Openness = 'open' | 'closed' | 'both' | 'none';

export interface Lab {
  id: string;
  name: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  homepage: string;
  news: string;
  openness: Openness;
  /** What it makes, in a few words. */
  focus: string;
  /** In the default view. Set from src/frontier.ts. */
  frontier?: boolean;
}
