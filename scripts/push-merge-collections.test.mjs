import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import { mergePhonetic, mergeAlternative, mergeRelationship } from './push-merge-collections.mjs';
import { buildRefinementMetadata, REFINED_ROOTS } from './push-refinement-metadata.mjs';

test('reviewed collections merge idempotently and preserve existing records', async () => {
    const db = createClient({ url: 'file::memory:' });
    try {
        await db.executeMultiple(`
            CREATE TABLE phonetics (id TEXT PRIMARY KEY, entry_id TEXT, ipa TEXT, dialect TEXT, notes TEXT);
            CREATE TABLE alternative_forms (id TEXT PRIMARY KEY, entry_id TEXT, headword TEXT, type TEXT, notes TEXT, target_entry_id TEXT, sort_order INTEGER);
            CREATE TABLE entry_relationships (id TEXT PRIMARY KEY, entry_id TEXT, target_entry_id TEXT, relationship_type TEXT, sort_order INTEGER, UNIQUE(entry_id, target_entry_id, relationship_type));
            INSERT INTO phonetics VALUES ('old', 'a', '/old/', 'Dialect', 'keep');
            INSERT INTO alternative_forms VALUES ('old', 'a', 'old', 'archaic', 'keep', NULL, 0);
            INSERT INTO entry_relationships VALUES ('old', 'a', 'b', 'related', 0);
        `);
        for (let i = 0; i < 2; i++) {
            await mergePhonetic(db, 'a', { ipa: '/new/' });
            await mergeAlternative(db, 'a', { headword: 'new', type: 'orthographic' });
            await mergeRelationship(db, 'a', 'c', 'verbal_noun', 1);
        }
        for (const table of ['phonetics', 'alternative_forms', 'entry_relationships']) {
            assert.equal((await db.execute(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0].n, 2);
            assert.equal((await db.execute({ sql: `SELECT COUNT(*) AS n FROM ${table} WHERE id = ?`, args: ['old'] })).rows[0].n, 1);
        }
    } finally {
        db.close();
    }
});

test('refinement metadata and distinct root IDs survive import preparation', () => {
    const entry = { rank: 1, source_rank_review: [{ rank: 2 }], audit_status: 'audited', stem: '-x-' };
    assert.deepEqual(buildRefinementMetadata(entry), { rank: 1, source_rank_review: [{ rank: 2 }], audit_status: 'audited' });
    assert.equal(REFINED_ROOTS['s-j-b'].consonants, REFINED_ROOTS['s-j-b-2'].consonants);
    assert.notEqual(REFINED_ROOTS['s-j-b'].notes, REFINED_ROOTS['s-j-b-2'].notes);
});
