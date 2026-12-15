import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';

const vars = {};
if (fs.existsSync('.dev.vars')) {
    for (const line of fs.readFileSync('.dev.vars', 'utf8').split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
        if (match) vars[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
}
const url = process.env.TURSO_URL || process.env.VITE_TURSO_URL || vars.TURSO_URL || vars.VITE_TURSO_URL;
const authToken = process.env.TURSO_AUTH_TOKEN || process.env.VITE_TURSO_AUTH_TOKEN || vars.TURSO_AUTH_TOKEN || vars.VITE_TURSO_AUTH_TOKEN;
if (!url) throw new Error('Turso URL is not configured');
const ids = new Set();
// Include legacy records so the review can show their contents before an ID migration.
for (const migration of JSON.parse(fs.readFileSync('scripts/entry-id-migrations.json', 'utf8'))) {
    ids.add(migration.old_id);
    ids.add(migration.new_id);
}
for (const file of fs.readdirSync('docs/1000-words-categories').filter(name => /^DONE_.*\.json$/.test(name))) {
    const data = JSON.parse(fs.readFileSync(path.join('docs/1000-words-categories', file), 'utf8'));
    for (const entry of Array.isArray(data) ? data : data.entries) ids.add(entry.id);
}
const client = createClient({ url, authToken });
const snapshot = {};
try {
    for (const table of ['entries', 'verb_morphology', 'noun_morphology', 'adj_morphology', 'participle_morphology', 'numeral_morphology', 'phonetics', 'alternative_forms', 'entry_tags', 'entry_relationships']) {
        const columns = await client.execute(`PRAGMA table_info(${table})`);
        if (!columns.rows.length) continue;
        const key = table === 'entries' ? 'id' : 'entry_id';
        snapshot[table] = [];
        const allIds = [...ids];
        for (let i = 0; i < allIds.length; i += 200) {
            const chunk = allIds.slice(i, i + 200);
            const result = await client.execute({
                sql: `SELECT * FROM ${table} WHERE ${key} IN (${chunk.map(() => '?').join(',')})`,
                args: chunk,
            });
            snapshot[table].push(...result.rows.map(row => Object.fromEntries(Object.entries(row))));
        }
    }
    fs.writeFileSync('/tmp/ilmigma-turso-done-snapshot.json', JSON.stringify(snapshot));
    console.log('Read-only snapshot:', Object.fromEntries(Object.entries(snapshot).map(([table, rows]) => [table, rows.length])));
} finally {
    client.close();
}
