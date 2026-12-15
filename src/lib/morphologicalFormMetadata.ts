import { normalizePluralFormRows } from './pluralForms.ts';
import type { MorphologicalFormMetadata } from '../types/index';

export type { MorphologicalFormMetadata } from '../types/index';

export interface MorphologicalFormCandidate {
    field: string;
    form: string;
}

const FIELD_LABELS: Record<string, string> = {
    plural_forms: 'Plural',
    sound_plural: 'Sound plural',
    feminine_form: 'Feminine form',
    masculine_form: 'Masculine form',
    elative_form: 'Elative',
    dual_form: 'Dual',
    paucal_form: 'Paucal',
    diminutive_form: 'Diminutive',
    collective_form: 'Collective',
    singulative_form: 'Singulative',
    augmentative_form: 'Augmentative',
    verb_verbal_noun: 'Verbal noun',
    verb_active_ptcp: 'Active participle',
    verb_passive_ptcp: 'Passive participle',
    form_attributive_short: 'Short attributive form',
    form_attributive_long: 'Long attributive form',
    numeral_ordinal: 'Ordinal',
    numeral_adverbial: 'Adverbial numeral',
    numeral_fractional: 'Fractional numeral',
    numeral_multiplier: 'Multiplier numeral',
    numeral_distributive: 'Distributive numeral',
    diminutives: 'Diminutive',
    pronominal_forms: 'Pronominal form',
};

const FIELD_LABELS_MT: Record<string, string> = {
    plural_forms: 'Plural',
    sound_plural: 'Plural tal-ħoss',
    feminine_form: 'Forma femminili',
    masculine_form: 'Forma maskili',
    elative_form: 'Elattiv',
    dual_form: 'Doppju',
    paucal_form: 'Pawkal',
    diminutive_form: 'Diminuttiv',
    collective_form: 'Kollettiv',
    singulative_form: 'Singolattiv',
    augmentative_form: 'Aumentattiv',
    verb_verbal_noun: 'Nom verbali',
    verb_active_ptcp: 'Partiċipju attiv',
    verb_passive_ptcp: 'Partiċipju passiv',
    form_attributive_short: 'Forma attributtiva qasira',
    form_attributive_long: 'Forma attributtiva twila',
    numeral_ordinal: 'Numeral ordinali',
    numeral_adverbial: 'Numeral avverbjali',
    numeral_fractional: 'Numeral frazzjonali',
    numeral_multiplier: 'Numeral multiplikattiv',
    numeral_distributive: 'Numeral distributtiv',
    diminutives: 'Diminuttiv',
    pronominal_forms: 'Forma pronominali',
};

export function morphologicalFormMetadataKey(field: string, form: string): string {
    return `${field.trim()}\u0000${form.trim()}`;
}

export function normalizeMorphologicalFormMetadata(value: unknown): MorphologicalFormMetadata[] {
    let source = value;
    if (typeof source === 'string') {
        try {
            source = JSON.parse(source);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(source)) return [];

    return source.flatMap((item: any) => {
        const field = String(item?.field || '').trim();
        const form = String(item?.form || '').trim();
        if (!field || !form) return [];
        const tags = Array.isArray(item?.tags)
            ? item.tags.map((tag: unknown) => String(tag || '').trim()).filter(Boolean)
            : typeof item?.tags === 'string'
                ? item.tags.split(',').map((tag: string) => tag.trim()).filter(Boolean)
                : [];
        const result: MorphologicalFormMetadata = { field, form, tags: Array.from(new Set(tags)), nuance: String(item?.nuance || '').trim() };
        for (const key of ['pattern', 'vowel_set', 'linked_entry_id'] as const) {
            if (typeof item?.[key] === 'string' && item[key].trim()) result[key] = item[key].trim();
        }
        if (Array.isArray(item?.sources)) {
            const sources = item.sources.flatMap((source: any) => {
                const title = typeof source?.title === 'string' ? source.title.trim() : '';
                const url = typeof source?.url === 'string' ? source.url.trim() : '';
                const note = typeof source?.note === 'string' ? source.note.trim() : '';
                return title || url || note ? [{ title, url, ...(note ? { note } : {}) }] : [];
            });
            if (sources.length) result.sources = sources;
        }
        return [result];
    });
}

export function collectMorphologicalFormCandidates(form: Record<string, any>): MorphologicalFormCandidate[] {
    const candidates: MorphologicalFormCandidate[] = [];
    const add = (field: string, value: unknown) => {
        const surface = typeof value === 'string' ? value.trim() : '';
        if (!surface || surface === String(form.headword || '').trim()) return;
        if (!candidates.some(candidate => candidate.field === field && candidate.form === surface)) {
            candidates.push({ field, form: surface });
        }
    };

    const pluralInput = form.plural_forms
        ?? form.inflections_pl
        ?? form.plural_form
        ?? form.noun_morphology?.plural_forms
        ?? form.adjective_morphology?.plural_forms
        ?? form.adjective_morphology?.plural_form
        ?? form.adj_morphology?.plural_forms
        ?? form.adj_morphology?.plural_form
        ?? form.participle_morphology?.plural_forms
        ?? form.numeral_morphology?.plural_forms;
    normalizePluralFormRows(pluralInput, form.form_plural_pattern).forEach(row => add('plural_forms', row.form));

    const scalarFields = Object.keys(FIELD_LABELS).filter(field => !['plural_forms', 'diminutives', 'pronominal_forms'].includes(field));
    scalarFields.forEach(field => {
        const aliases = field === 'feminine_form' ? ['form_fem']
            : field === 'masculine_form' ? ['form_masc']
                : [];
        const nested = form.noun_morphology?.[field]
            ?? form.adjective_morphology?.[field]
            ?? form.adj_morphology?.[field]
            ?? form.verb_morphology?.[field]
            ?? form.participle_morphology?.[field]
            ?? form.numeral_morphology?.[field];
        const value = form[field] ?? aliases.map(alias => form[alias]).find(Boolean) ?? nested;
        add(field, value);
    });

    const diminutives = form.diminutives ?? form.noun_morphology?.diminutives ?? [];
    if (Array.isArray(diminutives)) diminutives.forEach(item => add('diminutives', item?.form ?? item));

    const pronominals = form.pronominal_forms ?? form.noun_morphology?.pronominal_forms;
    if (Array.isArray(pronominals)) pronominals.forEach(item => add('pronominal_forms', item?.form ?? item));
    else if (pronominals && typeof pronominals === 'object') Object.values(pronominals).forEach(value => add('pronominal_forms', (value as any)?.form ?? value));

    return candidates;
}

export function getMorphologicalFormLabel(field: string): string {
    return FIELD_LABELS[field] || field.replaceAll('_', ' ');
}

export function getMorphologicalFormLabelMaltese(field: string): string {
    return FIELD_LABELS_MT[field] || getMorphologicalFormLabel(field);
}

export function currentMorphologicalFormMetadata(form: Record<string, any>, value: unknown): MorphologicalFormMetadata[] {
    const candidates = new Set(collectMorphologicalFormCandidates(form).map(candidate => morphologicalFormMetadataKey(candidate.field, candidate.form)));
    return normalizeMorphologicalFormMetadata(value).filter(item => candidates.has(morphologicalFormMetadataKey(item.field, item.form)));
}
