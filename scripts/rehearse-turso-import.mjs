// Rehearse the full import on an isolated local copy of dictionary tables.
// The remote connection is used only for SELECT and PRAGMA statements.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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
if (!url || url.startsWith('file:')) throw new Error('A remote Turso URL is required for the read-only snapshot.');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ilmigma-rehearsal-'));
const localUrl = 'file:' + path.join(dir, 'dictionary.db');
const remote = createClient({ url, authToken });
const local = createClient({ url: localUrl });
const tables = ['roots','lexical_sources','stems','entries','subentries','verb_morphology','noun_morphology','adj_morphology',
    'participle_morphology','numeral_morphology','phonetics','alternative_forms','tags','entry_tags','entry_relationships','entry_id_aliases'];
const quote = s => '"' + s.replaceAll('"', '""') + '"';
try {
    const schema = (await remote.execute("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND type IN ('table','index')")).rows;
    const selected = schema.filter(r => tables.includes(String(r.tbl_name)));
    await local.execute('PRAGMA foreign_keys = OFF');
    for (const row of selected.filter(r => r.type === 'table')) await local.execute(String(row.sql));
    for (const table of tables) {
        if (!selected.some(r => r.type === 'table' && r.name === table)) continue;
        const cols = (await remote.execute('PRAGMA table_info(' + quote(table) + ')')).rows.map(r => String(r.name));
        const insert = 'INSERT INTO ' + quote(table) + ' (' + cols.map(quote).join(',') + ') VALUES (' + cols.map(() => '?').join(',') + ')';
        for (let offset = 0; ; offset += 500) {
            const rows = (await remote.execute('SELECT * FROM ' + quote(table) + ' LIMIT 500 OFFSET ' + offset)).rows;
            if (rows.length) await local.batch(rows.map(row => ({ sql: insert, args: cols.map(c => row[c]) })), 'write');
            if (rows.length < 500) break;
        }
    }
    for (const row of selected.filter(r => r.type === 'index')) await local.execute(String(row.sql));
    await local.execute('PRAGMA foreign_keys = ON');
    local.close();
    remote.close();
    const run = spawnSync(process.execPath, ['scripts/push-done-entries.mjs', '--execute'], {
        encoding: 'utf8', maxBuffer: 20 * 1024 * 1024,
        env: { ...process.env, TURSO_URL: localUrl, TURSO_AUTH_TOKEN: '', VITE_TURSO_URL: localUrl, VITE_TURSO_AUTH_TOKEN: '' },
    });
    if (run.status !== 0) {
        process.stderr.write(run.stdout || '');
        process.stderr.write(run.stderr || '');
        throw new Error('Local import rehearsal failed.');
    }
    const check = createClient({ url: localUrl });
    try {
        const integrity = await check.execute('PRAGMA integrity_check');
        const foreignKeys = await check.execute('PRAGMA foreign_key_check');
        const aliases = await check.execute('SELECT COUNT(*) AS count FROM entry_id_aliases');
        console.log('Local rehearsal completed.', {
            integrity: integrity.rows[0]?.[0], foreignKeyViolations: foreignKeys.rows.length,
            aliases: aliases.rows[0]?.count,
        });
        if (integrity.rows[0]?.[0] !== 'ok' || foreignKeys.rows.length) throw new Error('Local integrity check failed.');
    } finally { check.close(); }
} finally {
    try { local.close(); } catch {}
    try { remote.close(); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
}
