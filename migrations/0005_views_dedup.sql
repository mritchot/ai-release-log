-- The lookup that keeps a visitor to one row per path and day. Without it
-- that lookup reads every row of its kind since midnight.
CREATE INDEX IF NOT EXISTS views_dedup ON views (visitor, kind, path, ts);
