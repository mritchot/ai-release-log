-- The subscriber count a feed service such as Feedly or Inoreader reports in
-- its user agent. NULL for a reader that fetches for one person.
ALTER TABLE views ADD COLUMN subscribers INTEGER;
