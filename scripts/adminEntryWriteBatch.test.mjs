import test from 'node:test';
import assert from 'node:assert/strict';
import { executeBatch, executeSqlScript, executeSqlStatementsBestEffort } from '../src/lib/dbBatch.ts';
import { syncEntryTags } from '../src/lib/entryTags.ts';
import { syncEntryRelationships } from '../src/lib/entryRelationships.ts';
import { syncAlternativeForms } from '../src/lib/entryAlternativeForms.ts';

test('executeBatch uses one batch call and preserves statement order', async () => {
    const statements = [
        { sql: 'DELETE FROM entry_tags WHERE entry_id = ?', args: ['n-test'] },
        { sql: 'INSERT INTO tags (id, name) VALUES (?, ?)', args: ['tag', 'tag'] },
    ];
    const calls = [];
    const client = {
        batch: async (batchStatements) => {
            calls.push(batchStatements);
            return [{ rows: [] }, { rows: [] }];
        },
    };

    const results = await executeBatch(client, statements);

    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], statements);
    assert.equal(results.length, 2);
});

test('executeBatch falls back to ordered executes for simple test doubles', async () => {
    const calls = [];
    const client = { execute: async (statement) => { calls.push(statement); return { rows: [] }; } };
    await executeBatch(client, [{ sql: 'one' }, { sql: 'two' }]);
    assert.deepEqual(calls.map((statement) => statement.sql), ['one', 'two']);
});

test('schema scripts use one executeMultiple call and best-effort fallback remains per statement', async () => {
    const scripts = [];
    await executeSqlScript({ executeMultiple: async (sql) => scripts.push(sql) }, ['CREATE TABLE a (id)', 'CREATE TABLE b (id)']);
    assert.equal(scripts.length, 1);
    assert.match(scripts[0], /CREATE TABLE a[\s\S]*;[\s\S]*CREATE TABLE b/);

    const individual = [];
    const errors = [];
    await executeSqlStatementsBestEffort(
        { execute: async (sql) => { individual.push(sql); } },
        ['ALTER TABLE a ADD COLUMN x TEXT', 'ALTER TABLE a ADD COLUMN y TEXT'],
        (error, sql) => errors.push([error, sql]),
    );
    assert.equal(individual.length, 2);
    assert.deepEqual(errors, []);
});

test('syncEntryTags writes mappings as one ordered batch', async () => {
    const batches = [];
    const client = {
        batch: async (statements) => { batches.push(statements); return statements.map(() => ({ rows: [] })); },
    };

    await syncEntryTags(client, 'n-test', ['Noun', 'loan word']);

    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0].map((statement) => statement.sql.trim().split(/\s+/).slice(0, 3).join(' ')), [
        'DELETE FROM entry_tags',
        'INSERT OR IGNORE',
        'INSERT OR IGNORE',
        'INSERT OR IGNORE',
        'INSERT OR IGNORE',
    ]);
    assert.match(batches[0][1].sql, /INTO tags/);
    assert.match(batches[0][2].sql, /INTO entry_tags/);
    assert.deepEqual(batches[0][1].args, ['noun', 'Noun']);
    assert.deepEqual(batches[0][2].args, ['n-test', 'noun']);
});

test('syncEntryRelationships keeps existing-target filtering and sorts inserts in one batch', async () => {
    const batches = [];
    const client = {
        batch: async (statements) => {
            batches.push(statements);
            if (batches.length === 1) return [{ rows: [] }, { rows: [{ id: 'n-known' }] }];
            return statements.map(() => ({ rows: [] }));
        },
    };

    await syncEntryRelationships(client, 'n-current', {
        synonyms: ['n-known', 'n-missing'],
        related_entries: [{ id: 'n-known', type: 'related' }],
    });

    assert.equal(batches.length, 2);
    assert.match(batches[0][0].sql, /DELETE FROM entry_relationships/);
    assert.match(batches[0][1].sql, /SELECT id FROM entries/);
    assert.equal(batches[1].length, 2);
    assert.deepEqual(batches[1].map((statement) => statement.args[4]), [0, 1]);
    assert.ok(batches[1].every((statement) => !statement.args.includes('n-missing')));
});

test('syncAlternativeForms groups deletes/lookups and inserts while preserving valid reciprocal links', async () => {
    const batches = [];
    const client = {
        batch: async (statements) => {
            batches.push(statements);
            if (batches.length === 1) {
                return [
                    { rows: [] }, { rows: [] }, { rows: [] },
                    { rows: [{ headword: 'current' }] },
                    { rows: [{ id: 'n-target' }] },
                ];
            }
            return statements.map(() => ({ rows: [] }));
        },
    };

    await syncAlternativeForms(client, 'n-current', {
        alternative_forms: [
            { headword: 'linked', target_entry_id: 'n-target' },
            'plain',
            { headword: 'invalid link', target_entry_id: 'n-missing' },
        ],
    });

    assert.equal(batches.length, 2);
    assert.equal(batches[0].length, 5);
    assert.match(batches[0][0].sql, /DELETE FROM alternative_forms WHERE entry_id/);
    assert.equal(batches[1].length, 4);
    assert.deepEqual(batches[1][0].args.slice(2, 6), ['linked', 'orthographic', null, 'n-target']);
    assert.equal(batches[1][1].args[0], 'alt_n-target::n-current');
    assert.equal(batches[1][1].args[2], 'current');
    assert.equal(batches[1][2].args[5], null);
    assert.equal(batches[1][3].args[5], null);
});
