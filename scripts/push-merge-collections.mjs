import { createHash } from 'node:crypto';

function collectionId(kind, parts) {
    return `${kind}_review_${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`;
}

// Merge reviewed forms without deleting other attestations already in the dictionary.
export async function mergePhonetic(tx, entryId, phonetic) {
    if (!phonetic?.ipa) return;
    const dialect = phonetic.dialect || 'Standard';
    const id = collectionId('ph', [entryId, phonetic.ipa, dialect]);
    await tx.execute({
        sql: `INSERT INTO phonetics (id, entry_id, ipa, dialect, notes)
              SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (
                  SELECT 1 FROM phonetics WHERE entry_id = ? AND ipa = ? AND COALESCE(dialect, 'Standard') = ?
              )`,
        args: [id, entryId, phonetic.ipa, dialect, phonetic.notes || null, entryId, phonetic.ipa, dialect],
    });
}

export async function mergeAlternative(tx, entryId, { headword, type, notes, targetEntryId, sortOrder }) {
    if (!headword) return;
    type ||= 'orthographic';
    const id = collectionId('alt', [entryId, headword, type]);
    await tx.execute({
        sql: `INSERT INTO alternative_forms (id, entry_id, headword, type, notes, target_entry_id, sort_order)
              SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
                  SELECT 1 FROM alternative_forms WHERE entry_id = ? AND headword = ? AND COALESCE(type, 'orthographic') = ?
              )`,
        args: [id, entryId, headword, type, notes || null, targetEntryId || null, sortOrder ?? 0, entryId, headword, type],
    });
    await tx.execute({
        sql: `UPDATE alternative_forms SET notes = COALESCE(?, notes), target_entry_id = COALESCE(?, target_entry_id)
              WHERE entry_id = ? AND headword = ? AND COALESCE(type, 'orthographic') = ?`,
        args: [notes || null, targetEntryId || null, entryId, headword, type],
    });
}

export async function mergeRelationship(tx, entryId, targetId, type, sortOrder) {
    const id = collectionId('rel', [entryId, targetId, type]);
    await tx.execute({
        sql: `INSERT INTO entry_relationships (id, entry_id, target_entry_id, relationship_type, sort_order)
              SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (
                  SELECT 1 FROM entry_relationships WHERE entry_id = ? AND target_entry_id = ? AND relationship_type = ?
              )`,
        args: [id, entryId, targetId, type, sortOrder, entryId, targetId, type],
    });
}
