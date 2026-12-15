// Stable IDs preserve distinct homographic roots and their reviewed analyses.
export const REFINED_ROOTS = {
    's-j-b': {
        consonants: 's-j-b', radicals: ['s', 'j', 'b'], strength: 'weak', weakClass: 'hollow',
        gloss: [{ en: 'finding', mt: 'sejbien' }],
        source: 'Wiktionary: sab; VerbMT: sab',
        notes: 'Reviewed root 1, represented by sab. Sejjieb is linked to this root by human review.',
    },
    's-j-b-2': {
        consonants: 's-j-b', radicals: ['s', 'j', 'b'], strength: 'weak', weakClass: null,
        gloss: [{ en: 'selling cheaply', mt: 'bejgħ bl-irħis' }],
        source: 'VerbMT: sejjeb',
        notes: 'Distinct homographic root 2, represented by sejjeb, as assigned in the root review.',
    },
    's-j-r': {
        consonants: 's-j-r', radicals: ['s', 'j', 'r'], strength: 'weak', weakClass: 'hollow',
        gloss: [{ en: 'becoming', mt: 'bidla' }],
        source: 'Wiktionary: sar',
        notes: 'Reviewed root represented by sar, to become.',
    },
    's-j-r-2': {
        consonants: 's-j-r', radicals: ['s', 'j', 'r'], strength: 'weak', weakClass: 'hollow',
        gloss: [{ en: 'going', mt: 'mixi' }],
        source: 'VerbMT: mar; active participle sejjer',
        notes: 'Separate root ID retained for the reviewed sejjer analysis.',
    },
};

export const REQUIRED_REFINEMENT_COLUMNS = [
    'root_id', 'morphological_form_metadata', 'stem_affixes', 'stem_affix_review', 'refinement_metadata',
];

export function buildRefinementMetadata(entry) {
    const fields = [
        'rank', 'source_frequency_rank', 'source_row_number', 'source_form', 'source_rank_mappings',
        'attestation_sources', 'related_entry_suggestions', 'source_rank_review', 'legacy_local_id',
        'legacy_local_entries', 'audit_status', 'audit_notes',
    ];
    return Object.fromEntries(fields.filter(key => Object.hasOwn(entry, key)).map(key => [key, entry[key]]));
}
