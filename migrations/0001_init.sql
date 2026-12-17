-- One row per announcement.
CREATE TABLE entries (
  id TEXT PRIMARY KEY,              -- lab id and a hash of the announcement's URL
  lab TEXT NOT NULL,
  source TEXT NOT NULL,             -- source id from src/sources.ts
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL,       -- unix seconds
  has_time INTEGER NOT NULL,        -- 0 when the source gives a day only
  type TEXT NOT NULL,
  stage TEXT,
  weights TEXT,                     -- open or closed, model releases only
  tags TEXT NOT NULL DEFAULT '[]',  -- the source's own categories, a JSON list
  first_seen INTEGER NOT NULL,
  enriched INTEGER NOT NULL DEFAULT 0  -- 1 once the page was read for a summary
);
CREATE INDEX entries_published ON entries (published DESC);

-- One row per source: the last check, and the validators for the next one.
CREATE TABLE source_state (
  source TEXT PRIMARY KEY,
  checked INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  last_ok INTEGER,
  error TEXT,
  items INTEGER NOT NULL DEFAULT 0,
  etag TEXT,
  last_modified TEXT
);
