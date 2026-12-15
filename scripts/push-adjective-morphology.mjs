export function resolvePushAdjectiveMorphology(entry) {
    const nested = entry.adjective_morphology ?? entry.adj_morphology ?? {};
    const result = { ...nested };
    for (const field of [
        'gender', 'masculine_form', 'feminine_form', 'plural_forms',
        'form_masc_pattern', 'form_fem_pattern', 'form_plural_pattern',
        'elative_form', 'elative_pattern', 'has_elative', 'is_inflectable',
        'vowel_set_sg', 'vowel_set_pl', 'vowel_set_opp', 'pattern', 'morph_pattern',
    ]) {
        result[field] = nested[field] ?? entry[field] ?? null;
    }
    result.plural_form = nested.plural_form ?? result.plural_forms ?? entry.plural_form ?? nested.plural ?? null;
    return result;
}
