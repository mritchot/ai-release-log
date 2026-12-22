export interface Env {
  DB: D1Database;
  /** Origin used for absolute links in the feeds. */
  SITE_URL: string;
  /** Sends the alerts and the weekly report. */
  EMAIL?: SendEmail;
  /** Sender on a domain with Email Routing. */
  EMAIL_FROM: string;
  /** Secret: the verified address that gets the alerts. Unset, mail is printed. */
  ALERT_TO?: string;
  /** Secret: salts the daily visitor code. Unset, nothing is counted. */
  VISITOR_SALT?: string;
  /** The Cloudflare Access team domain, such as "name.cloudflareaccess.com". Unset, the stats page answers 404. */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Application Audience tag of the Access application on stats.aireleaselog.com. */
  ACCESS_AUD?: string;
  /** Page views counted per client a minute. Unset, every view is counted. */
  HIT_LIMIT?: RateLimit;
  /** Feed reads counted per client a minute. Unset, every read is counted. */
  FEED_LIMIT?: RateLimit;
  /** Addresses with a query string answered per client a minute. Unset, every one is. */
  RENDER_LIMIT?: RateLimit;
  /** The version of the Worker that runs. Unset, all versions count as one. */
  VERSION?: WorkerVersionMetadata;
  /** "1" in local development: mail is printed, not sent. */
  DEV?: string;
}
