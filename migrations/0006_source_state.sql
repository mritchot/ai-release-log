-- Entries first seen after this count toward a source's daily limit. It is the
-- time of the first good read, or of the first one after more than four days
-- without any.
ALTER TABLE source_state ADD COLUMN count_from INTEGER;
