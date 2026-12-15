import { getDbClient, toApiErrorPayload } from '../../../lib/dbClient.js';
import { ensureRootCompatibilityColumns } from '../../../lib/rootSchema.js';
import { normalizeRootEtymologyValue } from '../etymology.js';

async function verifyAdmin(request, env) {
    const auth = request.headers.get('Authorization') ?? '';
    const token = auth.replace('Bearer ', '').trim();
    if (!token) return false;

    const isLocal = request.url.includes('localhost') || request.url.includes('127.0.0.1');
    if (isLocal || !env.CLERK_SECRET_KEY || env.CLERK_SECRET_KEY === 'dummy') return true;

    try {
        const res = await fetch('https://api.clerk.com/v1/tokens/verify', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${env.CLERK_SECRET_KEY}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ token }),
        });
        if (!res.ok) return false;
        const data = await res.json();
        return data?.object === 'token' && data?.session?.public_metadata?.role === 'admin';
    } catch (e) {
        return false;
    }
}

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
}

function unauthorized() {
    return json({ error: 'Unauthorized — admin role required' }, 401);
}

function internalError(err) {
    const { status, body } = toApiErrorPayload(err);
    return json(body, status);
}

function normalizeStrengthValue(val) {
    if (typeof val !== 'string') return val;
    const lower = val.trim().toLowerCase();
    return lower === 'doubled' ? 'geminated' : (lower || 'strong');
}

function normalizeWeakClassValue(val) {
    if (typeof val !== 'string') return val;
    return val.trim().toLowerCase();
}

export async function onRequestGet({ request, env, params }) {
    try {
        if (!(await verifyAdmin(request, env))) return unauthorized();

        const { id } = params;
        if (!id) return json({ error: 'id parameter required' }, 400);

        const decodedId = decodeURIComponent(id).normalize('NFC');

        const client = getDbClient(env);
        await ensureRootCompatibilityColumns(client);
        const rootRes = await client.execute({
            sql: `SELECT * FROM roots
                  WHERE id = ? OR LOWER(consonants) = LOWER(?)
                  ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END ASC, id ASC
                  LIMIT 1`,
            args: [decodedId, decodedId, decodedId],
        });

        if (rootRes.rows.length === 0) {
            return json({ error: 'Root not found' }, 404);
        }

        const root = { ...rootRes.rows[0] };

        // Parse hidden_forms if it exists
        try {
            root.hidden_forms = root.hidden_forms ? JSON.parse(root.hidden_forms) : [];
        } catch (e) {
            root.hidden_forms = [];
        }
        root.strength = normalizeStrengthValue(String(root.strength || 'strong'));
        if (root.weak_class) {
            root.weak_class = normalizeWeakClassValue(String(root.weak_class));
        }

        return json({ root });
    } catch (e) {
        return internalError(e);
    }
}

