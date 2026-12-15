import { createHash } from 'node:crypto';

const identifier = value => {
    if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(value)) throw new Error('Invalid database identifier');
    return `"${value}"`;
};
const hash = value => createHash('sha256').update(String(value)).digest('hex');

export function validateEntryIdMigration(migration, oldRow, newRow) {
    if (newRow || !oldRow || oldRow.headword !== migration.expected_headword ||
        oldRow.pos !== migration.expected_pos || hash(oldRow.definitions) !== migration.definitions_sha256) {
        throw new Error(`Legacy entry changed or destination exists for ${migration.old_id} → ${migration.new_id}`);
    }
}

export async function findEntryReferences(db) {
    const tables = await db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
    const refs = [];
    for (const row of tables.rows) {
        const table = String(row.name);
        const foreignKeys = await db.execute(`PRAGMA foreign_key_list(${identifier(table)})`);
        for (const fk of foreignKeys.rows) {
            if (fk.table === 'entries' && fk.to === 'id') refs.push({ table, column: String(fk.from) });
        }
    }
    return refs;
}

export async function migrateReviewedEntryIds(tx, migrations, references) {
    if (!migrations.length) return;
    await tx.execute('PRAGMA defer_foreign_keys = ON');
    await tx.execute(`CREATE TABLE IF NOT EXISTS entry_id_aliases (
        old_id TEXT PRIMARY KEY,
        entry_id TEXT NOT NULL REFERENCES entries(id) ON UPDATE CASCADE ON DELETE RESTRICT,
        legacy_snapshot TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    )`);
    const ids = migrations.flatMap(m => [m.old_id, m.new_id]);
    const placeholders = ids.map(() => '?').join(',');
    const rows = await tx.execute({ sql: `SELECT * FROM entries WHERE id IN (${placeholders})`, args: ids });
    const byId = new Map(rows.rows.map(row => [row.id, Object.fromEntries(Object.entries(row))]));
    const snapshots = new Map();
    for (const m of migrations) {
        validateEntryIdMigration(m, byId.get(m.old_id), byId.get(m.new_id));
        snapshots.set(m.old_id, { entries: byId.get(m.old_id) });
    }
    const oldIds = migrations.map(m => m.old_id);
    for (const table of ['noun_morphology', 'verb_morphology', 'adj_morphology', 'participle_morphology', 'numeral_morphology']) {
        const result = await tx.execute({ sql: `SELECT * FROM ${identifier(table)} WHERE entry_id IN (${oldIds.map(() => '?').join(',')})`, args: oldIds });
        for (const m of migrations) snapshots.get(m.old_id)[table] = [];
        for (const row of result.rows) snapshots.get(row.entry_id)[table].push(Object.fromEntries(Object.entries(row)));
    }
    const cases = migrations.map(() => 'WHEN ? THEN ?').join(' ');
    const pairs = migrations.flatMap(m => [m.old_id, m.new_id]);
    for (const ref of [...references, { table: 'entries', column: 'id' }]) {
        const column = identifier(ref.column);
        await tx.execute({
            sql: `UPDATE ${identifier(ref.table)} SET ${column} = CASE ${column} ${cases} ELSE ${column} END
                  WHERE ${column} IN (${oldIds.map(() => '?').join(',')})`,
            args: [...pairs, ...oldIds],
        });
    }
    await tx.execute({
        sql: `INSERT INTO entry_id_aliases (old_id, entry_id, legacy_snapshot) VALUES ${migrations.map(() => '(?,?,?)').join(',')}`,
        args: migrations.flatMap(m => [m.old_id, m.new_id, JSON.stringify(snapshots.get(m.old_id))]),
    });
}
