import { executeBatch } from './dbBatch.ts';

function uid() {
    return Math.random().toString(36).slice(2, 11) + Math.random().toString(36).slice(2, 6);
}

export async function syncAlternativeForms(client: any, entryId: string, body: any) {
    if (!Array.isArray(body.alternative_forms)) return;

    const forms = body.alternative_forms
        .map((item: any, sortOrder: number) => {
            if (!item) return null;
            const isObject = typeof item === 'object';
            const headword = String(isObject ? (item.headword || '') : item).trim();
            if (!headword) return null;

            let targetEntryId = isObject ? (item.target_entry_id || null) : null;
            if (!targetEntryId && isObject && item.has_lemma_entry && item.id && !String(item.id).startsWith('alt_')) {
                targetEntryId = String(item.id).trim();
            }

            return {
                item,
                isObject,
                headword,
                type: isObject ? (item.type || 'orthographic') : 'orthographic',
                notes: isObject && item.notes ? String(item.notes).trim() : null,
                targetEntryId: targetEntryId ? String(targetEntryId).trim() : null,
                sortOrder,
            };
        })
        .filter(Boolean);

    const targetIds = Array.from(new Set<string>(forms
        .map((form: any) => form.targetEntryId)
        .filter((targetId: unknown): targetId is string => typeof targetId === 'string' && targetId.length > 0)));
    const targetChunks: string[][] = [];
    for (let i = 0; i < targetIds.length; i += 500) {
        targetChunks.push(targetIds.slice(i, i + 500));
    }

    const setupStatements = [
        { sql: 'DELETE FROM alternative_forms WHERE entry_id = ?', args: [entryId] },
        { sql: 'DELETE FROM alternative_forms WHERE target_entry_id = ?', args: [entryId] },
        { sql: 'DELETE FROM alternative_forms WHERE id LIKE ?', args: [`alt_%::${entryId}`] },
        { sql: 'SELECT headword FROM entries WHERE id = ?', args: [entryId] },
        ...targetChunks.map((chunk) => ({
            sql: `SELECT id FROM entries WHERE id IN (${chunk.map(() => '?').join(', ')})`,
            args: chunk,
        })),
    ];
    const setupResults = await executeBatch(client, setupStatements);
    const currentHeadword = setupResults[3]?.rows?.[0]?.headword || '';
    const validTargetIds = new Set<string>();
    setupResults.slice(4).forEach((result: any) => {
        (result.rows || []).forEach((row: any) => {
            const id = row.id ?? row[0];
            if (id) validTargetIds.add(String(id));
        });
    });

    const insertStatements: Array<{ sql: string; args: unknown[] }> = [];
    for (const form of forms) {
        const targetEntryId = form.targetEntryId && validTargetIds.has(form.targetEntryId)
            ? form.targetEntryId
            : null;
        const rowId = form.isObject
            && form.item.id
            && String(form.item.id).startsWith(`alt_${entryId}::`)
            ? String(form.item.id)
            : `alt_${entryId}::${targetEntryId || uid()}`;

        insertStatements.push({
            sql: `INSERT INTO alternative_forms (id, entry_id, headword, type, notes, target_entry_id, sort_order)
                  VALUES (?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT(id) DO UPDATE SET headword = excluded.headword, type = excluded.type, notes = excluded.notes, target_entry_id = excluded.target_entry_id, sort_order = excluded.sort_order`,
            args: [rowId, entryId, form.headword, form.type, form.notes, targetEntryId, form.sortOrder],
        });

        if (targetEntryId && targetEntryId !== entryId && currentHeadword) {
            insertStatements.push({
                sql: `INSERT INTO alternative_forms (id, entry_id, headword, type, notes, target_entry_id, sort_order)
                      VALUES (?, ?, ?, ?, ?, ?, ?)
                      ON CONFLICT(id) DO UPDATE SET headword = excluded.headword, type = excluded.type, notes = excluded.notes, target_entry_id = excluded.target_entry_id`,
                args: [`alt_${targetEntryId}::${entryId}`, targetEntryId, currentHeadword, form.type, form.notes, entryId, 0],
            });
        }
    }

    await executeBatch(client, insertStatements);
}
