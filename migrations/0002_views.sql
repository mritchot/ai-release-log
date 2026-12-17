-- One row per counted visit. `visitor` is 16 hex characters of a hash salted
-- with a secret and the UTC day, so it identifies a browser within a day and
-- nothing across days. `referrer` is the external referring host, NULL for
-- direct. A page counts once per visitor, path and day; a feed once per
-- reader, address and day.
CREATE TABLE views (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,      -- unix seconds
  day TEXT NOT NULL,        -- YYYY-MM-DD, UTC
  kind TEXT NOT NULL,       -- page | feed
  path TEXT NOT NULL,       -- path and filters, without the search words
  visitor TEXT NOT NULL,
  referrer TEXT,
  browser TEXT NOT NULL,    -- browser family, or the feed reader's name
  country TEXT
);
CREATE INDEX views_kind_ts ON views (kind, ts);
