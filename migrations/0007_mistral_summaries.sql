-- Mistral's docs give every page the same description. Entries that have it,
-- and those whose page could not be read, are read again for their own text.
UPDATE entries SET summary = '', enriched = 0
WHERE source = 'mistral-notes' AND (summary = '' OR summary LIKE 'All our documentation in your hands%');
