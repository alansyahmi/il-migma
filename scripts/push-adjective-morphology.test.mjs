import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePushAdjectiveMorphology } from './push-adjective-morphology.mjs';

test('top-level adjective forms and vowel sets are retained', () => {
    const entry = { headword: 'fqir', feminine_form: 'fqira', plural_forms: [{ form: 'fqar' }, { form: 'foqra' }], vowel_set_sg: '--i', vowel_set_pl: '--a', vowel_set_opp: 'i-a' };
    const result = resolvePushAdjectiveMorphology(entry);
    assert.deepEqual(result.plural_form, entry.plural_forms);
    for (const key of ['feminine_form', 'vowel_set_sg', 'vowel_set_pl', 'vowel_set_opp']) assert.equal(result[key], entry[key]);
});

test('nested values take precedence and nulls fall back to top-level fields', () => {
    const result = resolvePushAdjectiveMorphology({ vowel_set_sg: 'a-a', vowel_set_pl: '--a', adjective_morphology: { vowel_set_sg: 'i-i', vowel_set_pl: null, plural_form: 'kbar' } });
    assert.equal(result.vowel_set_sg, 'i-i');
    assert.equal(result.vowel_set_pl, '--a');
    assert.equal(result.plural_form, 'kbar');
});

test('legacy top-level plural_form is retained', () => {
    const forms = [{ form: 'ferħanin', pattern: '-in' }];
    assert.deepEqual(resolvePushAdjectiveMorphology({ plural_form: forms }).plural_form, forms);
});
