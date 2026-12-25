-- Mistral's docs give every page the same description. Entries that have it,
-- and those whose page could not be read, are read again for their own text.
UPDATE entries SET summary = '', enriched = 0
WHERE source = 'mistral-notes' AND (summary = '' OR summary LIKE 'All our documentation in your hands%');

-- Its page is not up, only the text copy. The collector changes the link back
-- when the page answers.
UPDATE entries SET url = url || '.md'
WHERE url = 'https://docs.mistral.ai/resources/release-notes/2026-12-22-deepseek-v4-1-flash-1214-release';
