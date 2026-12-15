import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMorphologicalFormMetadata, currentMorphologicalFormMetadata } from '../src/lib/morphologicalFormMetadata.ts';

test('per-form metadata survives normalization and stays specific to each plural', () => {
    const form = { headword: 'fqir', plural_forms: [{ form: 'fqar' }, { form: 'foqra' }] };
    const rows = [
        { field: 'plural_forms', form: 'fqar', tags: [], nuance: '', pattern: '1v23', vowel_set: '--a' },
        { field: 'plural_forms', form: 'foqra', tags: ['dialectal'], nuance: '', pattern: '1v23a', vowel_set: 'o--', linked_entry_id: 'n-foqra', sources: [{ title: 'Dictionary', url: 'https://example.org', note: 'Plural' }] },
    ];
    assert.deepEqual(currentMorphologicalFormMetadata(form, JSON.stringify(rows)), rows);
    assert.deepEqual(normalizeMorphologicalFormMetadata([{ field: 'plural_forms', form: 'x', tags: [], nuance: '' }]),
        [{ field: 'plural_forms', form: 'x', tags: [], nuance: '' }]);
    assert.equal(currentMorphologicalFormMetadata({ ...form, plural_forms: [{ form: 'fqar' }] }, rows).length, 1);
});
