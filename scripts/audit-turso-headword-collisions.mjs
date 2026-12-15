import fs from 'node:fs';
import { createClient } from '@libsql/client';

// Read-only inspection of potential legacy IDs with the same headword and POS.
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
const local = [];
for (const file of fs.readdirSync('docs/1000-words-categories').filter(f => /^DONE_.*\.json$/.test(f))) {
    const data = JSON.parse(fs.readFileSync(`docs/1000-words-categories/${file}`, 'utf8'));
    local.push(...(Array.isArray(data) ? data : data.entries));
}
const normal = word => String(word || '').toLowerCase().normalize('NFC').trim().replace(/^[-'’]+|[-'’]+$/g, '').replace(/’/g, "'");
const key = row => JSON.stringify([normal(row.headword), row.pos]);
const client = createClient({ url, authToken });
try {
    const inventory = [];
    let after = '';
    for (;;) {
        const r = await client.execute({ sql: 'SELECT id, headword, pos FROM entries WHERE id > ? ORDER BY id LIMIT 1000', args: [after] });
        inventory.push(...r.rows.map(row => ({ id: row.id, headword: row.headword, pos: row.pos })));
        if (r.rows.length < 1000) break;
        after = String(r.rows.at(-1).id);
    }
    const ids = new Set(inventory.map(r => r.id));
    const index = new Map();
    for (const row of inventory) index.set(key(row), [...(index.get(key(row)) || []), row.id]);
    const matches = local.filter(row => !ids.has(row.id) && index.has(key(row)))
        .map(row => ({ local_id: row.id, headword: row.headword, pos: row.pos, legacy_ids: index.get(key(row)) }));
    const legacyIds = [...new Set(matches.flatMap(row => row.legacy_ids))];
    const details = {};
    for (const table of ['entries', 'noun_morphology', 'participle_morphology', 'verb_morphology', 'adj_morphology']) {
        details[table] = [];
        for (let i = 0; i < legacyIds.length; i += 80) {
            const chunk = legacyIds.slice(i, i + 80);
            const column = table === 'entries' ? 'id' : 'entry_id';
            const r = await client.execute({ sql: `SELECT * FROM ${table} WHERE ${column} IN (${chunk.map(() => '?').join(',')})`, args: chunk });
            details[table].push(...r.rows.map(row => Object.fromEntries(Object.entries(row))));
        }
    }
    fs.writeFileSync('/tmp/ilmigma-turso-collisions.json', JSON.stringify({ matches, details }));
    console.log(`Read-only collision check found ${matches.length} possible matches.`);
} finally {
    client.close();
}
