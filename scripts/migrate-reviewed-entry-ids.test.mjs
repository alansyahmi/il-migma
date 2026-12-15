import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { findEntryReferences, migrateReviewedEntryIds, validateEntryIdMigration } from './migrate-reviewed-entry-ids.mjs';

test('reviewed ID migration preserves references, a legacy snapshot and old ID alias', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ilmigma-id-test-'));
    const db = createClient({ url: `file:${path.join(directory, 'test.db')}` });
    try {
        await db.executeMultiple(`
            PRAGMA foreign_keys = ON;
            CREATE TABLE entries (id TEXT PRIMARY KEY, headword TEXT, pos TEXT, definitions TEXT);
            CREATE TABLE links (id TEXT PRIMARY KEY, entry_id TEXT REFERENCES entries(id), target_id TEXT REFERENCES entries(id));
            CREATE TABLE noun_morphology (entry_id TEXT PRIMARY KEY REFERENCES entries(id));
            CREATE TABLE verb_morphology (entry_id TEXT PRIMARY KEY REFERENCES entries(id));
            CREATE TABLE adj_morphology (entry_id TEXT PRIMARY KEY REFERENCES entries(id));
            CREATE TABLE participle_morphology (entry_id TEXT PRIMARY KEY REFERENCES entries(id));
            CREATE TABLE numeral_morphology (entry_id TEXT PRIMARY KEY REFERENCES entries(id));
            INSERT INTO entries VALUES ('n-old', 'word', 'noun', '[]');
            INSERT INTO links VALUES ('link', 'n-old', 'n-old');
            INSERT INTO noun_morphology VALUES ('n-old');
        `);
        const migration = {
            old_id: 'n-old', new_id: 'vn-new', expected_headword: 'word', expected_pos: 'noun',
            definitions_sha256: createHash('sha256').update('[]').digest('hex'),
        };
        assert.throws(() => validateEntryIdMigration(migration, null, null));
        const refs = await findEntryReferences(db);
        const tx = await db.transaction('write');
        try {
            await migrateReviewedEntryIds(tx, [migration], refs);
            await tx.commit();
        } catch (error) {
            await tx.rollback();
            throw error;
        }
        const link = (await db.execute('SELECT * FROM links')).rows[0];
        assert.equal(link.entry_id, 'vn-new');
        assert.equal(link.target_id, 'vn-new');
        const alias = (await db.execute('SELECT * FROM entry_id_aliases')).rows[0];
        assert.equal(alias.entry_id, 'vn-new');
        assert.equal(JSON.parse(alias.legacy_snapshot).entries.id, 'n-old');
        assert.equal((await db.execute('PRAGMA foreign_key_check')).rows.length, 0);
    } finally {
        db.close();
        fs.rmSync(directory, { recursive: true, force: true });
    }
});
