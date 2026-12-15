import fs from 'node:fs';
import { createClient } from '@libsql/client';

// Read-only inventory for checking DONE relationship targets and schema.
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
const client = createClient({ url, authToken });
try {
    const entries = [];
    let after = '';
    for (;;) {
        const result = await client.execute({ sql: 'SELECT id, headword, pos FROM entries WHERE id > ? ORDER BY id LIMIT 1000', args: [after] });
        entries.push(...result.rows.map(row => ({ id: row.id, headword: row.headword, pos: row.pos })));
        if (result.rows.length < 1000) break;
        after = String(result.rows.at(-1).id);
    }
    const schema = {};
    const tableSql = {};
    for (const table of ['entries', 'entry_relationships', 'noun_morphology', 'adj_morphology', 'roots', 'verb_morphology', 'participle_morphology', 'stems']) {
        const result = await client.execute(`PRAGMA table_info(${table})`);
        schema[table] = result.rows.map(row => row.name);
        const definition = await client.execute({ sql: "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", args: [table] });
        tableSql[table] = definition.rows[0]?.sql || null;
    }
    const roots = [];
    let lastRoot = '';
    for (;;) {
        const result = await client.execute({ sql: 'SELECT id FROM roots WHERE id > ? ORDER BY id LIMIT 1000', args: [lastRoot] });
        roots.push(...result.rows.map(row => row.id));
        if (result.rows.length < 1000) break;
        lastRoot = String(result.rows.at(-1).id);
    }
    fs.writeFileSync('/tmp/ilmigma-turso-inventory.json', JSON.stringify({ entries, schema, tableSql, roots }));
    console.log(`Read ${entries.length} entry IDs, ${roots.length} root IDs and ${Object.keys(schema).length} table schemas.`);
} finally {
    client.close();
}
