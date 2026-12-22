-- Entries first seen after this count toward a source's daily limit. It is the
-- time of the first good read, or of the first one after more than four days
-- without any.
ALTER TABLE source_state ADD COLUMN count_from INTEGER;
-- The version of the Worker that stored the validators, which hold only for it.
ALTER TABLE source_state ADD COLUMN version TEXT;
