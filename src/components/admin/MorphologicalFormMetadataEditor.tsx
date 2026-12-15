import { useState } from 'react';
import {
    collectMorphologicalFormCandidates,
    getMorphologicalFormLabel,
    getMorphologicalFormLabelMaltese,
    morphologicalFormMetadataKey,
    normalizeMorphologicalFormMetadata,
    type MorphologicalFormMetadata,
} from '@/lib/morphologicalFormMetadata';

interface MorphologicalFormMetadataEditorProps {
    form: Record<string, any>;
    value: unknown;
    onChange: (value: MorphologicalFormMetadata[]) => void;
    t: (en: string, mt: string) => string;
    labelClassName: string;
    inputClassName: string;
}

function FormSourcesEditor({ value, onChange, inputClassName, t }: {
    value: NonNullable<MorphologicalFormMetadata['sources']>;
    onChange: (sources: NonNullable<MorphologicalFormMetadata['sources']>) => void;
    inputClassName: string;
    t: (en: string, mt: string) => string;
}) {
    const [rows, setRows] = useState(value);
    const change = (next: typeof rows) => {
        setRows(next);
        onChange(next);
    };
    return <div className="space-y-2">
        <div className="text-xs font-medium">{t('Attestation sources', 'Sorsi tal-attestazzjoni')}</div>
        {rows.map((source, index) => <div key={index} className="space-y-1">
            {(['title', 'url', 'note'] as const).map(key => <input key={key}
                className={inputClassName} aria-label={key} placeholder={key}
                value={source[key] || ''}
                onChange={event => change(rows.map((row, i) => i === index ? { ...row, [key]: event.target.value } : row))}
            />)}
            <button type="button" onClick={() => change(rows.filter((_, i) => i !== index))}>{t('Remove source', 'Neħħi s-sors')}</button>
        </div>)}
        <button type="button" onClick={() => change([...rows, { title: '', url: '' }])}>{t('Add source', 'Żid sors')}</button>
    </div>;
}

export function MorphologicalFormMetadataEditor({
    form,
    value,
    onChange,
    t,
    labelClassName,
    inputClassName,
}: MorphologicalFormMetadataEditorProps) {
    const candidates = collectMorphologicalFormCandidates(form);
    if (candidates.length === 0) return null;

    const metadata = normalizeMorphologicalFormMetadata(value);
    const byKey = new Map(metadata.map(item => [morphologicalFormMetadataKey(item.field, item.form), item]));

    const update = (field: string, surface: string, patch: Partial<MorphologicalFormMetadata>) => {
        const key = morphologicalFormMetadataKey(field, surface);
        const current = byKey.get(key) || { field, form: surface, tags: [], nuance: '' };
        const nextItem = { ...current, ...patch };
        const next = metadata.filter(item => morphologicalFormMetadataKey(item.field, item.form) !== key);
        if (nextItem.tags.length > 0 || nextItem.nuance.trim() || nextItem.pattern?.trim() ||
            nextItem.vowel_set?.trim() || nextItem.linked_entry_id?.trim() || nextItem.sources?.length) next.push(nextItem);
        onChange(next);
    };

    return (
        <fieldset className="border border-border-light rounded-lg p-4 space-y-3">
            <legend className="text-xs font-semibold text-black uppercase tracking-tight px-1">
                {t('Derived-form metadata', 'Metadati tal-forom derivati')}
            </legend>
            <p className="px-1 -mt-2 text-[10px] text-black/40">
                    {t('Record metadata for each form separately.', 'Irreġistra l-metadati għal kull forma separatament.')}
            </p>
            <div className="space-y-3">
                {candidates.map(candidate => {
                    const key = morphologicalFormMetadataKey(candidate.field, candidate.form);
                    const current = byKey.get(key) || { field: candidate.field, form: candidate.form, tags: [], nuance: '' };
                    return (
                        <div key={key} className="rounded-md border border-slate-100 bg-slate-50 p-3 space-y-2">
                            <div className="text-sm font-medium text-black">
                                {t(getMorphologicalFormLabel(candidate.field), getMorphologicalFormLabelMaltese(candidate.field))}: <span className="font-serif">{candidate.form}</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {([
                                    ['pattern', t('Pattern (wazan)', 'Wiżen')],
                                    ['vowel_set', t('Vowel set', 'Sett tal-vokali')],
                                    ['linked_entry_id', t('Linked entry ID', 'ID tal-entrata marbuta')],
                                ] as const).map(([field, label]) => <div key={field}>
                                    <label className={labelClassName}>{label}</label>
                                    <input className={inputClassName} defaultValue={current[field] || ''}
                                        onBlur={event => update(candidate.field, candidate.form, { [field]: event.target.value.trim() })} />
                                </div>)}
                                <div>
                                    <label className={labelClassName}>{t('Tags (comma-separated)', 'Tags (separati b’virgola)')}</label>
                                    <input
                                        className={inputClassName}
                                        value={current.tags.join(', ')}
                                        onChange={event => update(candidate.field, candidate.form, {
                                            tags: event.target.value.split(',').map(tag => tag.trim()).filter(Boolean),
                                        })}
                                        placeholder={t('e.g. dialectal, Gozitan', 'eż. djalettali, Għawdxi')}
                                    />
                                </div>
                                <div>
                                    <label className={labelClassName}>{t('Nuance or note', 'Sfumatura jew nota')}</label>
                                    <input
                                        className={inputClassName}
                                        value={current.nuance}
                                        onChange={event => update(candidate.field, candidate.form, { nuance: event.target.value })}
                                        placeholder={t('e.g. used in Gozo', 'eż. jintuża f’Għawdex')}
                                    />
                                </div>
                            </div>
                            <FormSourcesEditor value={current.sources || []} inputClassName={inputClassName} t={t}
                                onChange={sources => update(candidate.field, candidate.form, { sources })} />
                        </div>
                    );
                })}
            </div>
        </fieldset>
    );
}
