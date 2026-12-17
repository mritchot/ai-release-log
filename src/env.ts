export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Origin used for absolute links in the feeds. */
  SITE_URL: string;
}
