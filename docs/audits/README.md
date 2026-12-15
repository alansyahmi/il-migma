# Final Turso review

The import is staged locally. No live Turso writes were performed during this review.

## Audit files

- [Turso import review](turso-import-review.json) compares the read-only live snapshot with each proposed entry. It includes field changes, morphology inputs and existing rows, collection changes, held entries, and reviewed removals.
- [DONE changes](done-push-review.json) lists entries changed against Git HEAD. [Full patch](done-push-review.patch) also shows removed records.
- [Import mapping patch](push-mapping-review.patch) shows the importer and ID migration changes.
- [Unmapped source rows](source-row-gaps.json) lists the source rows without a reviewed lexical mapping. Printed numbers can repeat. The exceptional entries retain their source row number separately.

## Plan

The review contains 1,796 entries across 27 DONE files. The importer queues 1,796, with 1,108 existing updates, 109 legacy ID migrations, and 579 inserts. No entries remain held. The source mapping covers 893 of 1,000 source rows. The remaining 107 rows are listed separately and are not assumed to be valid Maltese lemmas.

The import adds five missing columns and four reviewed root IDs. Legacy IDs remain resolvable through aliases and their former entry and morphology data is saved. Human review reclassified taħtiex as an adverb and accepted the provisional Form III *kieteb addition. The previous pronoun ID will remain resolvable as an alias.

The report flags 132 entries with fields that would become null. Review the before and after values, particularly source details, stems and patterns. The importer retains 715 remote-only collection rows after the explicit removal. These include historical pronunciations, forms, links and tags. They remain available for a later review.

## Verification

The live dry run performs read-only queries. The local rehearsal copies selected dictionary tables to a temporary database, runs the import there, and checks integrity and foreign keys. It does not copy every production table or trigger.

Refresh the snapshot and report with `node scripts/audit-turso-done-snapshot.mjs` followed by `node scripts/build-turso-import-review.mjs`. Run `node scripts/push-done-entries.mjs --dry-run` for the current live plan. The rehearsal is `node scripts/rehearse-turso-import.mjs`. These commands read the live database only.

Production writes require the separate, explicit `--execute` flag. Take a current database backup before executing. The importer commits schema changes, ID migrations, entry batches, and relationships separately.
