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
        if (nextItem.tags.length > 0 || nextItem.nuance.trim()) next.push(nextItem);
        onChange(next);
    };

    return (
        <fieldset className="border border-border-light rounded-lg p-4 space-y-3">
            <legend className="text-xs font-semibold text-black uppercase tracking-tight px-1">
                {t('Derived-form nuance and tags', 'Sfumaturi u tags tal-forom derivati')}
            </legend>
            <p className="px-1 -mt-2 text-[10px] text-black/40">
                {t('Attach tags or a note to each derived form. These apply to the form only, not the whole entry.', 'Waħħal tags jew nota ma’ kull forma derivata. Dawn japplikaw għall-forma biss, mhux għall-entrata kollha.')}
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
                        </div>
                    );
                })}
            </div>
        </fieldset>
    );
}
