/**
 * src/lib/entryRelationships.ts
 * Logic for managing normalized entry relationships, including verb morphology links.
 */

import { executeBatch, executeSqlScript } from './dbBatch.ts';

export const RELATIONSHIP_TYPES = [
    'synonym',
    'antonym',
    'related',
    'verbal_noun',
    'active_participle',
    'passive_participle',
] as const;
export type RelationshipType = typeof RELATIONSHIP_TYPES[number];

export function normalizeRelationshipType(value: unknown): RelationshipType {
    const candidate = String(value || '').trim().toLowerCase();
    return RELATIONSHIP_TYPES.includes(candidate as RelationshipType)
        ? candidate as RelationshipType
        : 'related';
}

export interface RelationshipInput {
    id?: string; // target entry id or relationship id? Usually target entry id in the UI.
    target_id: string;
    type: RelationshipType;
    sort_order?: number;
}

export async function ensureRelationshipsTable(client: any) {
    await client.execute(`
        CREATE TABLE IF NOT EXISTS entry_relationships (
            id TEXT PRIMARY KEY,
            entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
            target_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
            relationship_type TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
            UNIQUE(entry_id, target_entry_id, relationship_type)
        )
    `);
    const schemaRes = await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'entry_relationships'");
    const existingSql = String(schemaRes.rows?.[0]?.sql || '');
    const hasLegacyTypeCheck = /CHECK\s*\(\s*relationship_type\s+IN\s*\(/i.test(existingSql)
        && !['verbal_noun', 'active_participle', 'passive_participle'].every((type) => existingSql.includes(type));

    const tableInfo = await client.execute("PRAGMA table_info(entry_relationships)");
    let existing = new Set((tableInfo.rows || []).map((r: any) => r.name));
    if (hasLegacyTypeCheck) {
        const idExpr = existing.has('id')
            ? "COALESCE(id, 'rel_' || entry_id || '_' || target_entry_id || '_' || relationship_type)"
            : "('rel_' || entry_id || '_' || target_entry_id || '_' || relationship_type)";
        const orderExpr = existing.has('sort_order') ? 'COALESCE(sort_order, 0)' : '0';
        const createdExpr = existing.has('created_at')
            ? "COALESCE(created_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))"
            : "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')";
        const tx = await client.transaction('write');
        try {
            await executeBatch(tx, [{
                sql: `
                CREATE TABLE entry_relationships_morphology_migration (
                    id TEXT PRIMARY KEY,
                    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
                    target_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
                    relationship_type TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                    UNIQUE(entry_id, target_entry_id, relationship_type)
                )
            `,
            }, {
                sql: `
                INSERT OR IGNORE INTO entry_relationships_morphology_migration
                    (id, entry_id, target_entry_id, relationship_type, sort_order, created_at)
                SELECT ${idExpr}, entry_id, target_entry_id, relationship_type, ${orderExpr}, ${createdExpr}
                FROM entry_relationships
            `,
            },
            { sql: 'DROP TABLE entry_relationships' },
            { sql: 'ALTER TABLE entry_relationships_morphology_migration RENAME TO entry_relationships' }]);
            await tx.commit();
        } catch (error) {
            await tx.rollback();
            throw error;
        }
        const migratedInfo = await client.execute("PRAGMA table_info(entry_relationships)");
        existing = new Set((migratedInfo.rows || []).map((r: any) => r.name));
    }
    const missingColumns: string[] = [];
    if (!existing.has('id')) missingColumns.push('ALTER TABLE entry_relationships ADD COLUMN id TEXT');
    if (!existing.has('sort_order')) missingColumns.push('ALTER TABLE entry_relationships ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
    if (!existing.has('created_at')) missingColumns.push('ALTER TABLE entry_relationships ADD COLUMN created_at TEXT');
    await executeSqlScript(client, missingColumns);
}

/**
 * Syncs relationships for an entry.
 * Deletes old relationships and inserts new ones.
 */
export async function syncEntryRelationships(client: any, entryId: string, payload: any) {
    const relationships: RelationshipInput[] = [];

    // Extract from possible payload structures
    if (Array.isArray(payload.synonyms)) {
        payload.synonyms.forEach((s: any) => {
            const targetId = typeof s === 'string' ? s : (s.target_entry_id || s.id || s.target_id);
            if (targetId) relationships.push({ target_id: targetId, type: 'synonym' });
        });
    }
    if (Array.isArray(payload.antonyms)) {
        payload.antonyms.forEach((a: any) => {
            const targetId = typeof a === 'string' ? a : (a.target_entry_id || a.id || a.target_id);
            if (targetId) relationships.push({ target_id: targetId, type: 'antonym' });
        });
    }
    if (Array.isArray(payload.related_entries)) {
        payload.related_entries.forEach((r: any) => {
            const targetId = typeof r === 'string' ? r : (r.target_entry_id || r.id || r.target_id);
            if (targetId) relationships.push({
                target_id: targetId,
                type: typeof r === 'string' ? 'related' : normalizeRelationshipType(r.relationship_type || r.type),
            });
        });
    }

    if (relationships.length === 0 && !payload.force_sync_relationships) {
        // If we want to allow clearing relationships, we should check if they are explicitly provided as empty arrays
        const hasExplicitKeys = 'synonyms' in payload || 'antonyms' in payload || 'related_entries' in payload;
        if (!hasExplicitKeys) return;
    }

    const targetIds = Array.from(new Set(relationships.map((relationship) => relationship.target_id)));
    const targetChunks: string[][] = [];
    for (let i = 0; i < targetIds.length; i += 500) {
        targetChunks.push(targetIds.slice(i, i + 500));
    }
    const targetLookupStatements = targetChunks.map((chunk) => ({
        sql: `SELECT id FROM entries WHERE id IN (${chunk.map(() => '?').join(', ')})`,
        args: chunk,
    }));
    const lookupResults = await executeBatch(client, [
        {
            sql: 'DELETE FROM entry_relationships WHERE entry_id = ?',
            args: [entryId],
        },
        ...targetLookupStatements,
    ]);

    const existingTargets = new Set<string>();
    lookupResults.slice(1).forEach((result: any) => {
        (result.rows || []).forEach((row: any) => {
            const id = row.id ?? row[0];
            if (id) existingTargets.add(String(id));
        });
    });

    const insertStatements: Array<{ sql: string; args: unknown[] }> = [];
    let insertedCount = 0;
    for (const relationship of relationships) {
        if (!existingTargets.has(relationship.target_id)) {
            // Skip target IDs that do not exist to prevent FOREIGN KEY failures.
            continue;
        }
        insertStatements.push({
            sql: `INSERT OR REPLACE INTO entry_relationships
                  (id, entry_id, target_entry_id, relationship_type, sort_order)
                  VALUES (?, ?, ?, ?, ?)`,
            args: [
                `rel_${entryId}_${relationship.target_id}_${relationship.type}`,
                entryId,
                relationship.target_id,
                relationship.type,
                insertedCount++,
            ],
        });
    }
    await executeBatch(client, insertStatements);
}

function normalizeRelatedTargetIds(payload: any): string[] {
    if (!Array.isArray(payload?.related_entries)) return [];

    const seen = new Set<string>();
    const ids: string[] = [];
    payload.related_entries.forEach((item: any) => {
        const targetId = String(typeof item === 'string' ? item : (item?.id || item?.target_id) || '').trim();
        if (!targetId || seen.has(targetId)) return;
        seen.add(targetId);
        ids.push(targetId);
    });
    return ids;
}

function isNumeralPayload(payload: any): boolean {
    const pos = String(payload?.pos || payload?.numeral_morphology?.pos || '').toLowerCase().trim();
    return pos === 'numeral';
}

/**
 * Mirrors numeral related-entry links so derived numeral pages can navigate
 * back to their base form without requiring a manual reverse edit.
 */
export async function syncReciprocalNumeralRelatedRelationships(client: any, entryId: string, payload: any) {
    if (!isNumeralPayload(payload) || !Array.isArray(payload?.related_entries)) return;

    const requestedTargetIds = normalizeRelatedTargetIds(payload).filter((targetId) => targetId !== entryId);
    const placeholders = requestedTargetIds.map(() => '?').join(', ');
    let validTargetIds = new Set<string>();

    if (requestedTargetIds.length > 0) {
        const res = await client.execute({
            sql: `SELECT id FROM entries WHERE LOWER(TRIM(pos)) = 'numeral' AND id IN (${placeholders})`,
            args: requestedTargetIds,
        });
        validTargetIds = new Set((res.rows || []).map((row: any) => String(row.id)).filter(Boolean));
    }

    const keepIds = [...validTargetIds];
    const reciprocalStatements: Array<{ sql: string; args: unknown[] }> = keepIds.length > 0
        ? [{
            sql: `DELETE FROM entry_relationships
                  WHERE target_entry_id = ?
                    AND relationship_type = 'related'
                    AND entry_id IN (SELECT id FROM entries WHERE LOWER(TRIM(pos)) = 'numeral')
                    AND entry_id NOT IN (${keepIds.map(() => '?').join(', ')})`,
            args: [entryId, ...keepIds],
        }]
        : [{
            sql: `DELETE FROM entry_relationships
                  WHERE target_entry_id = ?
                    AND relationship_type = 'related'
                    AND entry_id IN (SELECT id FROM entries WHERE LOWER(TRIM(pos)) = 'numeral')`,
            args: [entryId],
        }];

    for (let i = 0; i < keepIds.length; i++) {
        const targetId = keepIds[i];
        reciprocalStatements.push({
            sql: `INSERT OR REPLACE INTO entry_relationships
                  (id, entry_id, target_entry_id, relationship_type, sort_order)
                  VALUES (?, ?, ?, 'related', ?)`,
            args: [`rel_${targetId}_${entryId}_related`, targetId, entryId, i],
        });
    }
    await executeBatch(client, reciprocalStatements);
}

/**
 * Backfills relationships from the JSON columns in the entries table.
 */
export async function backfillRelationships(client: any) {
    // Check if legacy columns exist
    const tableInfo = await client.execute("PRAGMA table_info(entries)");
    const hasSyn = tableInfo.rows.some((r: any) => r.name === 'synonyms');
    if (!hasSyn) {
        return;
    }

    const entries = await client.execute("SELECT id, synonyms, antonyms, related_entries FROM entries");

    for (const row of entries.rows) {
        await syncEntryRelationships(client, row.id as string, {
            synonyms: parseJson(row.synonyms),
            antonyms: parseJson(row.antonyms),
            related_entries: parseJson(row.related_entries),
            force_sync_relationships: true
        });
    }
}

function parseJson(val: any) {
    if (!val) return [];
    if (Array.isArray(val)) return val;
    try {
        return JSON.parse(val);
    } catch {
        return [];
    }
}
