// Prefer an explicit root ID, then the legacy ID forms, then normalized consonants.
// SQLite cannot resolve outer-query columns in a subquery's ORDER BY.
export const ENTRY_ROOT_JOIN = `LEFT JOIN roots r ON r.id = COALESCE(
    e.root_id,
    (SELECT candidate.id FROM roots candidate WHERE candidate.id = e.root_consonants LIMIT 1),
    (SELECT candidate.id FROM roots candidate WHERE candidate.id = 'root-' || e.root_consonants LIMIT 1),
    (SELECT candidate.id FROM roots candidate
     WHERE LOWER(REPLACE(candidate.consonants, ' ', '')) =
           LOWER(REPLACE(e.root_consonants, ' ', ''))
     ORDER BY candidate.id
     LIMIT 1)
)`;
