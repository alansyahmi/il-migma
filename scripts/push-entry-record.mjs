import { buildRefinementMetadata } from './push-refinement-metadata.mjs';

export function buildPushEntryRecord(e, { entryId = e.id, pos = e.pos, gender = e.gender ?? null, sourceId = e.source_id || null } = {}) {
    // Serialize JSON fields
    const defsJson = JSON.stringify(e.definitions || []);
    const etymJson = e.etymology_chain ? JSON.stringify(e.etymology_chain) : null;
    const exJson = JSON.stringify(e.usage_examples || []);
    const usageNotesJson = e.usage_notes ? (typeof e.usage_notes === 'object' ? JSON.stringify(e.usage_notes) : String(e.usage_notes)) : null;
    const morphologicalFormMetadataJson = e.morphological_form_metadata?.length
        ? JSON.stringify(e.morphological_form_metadata)
        : null;
    const zokkMorphJson = e.zokk_morphology ? (typeof e.zokk_morphology === 'object' ? JSON.stringify(e.zokk_morphology) : String(e.zokk_morphology)) : null;
    const zokkClass = e.zokk_class || e.zokk_morphology?.class_type || e.zokk_morphology?.zokk_class || null;
    const rawZokkHybrid = e.zokk_is_hybrid !== undefined ? e.zokk_is_hybrid : e.zokk_morphology?.is_hybrid;
    const zokkIsHybrid = rawZokkHybrid === null || rawZokkHybrid === undefined ? null : (rawZokkHybrid ? 1 : 0);
    const zokkAgentiveSuffix = e.zokk_agentive_suffix || e.zokk_morphology?.agentive_suffix || e.zokk_morphology?.zokk_agentive_suffix || null;

    return {
        id: entryId,
        headword: e.headword,
        pos,
        gender,
        root_consonants: e.root_consonants || null,
        ...(Object.hasOwn(e, 'root_id') ? { root_id: e.root_id || null } : {}),
        stem: e.stem || null,
        cv_pattern: e.cv_pattern || null,
        morph_pattern: e.morph_pattern || null,
        zokk_morphology: zokkMorphJson,
        zokk_class: zokkClass,
        zokk_is_hybrid: zokkIsHybrid,
        zokk_agentive_suffix: zokkAgentiveSuffix,
        is_loanword: e.is_loanword ? 1 : 0,
        is_inflectable: e.is_inflectable !== undefined ? (e.is_inflectable ? 1 : 0) : (['verb', 'participle'].includes(e.pos) ? 1 : 0),
        source_language: e.source_language || null,
        source_id: sourceId,
        source_citation: e.source_citation || null,
        source_title: e.source_title || null,
        source_year: e.source_year ? String(e.source_year) : null,
        source_page: e.source_page || null,
        source_publisher: e.source_publisher || null,
        etymology_chain: etymJson,
        etymology_notes: e.etymology_notes || null,
        usage_notes: usageNotesJson,
        morphological_form_metadata: morphologicalFormMetadataJson,
        stem_affixes: Array.isArray(e.stem_affixes) ? JSON.stringify(e.stem_affixes) : null,
        stem_affix_review: e.stem_affix_review || null,
        refinement_metadata: JSON.stringify(buildRefinementMetadata(e)),
        definitions: defsJson,
        usage_examples: exJson,
    };
}
