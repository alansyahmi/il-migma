-- Migration: add per-derived-form tags and nuance to entries
-- Date: 2026-12-07
-- Stores metadata keyed by morphology field and surface form.

ALTER TABLE entries ADD COLUMN morphological_form_metadata TEXT;
