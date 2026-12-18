-- Visitors on each complete UTC day, kept after the visits themselves are
-- deleted, so the stats page can show an all-time total.
CREATE TABLE visitor_days (
  day TEXT PRIMARY KEY,
  visitors INTEGER NOT NULL
);
