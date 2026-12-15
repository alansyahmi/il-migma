-- Apply to existing databases that lack these columns.
ALTER TABLE entries ADD COLUMN stem_affixes TEXT;
ALTER TABLE entries ADD COLUMN stem_affix_review TEXT;
ALTER TABLE entries ADD COLUMN refinement_metadata TEXT;
