import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createClient } from '@libsql/client';
import { resolvePushAdjectiveMorphology } from './push-adjective-morphology.mjs';
import { REQUIRED_REFINEMENT_COLUMNS, REFINED_ROOTS } from './push-refinement-metadata.mjs';
import { buildPushEntryRecord } from './push-entry-record.mjs';
import { mergePhonetic, mergeAlternative, mergeRelationship } from './push-merge-collections.mjs';
import { findEntryReferences, migrateReviewedEntryIds, validateEntryIdMigration } from './migrate-reviewed-entry-ids.mjs';

/**
 * scripts/push-done-entries.mjs
 * High-efficiency, minimal-read CLI push script for Il-Miġma's completed categories.
 *
 * Usage:
 *   node scripts/push-done-entries.mjs --dry-run                  (Default: inspect changes without writing)
 *   node scripts/push-done-entries.mjs --execute                  (Apply upserts directly to Turso)
 *   node scripts/push-done-entries.mjs --category=prepositions    (Filter to one category)
 *   node scripts/push-done-entries.mjs --ids=v-ta,n-sett          (Filter to specific entry IDs)
 *   node scripts/push-done-entries.mjs --changed                  (Filter to entries added/modified vs git HEAD)
 */

// ── 1. Load Credentials ───────────────────────────────────────────────────────
function parseDevVars() {
    const env = {};
    const devVarsPath = path.resolve(process.cwd(), '.dev.vars');
    if (fs.existsSync(devVarsPath)) {
        const lines = fs.readFileSync(devVarsPath, 'utf8').split('\n');
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const eqIdx = trimmed.indexOf('=');
            if (eqIdx > 0) {
                const k = trimmed.slice(0, eqIdx).trim();
                let v = trimmed.slice(eqIdx + 1).trim();
                if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
                    v = v.slice(1, -1);
                }
                env[k] = v;
            }
        }
    }
    return env;
}

const fileEnv = parseDevVars();
const TURSO_URL = process.env.TURSO_URL || process.env.VITE_TURSO_URL || fileEnv.TURSO_URL || fileEnv.VITE_TURSO_URL;
const TURSO_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN || process.env.VITE_TURSO_AUTH_TOKEN || fileEnv.TURSO_AUTH_TOKEN || fileEnv.VITE_TURSO_AUTH_TOKEN;

if (!TURSO_URL) {
    console.error('❌ Error: TURSO_URL or VITE_TURSO_URL not found in environment or .dev.vars');
    process.exit(1);
}

// ── 2. Parse CLI Arguments ────────────────────────────────────────────────────
const args = process.argv.slice(2);
const isExecute = args.includes('--execute') || args.includes('--apply');
const isDryRun = !isExecute || args.includes('--dry-run');
const categoryArg = args.find(a => a.startsWith('--category='))?.split('=')[1]?.toLowerCase();
const idsArgValues = args
    .filter(a => a.startsWith('--ids=') || a.startsWith('--id='))
    .flatMap(a => a.slice(a.indexOf('=') + 1).split(','))
    .map(s => s.trim())
    .filter(Boolean);
const filterIdsSet = idsArgValues.length > 0 ? new Set(idsArgValues) : null;
const isChangedOnly = args.includes('--changed');
const isVerbose = args.includes('--verbose') || args.includes('-v');
const idMigrations = JSON.parse(fs.readFileSync(new URL('./entry-id-migrations.json', import.meta.url), 'utf8'));
const relationshipRemovals = JSON.parse(fs.readFileSync(new URL('./reviewed-relationship-removals.json', import.meta.url), 'utf8'));

// ── 3. Load Target Category JSON Files ────────────────────────────────────────
const CATEGORY_FILES = [
    ...[
        'adj_dimensions_physical', 'adj_quality_evaluation',
        'nouns_abstract_cognition', 'nouns_body_anatomy', 'nouns_built_environment',
        'nouns_fauna_flora', 'nouns_food_agriculture', 'nouns_nature_geography',
        'nouns_objects_materials', 'nouns_people_society', 'nouns_time_calendar'
    ].map(id => ({ id, path: `docs/1000-words-categories/DONE_${id}.json` })),
    { id: 'pronouns_determiners', path: 'docs/1000-words-categories/DONE_pronouns_determiners.json' },
    { id: 'prepositions', path: 'docs/1000-words-categories/DONE_prepositions.json' },
    { id: 'conjunctions', path: 'docs/1000-words-categories/DONE_conjunctions.json' },
    { id: 'adverbs_particles', path: 'docs/1000-words-categories/DONE_adverbs_particles.json' },
    { id: 'numerals', path: 'docs/1000-words-categories/DONE_numerals.json' },
    { id: 'artifacts', path: 'docs/1000-words-categories/DONE_artifacts.json' },
    { id: 'adj_sensory_colours', path: 'docs/1000-words-categories/DONE_adj_sensory_colours.json' },
    { id: 'verbs_daily_social', path: 'docs/1000-words-categories/DONE_verbs_daily_social.json' },
    { id: 'time_calendar', path: 'docs/1000-words-categories/DONE_time_calendar.json' },
    { id: 'misc_remnants', path: 'docs/1000-words-categories/DONE_misc_remnants.json' },
    { id: 'verbs_state_existence', path: 'docs/1000-words-categories/DONE_verbs_state_existence.json' },
    { id: 'verbs_communication_speech', path: 'docs/1000-words-categories/DONE_verbs_communication_speech.json' },
    { id: 'verbs_irregular', path: 'docs/1000-words-categories/DONE_verbs_irregular.json' },
    { id: 'verbs_cognition_senses', path: 'docs/1000-words-categories/DONE_verbs_cognition_senses.json' },
    { id: 'verbs_motion_travel', path: 'docs/1000-words-categories/DONE_verbs_motion_travel.json' },
    { id: 'verbs_action_creation', path: 'docs/1000-words-categories/DONE_verbs_action_creation.json' },
];

