import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@libsql/client';
import { ENTRY_ROOT_JOIN } from '../functions/lib/entryRoot.js';

test('resolves explicit and legacy root IDs without referencing outer columns in ORDER BY', async () => {
    const db = createClient({ url: 'file::memory:' });
    try {
        await db.executeMultiple(`
            CREATE TABLE roots (id TEXT PRIMARY KEY, consonants TEXT);
            CREATE TABLE entries (id TEXT PRIMARY KEY, root_id TEXT, root_consonants TEXT);
            INSERT INTO roots VALUES
                ('s-j-b', 's-j-b'),
                ('s-j-b-2', 's-j-b'),
                ('root-s-j-b', 's-j-b'),
                ('a-normalized', 'k t b'),
                ('z-normalized', 'ktb');
            INSERT INTO entries VALUES
                ('explicit', 's-j-b-2', 's-j-b'),
                ('legacy', NULL, 's-j-b'),
                ('prefixed', NULL, 'missing'),
                ('normalized', NULL, 'ktb'),
                ('empty', NULL, NULL);
            INSERT INTO roots VALUES ('root-missing', 'other');
        `);
        const result = await db.execute(`SELECT e.id, r.id AS root_id
            FROM entries e ${ENTRY_ROOT_JOIN} ORDER BY e.id`);
        assert.deepEqual(result.rows.map(row => [row.id, row.root_id]), [
            ['empty', null],
            ['explicit', 's-j-b-2'],
            ['legacy', 's-j-b'],
            ['normalized', 'a-normalized'],
            ['prefixed', 'root-missing'],
        ]);
        await db.execute("INSERT INTO entries VALUES ('normalized-spaces', NULL, 'k t b')");
        const normalized = await db.execute(`SELECT r.id FROM entries e ${ENTRY_ROOT_JOIN}
            WHERE e.id = 'normalized-spaces'`);
        assert.equal(normalized.rows[0].id, 'a-normalized');
    } finally {
        db.close();
    }
});
