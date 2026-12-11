import { Badge } from '@/components/ui/Badge';
import { useLanguage } from '@/contexts/LanguageContext';
import { currentMorphologicalFormMetadata, getMorphologicalFormLabel, getMorphologicalFormLabelMaltese } from '@/lib/morphologicalFormMetadata';
import type { Entry } from '@/types';

export function MorphologicalFormMetadata({ entry }: { entry: Entry }) {
    const { language, t } = useLanguage();
    const rows = currentMorphologicalFormMetadata(entry as Record<string, any>, entry.morphological_form_metadata);
    if (rows.length === 0) return null;

    return (
        <section className="mt-3 rounded-lg border border-border-light bg-white px-3 py-2">
            <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-black/50">
                {t('Form-specific notes', 'Noti għal forom speċifiċi')}
            </h3>
            <div className="space-y-2">
                {rows.map((row, index) => (
                    <div key={`${row.field}-${row.form}-${index}`} className="text-xs">
                        <span className="font-medium text-black">{language === 'en' ? getMorphologicalFormLabel(row.field) : getMorphologicalFormLabelMaltese(row.field)}: </span>
                        <span className="font-serif text-sm text-[#1034A6]">{row.form}</span>
                        {row.tags.length > 0 && (
                            <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">
                                {row.tags.map(tag => <Badge key={tag} variant="tag">{tag}</Badge>)}
                            </span>
                        )}
                        {row.nuance && <p className="mt-1 text-black/60">{row.nuance}</p>}
                    </div>
                ))}
            </div>
        </section>
    );
}
