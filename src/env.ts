export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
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
  /** "1" in local development: mail is printed, not sent. */
  DEV?: string;
}
