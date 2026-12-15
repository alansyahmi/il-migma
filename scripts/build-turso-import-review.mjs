import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { buildPushEntryRecord } from './push-entry-record.mjs';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const snapshotPath = process.argv[2] || '/tmp/ilmigma-turso-done-snapshot.json';
const snapshot = read(snapshotPath);
const migrations = read('scripts/entry-id-migrations.json');
const relationshipRemovals = read('scripts/reviewed-relationship-removals.json');
const oldByNew = new Map(migrations.map(m => [m.new_id, m.old_id]));
const newByOld = new Map(migrations.map(m => [m.old_id, m.new_id]));
const files = fs.readdirSync('docs/1000-words-categories').filter(f => /^DONE_.*\.json$/.test(f)).sort();
const records = files.flatMap(file => {
    const data = read('docs/1000-words-categories/' + file);
    return (Array.isArray(data) ? data : data.entries).map(entry => ({ file, entry }));
});
const existing = new Map(snapshot.entries.map(row => [row.id, row]));
const jsonColumns = new Set(['definitions', 'usage_examples', 'etymology_chain', 'zokk_morphology', 'usage_notes', 'morphological_form_metadata', 'stem_affixes', 'refinement_metadata']);
function readable(key, value) {
    if (jsonColumns.has(key) && typeof value === 'string') {
        try { return JSON.parse(value); } catch { /* Preserve plain text. */ }
    }
    return value ?? null;
}
const morphTables = ['verb_morphology', 'noun_morphology', 'adj_morphology', 'participle_morphology', 'numeral_morphology'];
const collectionTables = ['phonetics', 'alternative_forms', 'entry_tags', 'entry_relationships'];
const byEntry = {};
for (const table of [...morphTables, ...collectionTables]) {
    byEntry[table] = new Map();
    for (const row of snapshot[table] || []) {
        if (!byEntry[table].has(row.entry_id)) byEntry[table].set(row.entry_id, []);
        byEntry[table].get(row.entry_id).push(row);
    }
}
const keyFor = (table, row) => {
    if (table === 'phonetics') return JSON.stringify([row.ipa, row.dialect || 'Standard']);
    if (table === 'alternative_forms') return JSON.stringify([row.headword, row.type || 'orthographic']);
    if (table === 'entry_tags') return JSON.stringify([row.tag_id]);
    const target = row.target_entry_id || row.target_id || row.id;
    return JSON.stringify([newByOld.get(target) || target, row.relationship_type || row.type || 'related']);
};
function localCollection(table, e) {
    if (table === 'phonetics') return (e.phonetics || []).filter(x => x?.ipa);
    if (table === 'alternative_forms') return (e.alternative_forms || []).map(x => typeof x === 'string' ? { headword: x } : x);
    if (table === 'entry_tags') return (e.tags || []).map(x => ({ tag_id: String(x).trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '') })).filter(x => x.tag_id);
    return (e.related_entries || []).map(x => typeof x === 'string' ? { target_entry_id: x } : x);
}
const counts = { insert: 0, update: 0, migrate: 0, held: 0, entries_with_cleared_fields: 0, remote_only_collection_rows: 0 };
const ranks = new Set();
const entries = records.map(({ file, entry: e }) => {
    for (const rank of [e.source_row_number ?? e.rank ?? e.source_frequency_rank, ...(e.source_rank_mappings || []).map(m => m.source_row_number ?? m.rank)]) {
        if (Number.isInteger(rank) && rank >= 1 && rank <= 1000) ranks.add(rank);
    }
    const oldId = oldByNew.get(e.id);
    const baseline = existing.get(e.id) || (oldId && existing.get(oldId)) || null;
    const action = e.import_hold ? 'held' : oldId && baseline?.id === oldId ? 'migrate' : baseline ? 'update' : 'insert';
    counts[action]++;
    const gender = e.gender === 'common' ? 'neutral' : e.gender?.toLowerCase() ?? null;
    const projected = buildPushEntryRecord(e, { gender });
    const changes = {};
    for (const [key, value] of Object.entries(projected)) {
        const before = readable(key, baseline?.[key]);
        const after = readable(key, value);
        if (!isDeepStrictEqual(before, after)) changes[key] = { before, after };
    }
    const cleared = Object.keys(changes).filter(key => changes[key].before !== null && changes[key].after === null);
    if (cleared.length && action !== 'held') counts.entries_with_cleared_fields++;
    const morphology = {};
    for (const table of morphTables) {
        const before = byEntry[table].get(baseline?.id) || [];
        const localFields = Object.fromEntries(Object.entries(e).filter(([key]) =>
            key === table || (table === 'verb_morphology' && key.startsWith('verb_')) ||
            (table === 'noun_morphology' && ['gender','plural_forms','plural_form','feminine_form','masculine_form','vowel_set_sg','vowel_set_pl','vowel_set_opp','vowel_set_dual','collective_form','singulative_form','dual_form','paucal_form'].includes(key)) ||
            (table === 'adj_morphology' && e.pos === 'adjective' && ['plural_forms','plural_form','feminine_form','masculine_form','vowel_set_sg','vowel_set_pl','vowel_set_opp','elative_form'].includes(key)) ||
            (table === 'participle_morphology' && key.startsWith('participle_')) ||
            (table === 'numeral_morphology' && key.startsWith('numeral_'))
        ));
        if (before.length || Object.keys(localFields).length) morphology[table] = { before, local_fields: localFields };
    }
    const collections = {};
    for (const table of collectionTables) {
        const before = byEntry[table].get(baseline?.id) || [];
        const local = localCollection(table, e);
        const localKeys = new Set(local.map(row => keyFor(table, row)));
        const removed = table === 'entry_relationships' ? before.filter(row =>
            relationshipRemovals.some(r => r.id === row.id && r.entry_id === row.entry_id &&
                r.target_entry_id === row.target_entry_id && r.relationship_type === row.relationship_type)) : [];
        const removedIds = new Set(removed.map(row => row.id));
        const remoteOnly = before.filter(row => !localKeys.has(keyFor(table, row)) && !removedIds.has(row.id));
        if (action !== 'held') counts.remote_only_collection_rows += remoteOnly.length;
        if (before.length || local.length) collections[table] = {
            before, local, remote_only_retained: remoteOnly,
            ...(removed.length ? { reviewed_removals: removed } : {}),
        };
    }
    return { file, id: e.id, headword: e.headword, pos: e.pos, action, ...(oldId ? { legacy_id: oldId } : {}),
        ...(e.import_hold ? { hold_reason: e.import_hold_reason } : {}), field_changes: changes,
        cleared_fields: cleared, morphology, collections };
});
const report = {
    generated_at: new Date().toISOString(), baseline: 'Read-only Turso snapshot of candidate and legacy IDs; refresh with scripts/audit-turso-done-snapshot.mjs.',
    notes: [
        'Main field changes use the importer projection. Existing schema lacks some fields, which the importer proposes adding.',
        'Morphology lists the existing rows and local input fields; the importer normalizes these into table-specific records.',
        'Collections merge existing rows. Remote-only rows are retained except for explicit reviewed relationship removals.',
        'Held entries are excluded from the import. ID migrations preserve legacy IDs as aliases and snapshot prior entry and morphology rows.',
        'Source coverage counts distinct source-list row positions. Where the source printed a duplicate number, source_row_number distinguishes the row from its printed rank.'
    ],
    counts: { files: files.length, entries: records.length, ...counts, distinct_source_ranks: ranks.size },
    unmapped_source_rows: Array.from({ length: 1000 }, (_, i) => i + 1).filter(n => !ranks.has(n)),
    required_schema_columns: ['root_id','morphological_form_metadata','stem_affixes','stem_affix_review','refinement_metadata'],
    reviewed_root_seeds: ['s-j-b','s-j-b-2','s-j-r','s-j-r-2'],
    reviewed_relationship_removals: relationshipRemovals,
    entries
};
fs.mkdirSync('docs/audits', { recursive: true });
fs.writeFileSync('docs/audits/turso-import-review.json', JSON.stringify(report, null, 2) + '\n');
console.log(report.counts);
