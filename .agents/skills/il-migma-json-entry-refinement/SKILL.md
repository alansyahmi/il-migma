---
name: il-migma-json-entry-refinement
description: Use when refining Maltese category JSON entries into their DONE_ files while preserving raw files and recording attestation, morphology, and audit metadata.
---

# Il-Miġma JSON Entry Refinement

Use this workflow when refining category entries from the 1000 Most Common Maltese Words dataset or expanding the related root and stem families.

## File boundary and pace

- Raw category JSON files are immutable source data. Never edit them, even to record review notes. Make refinements only in the corresponding `DONE_<filename>` file. If a DONE file does not exist, create it from the raw source while leaving the raw file unchanged.
- Work one JSON file at a time. Keep `total_entries` accurate, preserve source ranks and original source forms, and avoid duplicate IDs when several ranked forms map to the same lemma.
- When ranked source forms are inflections of one lemma, create one canonical entry and preserve every original form and rank in explicit mapping metadata such as `source_rank_mappings`; keep the raw rows unchanged.
- For noun morphology, use `plural_forms` as the canonical field. Leave the legacy `plural_form` field null on noun entries so the same plural is not stored twice.
- Track completed roots and stems. Audit a root at most twice, then move on unless new evidence or a user correction requires reopening it. Preserve approved human analysis as `human_review`; do not reopen already passed items without new evidence.

## Attestation and citations

- Check Wiktionary and VerbMT for verb lemmas, paradigms, participles, and verbal nouns. Use Il-Miklem as an additional attestation source, especially for obscure family members.
- Use Il-Ġabra for discovery when its entries are accessible, but cite the original source cited by the relevant Il-Ġabra entry, not Il-Ġabra itself.
- Record direct source titles and URLs in the entry metadata. Do not claim a source attests a form unless its cited page supports that form or sense.
- Do not invent unattested forms. Leave unattested verbal nouns, active participles, passive participles, and derived verbs null or absent as the schema requires. Keep genuine source or morphological conflicts in `needs_review` with a clear note.
- Assign each source rank to the correct lexical entry and part of speech. For example, a source form such as `misjuba` or `mitlufa` may belong to a dedicated passive-participle ID, not its parent verb. Preserve the feminine or inflected source form in `source_form` and explain the mapping.

## Maltese morphology decisions

- In entry patterns, `â` represents lengthened `a` and `ie`; words ending in `-ien` that take `1v23ien` are grouped under `1v23ân` (`C1vC2C3ân`). Use a circumflexed vowel such as `î` when that vowel can be lengthened beyond the `â` class.
- Use distinct, specific IDs for verbs, verbal nouns, active participles, and passive participles. Link each derivative to its parent verb with the correct relationship type.
- Keep `kittieb` as the active participle of `kitteb`, not `kiteb`. Since `ap-kittieb` and `n-kittieb` are the same lexical item, use `ap-kittieb` and record its noun nuance there.
- Treat `bejjiegħ` as the active participle of `bejjegħ`. Do not assign an unattested active participle to `biegħ`.
- Preserve the user's hamzated-root spelling convention for the affected roots: `'-m-n`, `'-r-j`, and `'-k-l`.
- Record searchable stem affixes on stem entries in `stem_affixes`, including `affix`, `position`, `source_form`, and `analysis_status: "human_review"`. Use `stem_affix_review: "human_review"`. Infer a Romance zokk class from an attested verbal-noun suffix when possible, and flag uncertainty rather than guessing.
- Do not reopen approved `waqqafija` analysis; it is already passed and should remain recorded as human review.

## Lexicography and audit handoff

- Follow [il-migma-lexicography](../il-migma-lexicography/SKILL.md) for definitions, bilingual glosses, usage notes, and controlled metadata.
- Follow [il-migma-batch-expansion](../il-migma-batch-expansion/SKILL.md) when expanding an audited DONE batch with root or stem derivatives.
- Before any Turso write, show the user the file diff and detailed entry metadata, including IDs, source forms, ranks, morphology, relationships, affixes, citations, and any `needs_review` decisions. Do not write to Turso before this audit handoff.
- Before handing off a file, confirm it parses as JSON, `total_entries` matches the entry count, IDs are unique within the file, source-form/rank mappings are documented, and related-entry targets exist. Keep unresolved entries flagged; do not mark them verified just to complete a batch.