export async function onRequestPut({ request, env, params }) {
    try {
        if (!(await verifyAdmin(request, env))) return unauthorized();

        const { id } = params;
        const decodedId = decodeURIComponent(id).normalize('NFC');
        const body = await request.json();

        const client = getDbClient(env);
        await ensureRootCompatibilityColumns(client);

        // Dynamic column discovery
        const tableInfo = await client.execute("PRAGMA table_info(roots)");
        const allColumns = tableInfo.rows.map(r => r.name);
        const columns = allColumns.filter(c => !['id', 'created_at', 'updated_at'].includes(c));

        const mapping = {
            'synonyms': body.synonyms !== undefined ? (typeof body.synonyms === 'string' ? body.synonyms : JSON.stringify(body.synonyms)) : undefined,
            'antonyms': body.antonyms !== undefined ? (typeof body.antonyms === 'string' ? body.antonyms : JSON.stringify(body.antonyms)) : undefined,
            'related_entries': body.related_entries !== undefined ? (typeof body.related_entries === 'string' ? body.related_entries : JSON.stringify(body.related_entries)) : undefined,
            'tags': body.tags !== undefined ? (typeof body.tags === 'string' ? body.tags : JSON.stringify(body.tags)) : undefined,
            'hidden_forms': body.hidden_forms !== undefined ? JSON.stringify(body.hidden_forms) : undefined
        };

        const lookupKey = String(body._oldId || decodedId).trim().normalize('NFC');
        const existingRes = await client.execute({
            sql: `SELECT id, consonants FROM roots
                  WHERE id = ? OR LOWER(consonants) = LOWER(?)
                  ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END ASC, id ASC
                  LIMIT 1`,
            args: [lookupKey, lookupKey, lookupKey],
        });

        let targetId = decodedId;

        if (existingRes.rows.length > 0) {
            const existingId = String(existingRes.rows[0].id);
            targetId = existingId;

            const setClauses = ["updated_at = datetime('now')"];
            const args = [];

            for (const col of columns) {
                let val;
                if (col in mapping && mapping[col] !== undefined) {
                    val = mapping[col];
                } else if (col in body) {
                    val = body[col];
                } else {
                    continue;
                }

                // Special handling for consonants rename
                if (col === 'consonants') {
                    const newCons = String(val || '').trim().toLowerCase().normalize('NFC');
                    const arr = JSON.stringify(newCons.split('-').map(c => c.trim().normalize('NFC')).filter(Boolean));
                    setClauses.push(`consonants = ?`);
                    args.push(newCons);
                    setClauses.push(`consonant_array = ?`);
                    args.push(arr);
                    continue;
                }

                if (col === 'consonant_array') continue; // Handled by consonants

                if (col === 'etymology') {
                    val = JSON.stringify(normalizeRootEtymologyValue(val));
                } else if (col === 'strength') {
                    val = normalizeStrengthValue(val);
                } else if (col === 'weak_class') {
                    val = normalizeWeakClassValue(val);
                }

                if (Array.isArray(val) || (val && typeof val === 'object' && col !== 'notes' && col !== 'source')) {
                    val = JSON.stringify(val);
                }

                setClauses.push(`${col} = ?`);
                args.push(n(val));
            }

            // Handle ID rename
            const oldId = body._oldId || existingId;
            const newId = body.id;
            const isRenaming = Boolean(oldId && newId && oldId !== newId);

            if (!isRenaming && setClauses.length <= 1) {
                return json({ error: 'No fields to update' }, 400);
            }

            const updates = [];
            if (isRenaming) {
                const colNames = allColumns.filter(name => name !== 'id');
                updates.push(
                    {
                        sql: `INSERT INTO roots (id, ${colNames.join(', ')}) SELECT ?, ${colNames.join(', ')} FROM roots WHERE id = ?`,
                        args: [newId, oldId],
                    },
                    { sql: 'UPDATE root_pattern_forms SET root_id = ? WHERE root_id = ?', args: [newId, oldId] },
                    { sql: 'UPDATE entries SET root_id = ? WHERE root_id = ?', args: [newId, oldId] },
                    { sql: 'DELETE FROM roots WHERE id = ?', args: [oldId] },
                );
                targetId = newId;
            }
            if (setClauses.length > 1) {
                updates.push({
                    sql: `UPDATE roots SET ${setClauses.join(', ')} WHERE id = ?`,
                    args: [...args, targetId],
                });
            }
            if (typeof body.consonants === 'string' && body.consonants.trim().toLowerCase().normalize('NFC') !== existingRes.rows[0].consonants) {
                updates.push({
                    sql: 'UPDATE entries SET root_consonants = (SELECT consonants FROM roots WHERE id = ?) WHERE root_id = ?',
                    args: [targetId, targetId],
                });
            }
            await client.batch(updates, 'write');
        } else {
            // Virtual root promotion: insert new root record into roots table
            const consonantsVal = String(body.consonants || decodedId).trim().toLowerCase().normalize('NFC');
            if (!consonantsVal) return json({ error: 'consonants required' }, 400);

            const insertId = String(body.id || consonantsVal).trim().normalize('NFC');
            const consonantArray = JSON.stringify(consonantsVal.split('-').map(c => c.trim().normalize('NFC')).filter(Boolean));
            const nowIso = new Date().toISOString();

            const insertColumns = ['id', 'created_at', 'updated_at', 'consonants', 'consonant_array'];
            const insertArgs = [insertId, nowIso, nowIso, consonantsVal, consonantArray];

            for (const col of allColumns) {
                if (insertColumns.includes(col)) continue;

                if (col in mapping) {
                    insertColumns.push(col);
                    insertArgs.push(n(mapping[col] !== undefined ? mapping[col] : '[]'));
                    continue;
                }

                if (col in body) {
                    insertColumns.push(col);
                    let val = body[col];
                    if (col === 'etymology') {
                        val = JSON.stringify(normalizeRootEtymologyValue(val));
                    } else if (col === 'strength') {
                        val = normalizeStrengthValue(val);
                    } else if (col === 'weak_class') {
                        val = normalizeWeakClassValue(val);
                    }
                    if (Array.isArray(val) || (val && typeof val === 'object' && col !== 'notes' && col !== 'source')) {
                        val = JSON.stringify(val);
                    }
                    insertArgs.push(n(val));
                }
            }

            const placeholders = insertColumns.map(() => '?').join(',');
            await client.execute({
                sql: `INSERT INTO roots (${insertColumns.join(', ')}) VALUES (${placeholders})`,
                args: insertArgs,
            });
            targetId = insertId;
        }

        // RECIPROCAL UPDATES
        if (body.synonyms !== undefined || body.antonyms !== undefined) {
            const currentId = targetId;
            const newSyns = typeof body.synonyms === 'string' ? JSON.parse(body.synonyms) : (body.synonyms || []);
            const newAnts = typeof body.antonyms === 'string' ? JSON.parse(body.antonyms) : (body.antonyms || []);

            // Fetch current root's gloss for reciprocal entries
            const currentRootRes = await client.execute({
                sql: `SELECT gloss, consonants FROM roots WHERE id = ?`,
                args: [currentId]
            });
            const currentConsonants = currentRootRes.rows[0]?.consonants || '';
            const currentGlossRaw = currentRootRes.rows[0]?.gloss || '';
            let currentGloss = { en: '', mt: '' };
            try {
                const parsed = JSON.parse(currentGlossRaw);
                if (Array.isArray(parsed) && typeof parsed[0] === 'object') {
                    currentGloss = { en: parsed[0].en || '', mt: parsed[0].mt || '' };
                } else if (typeof currentGlossRaw === 'string') {
                    currentGloss = { en: currentGlossRaw, mt: '' };
                }
            } catch (e) {
                currentGloss = { en: currentGlossRaw, mt: '' };
            }

            const updateReciprocal = async (targetKey, relType, isAdding) => {
                if (!targetKey || targetKey === currentId) return;
                const targetRes = await client.execute({
                    sql: `SELECT id, synonyms, antonyms FROM roots
                          WHERE id = ? OR LOWER(consonants) = LOWER(?)
                          ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END ASC, id ASC
                          LIMIT 1`,
                    args: [targetKey, targetKey, targetKey]
                });
                if (targetRes.rows.length === 0) return;

                const targetData = targetRes.rows[0];
                let targetList = targetData[relType] ? (typeof targetData[relType] === 'string' ? JSON.parse(targetData[relType]) : targetData[relType]) : [];

                const exists = targetList.some(item => (item.id || item.headword) === currentId);

                if (isAdding && !exists) {
                    targetList.push({ id: currentId || currentConsonants, headword: currentConsonants, pos: 'ROOT', gloss_en: currentGloss.en, gloss_mt: currentGloss.mt });
                } else if (!isAdding && exists) {
                    targetList = targetList.filter(item => (item.id || item.headword) !== currentId);
                } else {
                    return; // No change needed
                }

                await client.execute({
                    sql: `UPDATE roots SET ${relType} = ?, updated_at = datetime('now') WHERE id = ?`,
                    args: [JSON.stringify(targetList), targetData.id]
                });
            };

            for (const s of newSyns) await updateReciprocal(s.id || s.headword, 'synonyms', true);
            for (const a of newAnts) await updateReciprocal(a.id || a.headword, 'antonyms', true);
        }

        return json({ success: true, id: targetId });
    } catch (e) {
        return internalError(e);
    }
}

/** Convert empty/undefined to null for DB consistency, and normalize strings */
function n(val) {
    if (val === '' || val === undefined) return null;
    if (typeof val === 'string') return val.trim().normalize('NFC');
    return val;
}