const selectedFiles = categoryArg
    ? CATEGORY_FILES.filter(f => f.id.includes(categoryArg))
    : CATEGORY_FILES;

if (selectedFiles.length === 0) {
    console.error(`❌ Unknown category: "${categoryArg}". Available: ${CATEGORY_FILES.map(c => c.id).join(', ')}`);
    process.exit(1);
}

const allEntries = [];
const heldEntries = [];
for (const fileCfg of selectedFiles) {
    const fullPath = path.resolve(process.cwd(), fileCfg.path);
    if (!fs.existsSync(fullPath)) {
        console.warn(`⚠️ Warning: File not found: ${fileCfg.path}`);
        continue;
    }
    const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    let entries = Array.isArray(raw) ? raw : (raw.entries || []);

    if (isChangedOnly) {
        let headById = null;
        try {
            const headJson = execSync(`git show HEAD:${fileCfg.path}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
            const headRaw = JSON.parse(headJson);
            const headEntries = Array.isArray(headRaw) ? headRaw : (headRaw.entries || []);
            headById = new Map(headEntries.map(e => [e.id, JSON.stringify(e)]));
        } catch {
            // File does not exist in HEAD (new file) -> keep all entries
        }
        if (headById) {
            entries = entries.filter(e => !headById.has(e.id) || headById.get(e.id) !== JSON.stringify(e));
        }
    }

    if (filterIdsSet) {
        entries = entries.filter(e => filterIdsSet.has(e.id));
    }

    if (entries.length === 0) continue;

    for (const e of entries) {
        if (e.import_hold) {
            heldEntries.push({ id: e.id, reason: e.import_hold_reason || 'Pending review' });
            continue;
        }
        allEntries.push({ ...e, _sourceCategory: fileCfg.id });
    }
    console.log(`📁 Loaded ${entries.length} entries from ${fileCfg.path}`);
}

if (filterIdsSet) {
    const loadedIds = new Set(allEntries.map(e => e.id));
    const missing = [...filterIdsSet].filter(id => !loadedIds.has(id));
    if (missing.length > 0) {
        console.warn(`⚠️ Warning: Requested ID(s) not found in loaded files: ${missing.join(', ')}`);
    }
}

if (allEntries.length === 0) {
    console.log('\n✅ No matching entries to sync.');
    process.exit(0);
}

console.log(`\n📊 Total entries queued for sync: ${allEntries.length}`);
if (heldEntries.length) {
    console.log(`   • Held for review: ${heldEntries.map(e => `${e.id} (${e.reason})`).join('; ')}`);
}

// ── 4. Main Minimal-Read Push Execution ───────────────────────────────────────
async function run() {
    const client = createClient({
        url: TURSO_URL,
        authToken: TURSO_AUTH_TOKEN,
    });

    let totalReadQueries = 0;
    let totalRowsRead = 0;
    let totalWriteQueries = 0;

    console.log(`\n🔌 Connected to Turso endpoint: ${TURSO_URL.replace(/:[^:]*@/, ':***@').slice(0, 35)}...`);

    const allEntryIds = new Set(allEntries.map(e => e.id));
    const selectedRelationshipRemovals = relationshipRemovals.filter(r => allEntryIds.has(r.entry_id));

    // ── STEP 1: Verify live schema & column sets ─────────────────────────────
    console.log('\n🔎 Step 1: Introspecting live table constraints & columns...');
    const schemaRes = await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='entries'");
    totalReadQueries++;
    totalRowsRead += schemaRes.rows.length;
    const tableSql = String(schemaRes.rows[0]?.sql || '');
    const allowsCommonGender = !/CHECK\s*\([^)]*gender\s+IN\s*\(/i.test(tableSql) || tableSql.includes("'common'");
    const relationshipSchemaRes = await client.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='entry_relationships'");
    totalReadQueries++;
    totalRowsRead += relationshipSchemaRes.rows.length;
    const relationshipTableSql = String(relationshipSchemaRes.rows[0]?.sql || '');

    async function getTableColumns(tableName) {
        const res = await client.execute(`PRAGMA table_info(${tableName})`);
        totalReadQueries++;
        totalRowsRead += res.rows.length;
        return new Set(res.rows.map(r => String(r.name || r[1])));
    }

    const relationshipTableExists = relationshipSchemaRes.rows.length > 0;
    const relationshipCols = await getTableColumns('entry_relationships');
    const hasLegacyRelationshipTypeCheck = /CHECK\s*\(\s*relationship_type\s+IN\s*\(/i.test(relationshipTableSql)
        && !['verbal_noun', 'active_participle', 'passive_participle'].every(type => relationshipTableSql.toLowerCase().includes(type));
    const requiresMorphologyRelationshipMigration = !relationshipTableExists
        || hasLegacyRelationshipTypeCheck
        || !['id', 'entry_id', 'target_entry_id', 'relationship_type', 'sort_order', 'created_at'].every(column => relationshipCols.has(column));

    let entryCols = await getTableColumns('entries');
    const verbCols = await getTableColumns('verb_morphology');
    const nounCols = await getTableColumns('noun_morphology');
    const adjCols = await getTableColumns('adj_morphology');
    const ptcpCols = await getTableColumns('participle_morphology');
    const phoneticsCols = await getTableColumns('phonetics');
    let stemsCols = await getTableColumns('stems');
    if (!isDryRun && stemsCols.size === 0) {
        await client.execute(`
            CREATE TABLE IF NOT EXISTS stems (
                stem_string      TEXT PRIMARY KEY,
                class_type       TEXT NOT NULL,
                is_hybrid        INTEGER NOT NULL DEFAULT 0,
                root             TEXT,
                agentive_suffix  TEXT,
                created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
            )
        `);
        totalWriteQueries++;
        stemsCols = await getTableColumns('stems');
    }

    console.log(`   ✓ entries (${entryCols.size} cols), verb_morphology (${verbCols.size} cols), adj_morphology (${adjCols.size} cols), participle_morphology (${ptcpCols.size} cols), phonetics (${phoneticsCols.size} cols), stems (${stemsCols.size} cols). Common gender: ${allowsCommonGender ? 'YES' : 'NO (auto-mapping to neutral)'}`);
    console.log(`   ✓ entry_relationships: ${requiresMorphologyRelationshipMigration ? 'create or migrate required to preserve morphology relationship types' : 'morphology relationship types supported'}`);

    // Verify existing lexical sources in 1 query
    const sourcesRes = await client.execute("SELECT id FROM lexical_sources");
    totalReadQueries++;
    totalRowsRead += sourcesRes.rows.length;
    const existingSourceIds = new Set(sourcesRes.rows.map(r => String(r.id || r[0])));
    console.log(`   ✓ Found ${existingSourceIds.size} existing lexical sources in DB.`);

    // ── STEP 2: Collect candidate IDs & Targets for Bulk Prefetch ──────────────
    console.log('\n🔎 Step 2: Bulk prefetching existing entries & targets (1 combined query)...');
    const candidateIds = Array.from(new Set(allEntries.map(e => e.id).filter(Boolean)));
    const candidateHeadwords = Array.from(new Set(allEntries.map(e => e.headword).filter(Boolean)));

    // Also collect all alternative form target IDs and related entry target IDs
    const allTargetIds = new Set();
    for (const e of allEntries) {
        if (Array.isArray(e.alternative_forms)) {
            for (const item of e.alternative_forms) {
                if (typeof item === 'object' && item?.id && !item.id.startsWith('alt_')) {
                    allTargetIds.add(String(item.id).trim());
                } else if (typeof item === 'object' && item?.target_entry_id) {
                    allTargetIds.add(String(item.target_entry_id).trim());
                }
            }
        }
        if (Array.isArray(e.related_entries)) {
            for (const r of e.related_entries) {
                const targetId = typeof r === 'string' ? r : (r?.target_entry_id || r?.id || r?.target_id);
                if (targetId) allTargetIds.add(String(targetId).trim());
            }
        }
    }

    const allLookupIds = Array.from(new Set([...candidateIds, ...allTargetIds]));
    const existingById = new Map();

    // Chunk lookups into chunks of 100 to stay well under SQLite parameter limits
    const CHUNK_SIZE = 90;
    for (let i = 0; i < allLookupIds.length; i += CHUNK_SIZE) {
        const chunk = allLookupIds.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(', ');
        const prefetchRes = await client.execute({
            sql: `SELECT id, headword, pos FROM entries WHERE id IN (${placeholders})`,
            args: chunk,
        });
        totalReadQueries++;
        totalRowsRead += prefetchRes.rows.length;

        for (const row of prefetchRes.rows) {
            existingById.set(row.id, row.id);
        }
    }

    console.log(`   ✓ Prefetched lookups in ${Math.ceil(allLookupIds.length / CHUNK_SIZE)} queries.`);
    console.log(`   ✓ Matched ${existingById.size} existing entry/target records.`);

    const selectedMigrations = idMigrations.filter(m => allEntryIds.has(m.new_id));
    const plannedMigrations = [];
    const migrationConflicts = [];
    for (let i = 0; i < selectedMigrations.length; i += 80) {
        const chunk = selectedMigrations.slice(i, i + 80);
        const ids = chunk.flatMap(m => [m.old_id, m.new_id]);
        const result = await client.execute({
            sql: `SELECT id, headword, pos, definitions FROM entries WHERE id IN (${ids.map(() => '?').join(',')})`,
            args: ids,
        });
        totalReadQueries++;
        totalRowsRead += result.rows.length;
        const rows = new Map(result.rows.map(row => [row.id, row]));
        for (const m of chunk) {
            if (!rows.has(m.old_id) && rows.has(m.new_id)) continue;
            try {
                validateEntryIdMigration(m, rows.get(m.old_id), rows.get(m.new_id));
                plannedMigrations.push(m);
                existingById.set(m.new_id, m.new_id);
            } catch {
                migrationConflicts.push(m);
            }
        }
    }

    const unresolvedRelationshipTargets = [];
    for (const entry of allEntries) {
        for (const relation of Array.isArray(entry.related_entries) ? entry.related_entries : []) {
            const targetId = typeof relation === 'string'
                ? relation
                : (relation?.target_entry_id || relation?.id || relation?.target_id);
            if (targetId && !existingById.has(targetId) && !allEntryIds.has(targetId)) {
                unresolvedRelationshipTargets.push({
                    entryId: entry.id,
                    targetId,
                    relationshipType: typeof relation === 'object' ? (relation.relationship_type || relation.type || 'related') : 'related',
                });
            }
        }
    }
    if (unresolvedRelationshipTargets.length > 0) {
        console.error(`   ⚠️ ${unresolvedRelationshipTargets.length} relationship target(s) are absent from Turso and the selected JSON batch:`);
        for (const relation of unresolvedRelationshipTargets.slice(0, 20)) {
            console.error(`      ${relation.entryId} -> ${relation.targetId} (${relation.relationshipType})`);
        }
        if (unresolvedRelationshipTargets.length > 20) {
            console.error(`      ... and ${unresolvedRelationshipTargets.length - 20} more`);
        }
    }

    // ── STEP 3: Plan Changes ──────────────────────────────────────────────────
    let insertCount = 0;
    let updateCount = 0;
    const plan = [];

    for (const entry of allEntries) {
        const normPos = String(entry.pos || '').toLowerCase().trim();
        // IDs distinguish homographs and dedicated participle and verbal-noun entries.
        const existingId = existingById.get(entry.id) || null;
        const action = existingId ? 'UPDATE' : 'INSERT';
        if (action === 'INSERT') insertCount++;
        else updateCount++;

        plan.push({
            id: entry.id,
            headword: entry.headword,
            pos: normPos,
            action,
            targetId: existingId || entry.id,
            entry,
        });
    }

    console.log(`\n📋 Execution Plan Summary:`);
    console.log(`   • Total Entries: ${allEntries.length}`);
    console.log(`   • Existing to UPDATE: ${updateCount}`);
    console.log(`   • New to INSERT: ${insertCount}`);
    console.log(`   • Legacy IDs to migrate with aliases: ${plannedMigrations.length}`);
    console.log(`   • Legacy ID conflicts: ${migrationConflicts.length}`);
    const missingColumns = REQUIRED_REFINEMENT_COLUMNS.filter(column => !entryCols.has(column));
    const rootRows = await client.execute('SELECT id FROM roots');
    totalReadQueries++;
    totalRowsRead += rootRows.rows.length;
    const existingRoots = new Set(rootRows.rows.map(row => String(row.id)));
    const requiredRoots = new Set(allEntries.map(entry => entry.root_id).filter(Boolean));
    const missingRoots = [...requiredRoots].filter(id => !existingRoots.has(id));
    const unseededRoots = missingRoots.filter(id => !REFINED_ROOTS[id]);
    console.log(`   • Missing refinement columns: ${missingColumns.join(', ') || 'none'}`);
    console.log(`   • Missing explicit roots: ${missingRoots.join(', ') || 'none'}`);
    console.log(`   • Total Read Queries Used: ${totalReadQueries} (${totalRowsRead} rows read total!)`);
    for (const removal of selectedRelationshipRemovals) {
        if (!relationshipTableExists) continue;
        if (!['id', 'entry_id', 'target_entry_id', 'relationship_type'].every(column => relationshipCols.has(column))) {
            throw new Error('The relationship schema needs review before applying a recorded removal.');
        }
        const result = await client.execute({
            sql: 'SELECT id, entry_id, target_entry_id, relationship_type FROM entry_relationships WHERE id = ? OR (entry_id = ? AND target_entry_id = ? AND relationship_type = ?)',
            args: [removal.id, removal.entry_id, removal.target_entry_id, removal.relationship_type],
        });
        if (result.rows.some(row => row.id !== removal.id || row.entry_id !== removal.entry_id ||
            row.target_entry_id !== removal.target_entry_id || row.relationship_type !== removal.relationship_type)) {
            throw new Error(`Reviewed relationship changed: ${removal.id}`);
        }
        removal.present = result.rows.length > 0;
    }
    console.log(`   • Reviewed relationships to remove: ${selectedRelationshipRemovals.filter(r => r.present).length}`);

    if (isDryRun) {
        console.log('\n🟡 DRY RUN MODE (No changes written to database)');
        console.log('Sample planned entries:');
        for (const item of plan.slice(0, 8)) {
            console.log(`   [${item.action}] ${item.headword} (${item.pos}) -> ${item.id}`);
        }
        if (plan.length > 8) {
            console.log(`   ... and ${plan.length - 8} more entries.`);
        }
        console.log('\n✨ To apply these updates to your live Turso database, run:');
        console.log('   node scripts/push-done-entries.mjs --execute\n');
        return;
    }

    if (unresolvedRelationshipTargets.length > 0) {
        throw new Error('Refusing to push entries while relationship targets are unresolved. Add the target entries or correct the IDs first.');
    }
    if (migrationConflicts.length) {
        throw new Error(`Legacy ID migrations need review: ${migrationConflicts.map(m => m.old_id).join(', ')}`);
    }
    if (unseededRoots.length > 0) {
        throw new Error(`Missing root records without reviewed seeds: ${unseededRoots.join(', ')}`);
    }

    // Additive schema changes retain existing data and are only made during an explicit execute.
    if (missingColumns.length || missingRoots.length) {
        const schemaTx = await client.transaction('write');
        try {
            for (const column of missingColumns) {
                const type = column === 'root_id' ? 'TEXT REFERENCES roots(id) ON UPDATE CASCADE ON DELETE RESTRICT' : 'TEXT';
                await schemaTx.execute(`ALTER TABLE entries ADD COLUMN ${column} ${type}`);
            }
            if (missingColumns.includes('root_id')) {
                await schemaTx.execute('CREATE INDEX IF NOT EXISTS idx_entries_root_id ON entries(root_id)');
            }
            for (const id of missingRoots) {
                const root = REFINED_ROOTS[id];
                await schemaTx.execute({
                    sql: 'INSERT INTO roots (id, consonants, consonant_array, strength, weak_class, gloss, source, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    args: [id, root.consonants, JSON.stringify(root.radicals), root.strength, root.weakClass, JSON.stringify(root.gloss), root.source, root.notes],
                });
            }
            await schemaTx.commit();
            entryCols = await getTableColumns('entries');
        } catch (error) {
            await schemaTx.rollback();
            throw error;
        }
    }

    if (requiresMorphologyRelationshipMigration) {
        const idExpr = relationshipCols.has('id')
            ? "COALESCE(id, 'rel_' || entry_id || '_' || target_entry_id || '_' || relationship_type)"
            : "('rel_' || entry_id || '_' || target_entry_id || '_' || relationship_type)";
        const orderExpr = relationshipCols.has('sort_order') ? 'COALESCE(sort_order, 0)' : '0';
        const createdExpr = relationshipCols.has('created_at')
            ? "COALESCE(created_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))"
            : "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')";
        const migrationTx = await client.transaction('write');
        try {
            await migrationTx.execute(`
                CREATE TABLE entry_relationships_morphology_migration (
                    id TEXT PRIMARY KEY,
                    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
                    target_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
                    relationship_type TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                    UNIQUE(entry_id, target_entry_id, relationship_type)
                )
            `);
            if (relationshipTableExists) {
                await migrationTx.execute(`
                INSERT INTO entry_relationships_morphology_migration
                        (id, entry_id, target_entry_id, relationship_type, sort_order, created_at)
                    SELECT ${idExpr}, entry_id, target_entry_id, relationship_type, ${orderExpr}, ${createdExpr}
                    FROM entry_relationships
                `);
                await migrationTx.execute('DROP TABLE entry_relationships');
            }
            await migrationTx.execute('ALTER TABLE entry_relationships_morphology_migration RENAME TO entry_relationships');
            await migrationTx.execute('CREATE INDEX IF NOT EXISTS idx_relationships_entry ON entry_relationships(entry_id)');
            await migrationTx.execute('CREATE INDEX IF NOT EXISTS idx_relationships_target ON entry_relationships(target_entry_id)');
            await migrationTx.commit();
            totalWriteQueries += relationshipTableExists ? 4 : 2;
            console.log('   ✓ Migrated entry_relationships to preserve morphology relationship types.');
        } catch (err) {
            await migrationTx.rollback();
            throw err;
        }
    }

    // ── STEP 4: Apply Writes in Efficient Transactions ────────────────────────
    if (plannedMigrations.length) {
        const references = await findEntryReferences(client);
        const migrationTx = await client.transaction('write');
        try {
            await migrateReviewedEntryIds(migrationTx, plannedMigrations, references);
            await migrationTx.commit();
        } catch (error) {
            await migrationTx.rollback();
            throw error;
        }
    }

    console.log('\n🚀 Step 4: Applying writes to Turso database in batches of 50...');
    const startTime = Date.now();
    let appliedCount = 0;
    const BATCH_SIZE = 50;
    const allRelationships = [];

    for (let b = 0; b < plan.length; b += BATCH_SIZE) {
        const batch = plan.slice(b, b + BATCH_SIZE);
        const tx = await client.transaction('write');

        try {
            for (const item of batch) {
                const e = item.entry;
                const entryId = item.id;

                // Handle gender constraint safety
                let gender = e.gender ?? null;
                if (gender) {
                    const gLower = String(gender).toLowerCase().trim();
                    if (gLower === 'common' && !allowsCommonGender) {
                        gender = 'neutral';
                    } else {
                        gender = gLower;
                    }
                }

                // Handle lexical source safety
                let sourceId = e.source_id || null;
                if (sourceId && !existingSourceIds.has(sourceId)) {
                    const fallbackName = e.source_title || e.source_citation || sourceId;
                    await tx.execute({
                        sql: `INSERT OR IGNORE INTO lexical_sources (id, name, full_title, reliability_weight, source_type) VALUES (?, ?, ?, ?, ?)`,
                        args: [sourceId, `${fallbackName} (${sourceId})`, fallbackName, 0.70, 'academic'],
                    });
                    totalWriteQueries++;
                    existingSourceIds.add(sourceId);
                }

                const pushRecord = buildPushEntryRecord(e, { entryId, pos: item.pos, gender, sourceId });
                const zokkClass = pushRecord.zokk_class;
                const zokkIsHybrid = pushRecord.zokk_is_hybrid;
                const zokkAgentiveSuffix = pushRecord.zokk_agentive_suffix;

                const filterByCols = (record, tableCols) => {
                    if (!tableCols || tableCols.size === 0) return record;
                    const out = {};
                    for (const [k, v] of Object.entries(record)) {
                        if (tableCols.has(k)) out[k] = v;
                    }
                    return out;
                };

                const runUpsert = async (tableName, conflictCol, record, tableCols, withUpdatedAt = false) => {
                    const filtered = filterByCols(record, tableCols);
                    const cols = Object.keys(filtered);
                    const vals = cols.map(c => filtered[c]);
                    const hasUpdatedAt = withUpdatedAt && (!tableCols || tableCols.size === 0 || tableCols.has('updated_at'));
                    const insertCols = hasUpdatedAt ? [...cols, 'updated_at'] : cols;
                    const insertPlaceholders = hasUpdatedAt
                        ? [...cols.map(() => '?'), "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')"]
                        : cols.map(() => '?');
                    const updateAssignments = cols
                        .filter(c => c !== conflictCol)
                        .map(c => `${c} = excluded.${c}`);
                    if (hasUpdatedAt) updateAssignments.push('updated_at = excluded.updated_at');

                    await tx.execute({
                        sql: `INSERT INTO ${tableName} (${insertCols.join(', ')})
                              VALUES (${insertPlaceholders.join(', ')})
                              ON CONFLICT(${conflictCol}) DO UPDATE SET ${updateAssignments.join(', ')}`,
                        args: vals,
                    });
                    totalWriteQueries++;
                };

                if (e.root_id && !entryCols.has('root_id')) {
                    throw new Error('Apply the entry root ID migration before importing explicit root assignments.');
                }

                // 1. Upsert entries table
                await runUpsert('entries', 'id', pushRecord, entryCols, true);

                // 1b. Sync Phonetics (if present)
                if (phoneticsCols.size > 0 && Array.isArray(e.phonetics)) {
                    for (const ph of e.phonetics) {
                        if (!ph?.ipa) continue;
                        await mergePhonetic(tx, entryId, ph);
                        totalWriteQueries++;
                    }
                }

                // 1c. Sync Stems table (for Romance/Hybrid zokk entries)
                const stemString = String(e.stem || e.zokk_morphology?.stem_string || '').trim();
                if (stemsCols.size > 0 && stemString && zokkClass) {
                    await runUpsert('stems', 'stem_string', {
                        stem_string: stemString,
                        class_type: zokkClass,
                        is_hybrid: zokkIsHybrid ? 1 : 0,
                        root: e.root_consonants || e.zokk_morphology?.root || null,
                        agentive_suffix: zokkAgentiveSuffix,
                    }, stemsCols, true);
                }

                // 2. Merge alternative forms, preserving other recorded attestations.
                if (Array.isArray(e.alternative_forms)) {
                    for (let idx = 0; idx < e.alternative_forms.length; idx++) {
                        const alt = e.alternative_forms[idx];
                        const altHeadword = typeof alt === 'object' ? alt.headword : String(alt);
                        const altType = typeof alt === 'object' ? (alt.type || 'orthographic') : 'orthographic';
                        const altNotes = typeof alt === 'object' ? (alt.notes || null) : null;
                        let targetEntryId = typeof alt === 'object' ? (alt.target_entry_id || (alt.has_lemma_entry && alt.id && !alt.id.startsWith('alt_') ? alt.id : null)) : null;

                        if (targetEntryId && !existingById.has(targetEntryId) && !allEntryIds.has(targetEntryId)) {
                            targetEntryId = null;
                        }

                        await mergeAlternative(tx, entryId, { headword: altHeadword, type: altType, notes: altNotes, targetEntryId, sortOrder: idx });
                        totalWriteQueries += 2;
                    }
                }

                // 2b. Sync Tags (tags + entry_tags)
                if (Array.isArray(e.tags)) {
                    for (const rawTag of e.tags) {
                        const tagName = String(rawTag || '').trim();
                        if (!tagName) continue;
                        const tagId = tagName.toLowerCase().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
                        if (!tagId) continue;

                        await tx.execute({
                            sql: "INSERT OR IGNORE INTO tags (id, name) VALUES (?, ?)",
                            args: [tagId, tagName]
                        });
                        await tx.execute({
                            sql: "INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)",
                            args: [entryId, tagId]
                        });
                        totalWriteQueries += 2;
                    }
                }

                // 3. Queue Relationships to sync after all entry batches are upserted
                if (Array.isArray(e.related_entries) && (e.related_entries.length > 0 || e._sourceCategory === 'time_calendar')) {
                    allRelationships.push({ entryId, related_entries: e.related_entries });
                }

                // 4. Sync Numeral Morphology (if pos is numeral or numeral fields exist)
                const isNumeral = item.pos === 'numeral' || e.pos === 'numeral' || !!e.numeral_type;
                if (isNumeral) {
                    const nm = e.numeral_morphology || {};
                    const numType = e.numeral_type || nm.numeral_type || 'cardinal';
                    const attrShort = e.form_attributive_short ?? nm.form_attributive_short ?? null;
                    const attrShortPattern = e.form_attributive_short_pattern ?? nm.form_attributive_short_pattern ?? null;
                    const attrLong = e.form_attributive_long ?? nm.form_attributive_long ?? null;
                    const ordForm = e.ordinal_form ?? e.numeral_ordinal ?? nm.ordinal_form ?? null;
                    const advForm = e.adverbial_form ?? e.numeral_adverbial ?? nm.adverbial_form ?? null;
                    const fracForm = e.fractional_form ?? e.numeral_fractional ?? nm.fractional_form ?? null;
                    const multForm = e.multiplier_form ?? e.numeral_multiplier ?? nm.multiplier_form ?? null;
                    const distForm = e.distributive_form ?? e.numeral_distributive ?? nm.distributive_form ?? null;
                    const formPluralPattern = e.form_plural_pattern ?? nm.form_plural_pattern ?? null;
                    const vowelSetSg = e.vowel_set_sg ?? nm.vowel_set_sg ?? null;
                    const vowelSetPl = e.vowel_set_pl ?? nm.vowel_set_pl ?? null;
                    const vowelSetOpp = e.vowel_set_opp ?? nm.vowel_set_opp ?? null;
                    const vowelSetDual = e.vowel_set_dual ?? nm.vowel_set_dual ?? null;
                    const pluralForms = e.plural_forms ?? nm.plural_forms ?? null;
                    const pluralFormsJson = pluralForms ? (typeof pluralForms === 'object' ? JSON.stringify(pluralForms) : String(pluralForms)) : null;
                    const femForm = e.feminine_form ?? nm.feminine_form ?? e.form_fem ?? null;
                    const mascForm = e.masculine_form ?? nm.masculine_form ?? e.form_masc ?? null;

                    await tx.execute({
                        sql: `INSERT INTO numeral_morphology (
                            entry_id, numeral_type, form_attributive_short, form_attributive_short_pattern,
                            form_attributive_long, ordinal_form, adverbial_form,
                            fractional_form, multiplier_form, distributive_form,
                            form_plural_pattern, vowel_set_sg, vowel_set_pl, vowel_set_opp, vowel_set_dual,
                            plural_forms, feminine_form, masculine_form, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
                        ON CONFLICT(entry_id) DO UPDATE SET
                            numeral_type = excluded.numeral_type,
                            form_attributive_short = excluded.form_attributive_short,
                            form_attributive_short_pattern = excluded.form_attributive_short_pattern,
                            form_attributive_long = excluded.form_attributive_long,
                            ordinal_form = excluded.ordinal_form,
                            adverbial_form = excluded.adverbial_form,
                            fractional_form = excluded.fractional_form,
                            multiplier_form = excluded.multiplier_form,
                            distributive_form = excluded.distributive_form,
                            form_plural_pattern = excluded.form_plural_pattern,
                            vowel_set_sg = excluded.vowel_set_sg,
                            vowel_set_pl = excluded.vowel_set_pl,
                            vowel_set_opp = excluded.vowel_set_opp,
                            vowel_set_dual = excluded.vowel_set_dual,
                            plural_forms = excluded.plural_forms,
                            feminine_form = excluded.feminine_form,
                            masculine_form = excluded.masculine_form,
                            updated_at = excluded.updated_at`,
                        args: [
                            entryId, numType, attrShort, attrShortPattern,
                            attrLong, ordForm, advForm,
                            fracForm, multForm, distForm,
                            formPluralPattern, vowelSetSg, vowelSetPl, vowelSetOpp, vowelSetDual,
                            pluralFormsJson, femForm, mascForm
                        ]
                    });
                    await tx.execute({
                        sql: `UPDATE entries SET
                            numeral_type = ?,
                            form_attributive_short = ?,
                            form_attributive_long = ?,
                            numeral_ordinal = ?,
                            numeral_adverbial = ?,
                            numeral_fractional = ?,
                            numeral_multiplier = ?,
                            numeral_distributive = ?
                        WHERE id = ?`,
                        args: [
                            numType, attrShort, attrLong, ordForm, advForm,
                            fracForm, multForm, distForm, entryId
                        ]
                    });
                    totalWriteQueries++;
                }

                // 5. Sync Verb Morphology (if pos is verb and verb_morphology exists)
                if ((item.pos === 'verb' || e.pos === 'verb') && e.verb_morphology) {
                    const vm = e.verb_morphology;
                    await runUpsert('verb_morphology', 'entry_id', {
                        entry_id: entryId,
                        form: vm.form || 'I',
                        class: vm.class || vm.strength || 'strong',
                        weak_class: vm.weak_class || null,
                        transitivity: vm.transitivity || null,
                        perfective_3sgm: vm.perfective_3sgm || vm.perfective_3sg_m || e.headword,
                        imperfective_3sgm: vm.imperfective_3sgm || vm.imperfective_3sg_m || null,
                        active_participle: vm.active_participle || null,
                        passive_participle: vm.passive_participle || null,
                        verbal_noun: vm.verbal_noun || null,
                        vowel_set_perf: vm.vowel_set_perf || null,
                        vowel_set_impf: vm.vowel_set_impf || null,
                        vowel_set_impv: vm.vowel_set_impv || null,
                        is_imala_blocked: vm.is_imala_blocked ? 1 : (e.is_imala_blocked ? 1 : 0),
                    }, verbCols, true);
                }

                // 6. Sync Noun Morphology. Older DONE files store plural_forms
                // at the entry level; copy those fields into noun_morphology so
                // search filters can index them consistently.
                const isNounEntry = item.pos === 'noun' || e.pos === 'noun';
                const nm = e.noun_morphology || {};
                const topLevelNounMorphologyExists = [
                    'plural_forms', 'sound_plural', 'dual_form', 'diminutive_form',
                    'collective_form', 'singulative_form', 'paucal_form',
                ].some(key => e[key] !== undefined && e[key] !== null);
                if (isNounEntry && (e.noun_morphology || topLevelNounMorphologyExists)) {
                    const pluralForms = nm.plural_forms ?? e.plural_forms ?? null;
                    const pluralFormsJson = pluralForms ? (typeof pluralForms === 'object' ? JSON.stringify(pluralForms) : String(pluralForms)) : null;
                    await runUpsert('noun_morphology', 'entry_id', {
                        entry_id: entryId,
                        gender: nm.gender || e.gender || gender,
                        noun_type: nm.noun_type || null,
                        singular_form: nm.singular_form || e.headword,
                        dual_form: nm.dual_form ?? e.dual_form ?? null,
                        plural_forms: pluralFormsJson,
                        sound_plural: nm.sound_plural ?? e.sound_plural ?? null,
                        feminine_form: nm.feminine_form ?? e.feminine_form ?? null,
                        masculine_form: nm.masculine_form ?? e.masculine_form ?? null,
                        collective_form: nm.collective_form ?? e.collective_form ?? null,
                        singulative_form: nm.singulative_form ?? e.singulative_form ?? null,
                        paucal_form: nm.paucal_form ?? e.paucal_form ?? null,
                        is_collective: nm.is_collective ? 1 : (e.is_collective ? 1 : 0),
                        is_singulative: nm.is_singulative ? 1 : (e.is_singulative ? 1 : 0),
                        vowel_set_sg: nm.vowel_set_sg ?? e.vowel_set_sg ?? null,
                        vowel_set_pl: nm.vowel_set_pl ?? e.vowel_set_pl ?? null,
                        vowel_set_opp: nm.vowel_set_opp ?? e.vowel_set_opp ?? null,
                        form_plural_pattern: nm.form_plural_pattern ?? e.form_plural_pattern ?? null,
                        morph_pattern: nm.morph_pattern ?? e.morph_pattern ?? null,
                    }, nounCols, true);
                }

                // 7. Sync nested and top-level adjective morphology.
                if (item.pos === 'adjective' || e.pos === 'adjective') {
                    const am = resolvePushAdjectiveMorphology(e);
                    const rawPlural = am.plural_form ?? e.plural_forms ?? am.plural ?? null;
                    let pluralFormStr = null;
                    if (Array.isArray(rawPlural)) {
                        const normalizedRows = rawPlural.map(row =>
                            typeof row === 'object' && row !== null
                                ? { ...row, form: row.form, pattern: row.pattern ?? am.form_plural_pattern ?? null }
                                : { form: String(row), pattern: am.form_plural_pattern ?? null }
                        );
                        pluralFormStr = JSON.stringify(normalizedRows);
                    } else if (rawPlural && typeof rawPlural === 'object') {
                        pluralFormStr = JSON.stringify(rawPlural);
                    } else if (rawPlural) {
                        pluralFormStr = String(rawPlural);
                    }

                    const hasElativeVal = am.has_elative !== undefined
                        ? (am.has_elative ? 1 : 0)
                        : (am.elative_form ? 1 : 0);
                    const isInflectableVal = am.is_inflectable !== undefined
                        ? (am.is_inflectable ? 1 : 0)
                        : (e.is_inflectable ? 1 : 0);

                    await runUpsert('adj_morphology', 'entry_id', {
                        entry_id: entryId,
                        gender: am.gender || gender,
                        masculine_form: am.masculine_form || e.headword,
                        feminine_form: am.feminine_form || null,
                        plural_form: pluralFormStr,
                        form_masc_pattern: am.form_masc_pattern || null,
                        form_fem_pattern: am.form_fem_pattern || null,
                        form_plural_pattern: am.form_plural_pattern || null,
                        elative_form: am.elative_form || null,
                        elative_pattern: am.elative_pattern || null,
                        has_elative: hasElativeVal,
                        is_inflectable: isInflectableVal,
                        vowel_set_sg: am.vowel_set_sg ?? null,
                        vowel_set_pl: am.vowel_set_pl ?? null,
                        vowel_set_opp: am.vowel_set_opp ?? null,
                        pattern: am.pattern || am.morph_pattern || null,
                    }, adjCols, true);
                }

                // 8. Sync Participle Morphology (if pos is participle and participle_morphology exists)
                if ((item.pos === 'participle' || e.pos === 'participle') && e.participle_morphology && ptcpCols.size > 0) {
                    const pm = e.participle_morphology;
                    const isInflectableVal = pm.is_inflectable !== undefined
                        ? (pm.is_inflectable ? 1 : 0)
                        : (e.is_inflectable !== undefined ? (e.is_inflectable ? 1 : 0) : 1);

                    await runUpsert('participle_morphology', 'entry_id', {
                        entry_id: entryId,
                        type: pm.type || e.participle_type || null,
                        gender: pm.gender || gender || 'masculine',
                        verbal_form: pm.verbal_form || null,
                        is_inflectable: isInflectableVal,
                        form_masc_pattern: pm.form_masc_pattern || null,
                        form_fem_pattern: pm.form_fem_pattern || null,
                        form_plural_pattern: pm.form_plural_pattern || null,
                    }, ptcpCols, true);
                }

                appliedCount++;
                if (isVerbose) {
                    console.log(`   ✓ [${item.action}] ${e.headword} (${item.pos}) synced.`);
                }
            }

            await tx.commit();
            console.log(`   Batch ${Math.floor(b / BATCH_SIZE) + 1}/${Math.ceil(plan.length / BATCH_SIZE)} committed: ${batch.length} entries.`);
        } catch (err) {
            await tx.rollback();
            console.error(`❌ Batch failed at index ${b}:`, err.message);
            throw err;
        }
    }

    // Sync all queued relationships after all entries across all batches exist
    if (allRelationships.length > 0 || selectedRelationshipRemovals.length > 0) {
        const relTx = await client.transaction('write');
        try {
            for (const removal of selectedRelationshipRemovals.filter(r => r.present)) {
                await relTx.execute({
                    sql: 'DELETE FROM entry_relationships WHERE id = ? AND entry_id = ? AND target_entry_id = ? AND relationship_type = ?',
                    args: [removal.id, removal.entry_id, removal.target_entry_id, removal.relationship_type],
                });
                totalWriteQueries++;
            }
            for (const { entryId, related_entries } of allRelationships) {
                let relOrder = 0;
                for (const rel of related_entries) {
                    const targetId = typeof rel === 'string' ? rel : (rel?.target_entry_id || rel?.id || rel?.target_id);
                    const relTypeRaw = typeof rel === 'object' ? (rel?.relationship_type || rel?.type || 'related') : 'related';
                    const relType = ['synonym', 'antonym', 'related', 'verbal_noun', 'active_participle', 'passive_participle'].includes(relTypeRaw) ? relTypeRaw : 'related';
                    if (targetId && (existingById.has(targetId) || allEntryIds.has(targetId))) {
                        await mergeRelationship(relTx, entryId, targetId, relType, relOrder++);
                        totalWriteQueries++;
                    }
                }
            }
            await relTx.commit();
            console.log(`   ✓ Synced relationships for ${allRelationships.length} entries.`);
        } catch (err) {
            await relTx.rollback();
            console.error(`❌ Relationship sync failed:`, err.message);
            throw err;
        }
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`\n🎉 Success! Pushed ${appliedCount} entries in ${elapsed}s.`);
    console.log(`📊 Total Read Queries: ${totalReadQueries} (~${totalRowsRead} rows read)`);
    console.log(`📊 Total Write Queries: ${totalWriteQueries}`);
}

run().catch(err => {
    console.error('Fatal error in push script:', err);
    process.exit(1);
});
