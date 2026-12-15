// Legacy entries resolve to one primary root until an editor assigns a specific ID.
export const ENTRY_ROOT_JOIN = `LEFT JOIN roots r ON r.id = COALESCE(e.root_id, (
    SELECT candidate.id FROM roots candidate
    WHERE candidate.id = e.root_consonants
       OR candidate.id = 'root-' || e.root_consonants
       OR LOWER(REPLACE(candidate.consonants, ' ', '')) =
          LOWER(REPLACE(e.root_consonants, ' ', ''))
    ORDER BY CASE WHEN candidate.id = e.root_consonants THEN 0
                  WHEN candidate.id = 'root-' || e.root_consonants THEN 1 ELSE 2 END,
             candidate.id
    LIMIT 1
))`;
