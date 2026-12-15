import { generateNumeralForms, type NumeralAutoForms } from './maltesePhonology.ts';
import { stripTheoreticalPrefix } from './theoreticalForms.ts';
import { executeSqlStatementsBestEffort } from './dbBatch.ts';

// Numeral morphology logic
export interface NumeralDerivedFieldState {
    numeral_type?: string;
    form_attributive_short?: string;
    form_attributive_long?: string;
    form_attributive_short_pattern?: string;
}

export type NumeralSurfaceMarker = 'plain' | 'theoretical' | 'auto_generated';

export interface NumeralSurfaceValue {
    value: string;
    marker: NumeralSurfaceMarker;
    entryId?: string;
    pattern?: string | null;
}

export interface NumeralDisplayForms {
    ordinal: NumeralSurfaceValue[];
    adverbial: NumeralSurfaceValue[];
    fractional: NumeralSurfaceValue[];
    multiplier: NumeralSurfaceValue[];
    distributive: NumeralSurfaceValue[];
    attributive_short: NumeralSurfaceValue[];
    attributive_long: NumeralSurfaceValue[];
}

export interface NumeralMorphologyDisplayForms extends NumeralDisplayForms {
    cardinal: NumeralSurfaceValue[];
}

export type NumeralRole =
    | 'cardinal'
    | 'attributive_short'
    | 'attributive_long'
    | 'ordinal'
    | 'adverbial'
    | 'fractional'
    | 'multiplier'
    | 'distributive';

export const NUMERAL_ROLE_META: Record<NumeralRole, {
    label: string;
    displayKey: keyof NumeralMorphologyDisplayForms;
    dbField?: string;
    patternField?: string;
}> = {
    cardinal: { label: 'Cardinal', displayKey: 'cardinal' },
    attributive_short: {
        label: 'Attributive Short',
        displayKey: 'attributive_short',
        dbField: 'form_attributive_short',
        patternField: 'form_attributive_short_pattern',
    },
    attributive_long: {
        label: 'Attributive Long',
        displayKey: 'attributive_long',
        dbField: 'form_attributive_long',
    },
    ordinal: { label: 'Ordinal', displayKey: 'ordinal', dbField: 'ordinal_form' },
    adverbial: { label: 'Adverbial', displayKey: 'adverbial', dbField: 'adverbial_form' },
    fractional: { label: 'Fractional', displayKey: 'fractional', dbField: 'fractional_form' },
    multiplier: { label: 'Multiplier', displayKey: 'multiplier', dbField: 'multiplier_form' },
    distributive: { label: 'Distributive', displayKey: 'distributive', dbField: 'distributive_form' },
};

export const NUMERAL_ROLE_ORDER: NumeralRole[] = [
    'cardinal',
    'attributive_short',
    'attributive_long',
    'ordinal',
    'adverbial',
    'fractional',
    'multiplier',
    'distributive',
];

type LinkedNumeralEntry = {
    id?: string;
    headword?: string | null;
    pos?: string | null;
    numeral_type?: string | null;
    num_type?: string | null;
    relationship_source?: string | null;
    root_consonants?: string | null;
    cv_pattern?: string | null;
    pattern?: string | null;
    form_attributive_short_pattern?: string | null;
    form_plural_pattern?: string | null;
    morph_pattern?: string | null;
    form_masc_pattern?: string | null;
    form_fem_pattern?: string | null;
    numeral_morphology?: {
        numeral_type?: string | null;
        form_attributive_short_pattern?: string | null;
        form_plural_pattern?: string | null;
        morph_pattern?: string | null;
        pattern?: string | null;
        related_entries?: unknown[] | null;
    } | null;
    related_entries?: unknown[] | null;
    root_pattern_form?: {
        pattern?: {
            cv_notation?: string | null;
        } | null;
    } | null;
};

type CanonicalNumeralOverrides = {
    auto?: Partial<NumeralAutoForms>;
    display?: Partial<Record<keyof NumeralDisplayForms, string[]>>;
};

const NUMERAL_RELATED_HEADWORDS: Record<string, string[]> = {
    wieħed: ['ewwel', 'waħda'],
    waħda: ['wieħed', 'ewwel'],
    ewwel: ['wieħed', 'waħda'],
    tnejn: ['tieni', 'nofs', 'żewġ', 'doppju', 'mtenna'],
    tieni: ['tnejn', 'nofs', 'żewġ', 'doppju', 'mtenna'],
    nofs: ['tnejn', 'tieni', 'żewġ', 'doppju', 'mtenna'],
    żewġ: ['tnejn', 'tieni', 'nofs', 'doppju', 'mtenna'],
    doppju: ['tnejn', 'tieni', 'nofs', 'żewġ', 'mtenna'],
    mtenna: ['tnejn', 'tieni', 'nofs', 'żewġ', 'doppju'],
    tlieta: ['tliet', 'tielet', 'terz', 'triplu', 'mtellet'],
    tliet: ['tlieta', 'tielet', 'terz', 'triplu', 'mtellet'],
    tielet: ['tlieta', 'tliet', 'terz', 'triplu', 'mtellet'],
    terz: ['tlieta', 'tliet', 'tielet', 'triplu', 'mtellet'],
    triplu: ['tlieta', 'tliet', 'tielet', 'terz', 'mtellet'],
    mtellet: ['tlieta', 'tliet', 'tielet', 'terz', 'triplu'],
    erbgħa: ["erba'", "raba'", 'kwart', "robu'", 'kwadruplu', "mrabba'", 'rbiegħ'],
    "erba'": ['erbgħa', "raba'", 'kwart', "robu'", 'kwadruplu', "mrabba'", 'rbiegħ'],
    "raba'": ['erbgħa', "erba'", 'kwart', "robu'", 'kwadruplu', "mrabba'", 'rbiegħ'],
    kwart: ['erbgħa', "erba'", "raba'", "robu'", 'kwadruplu', "mrabba'", 'rbiegħ'],
    "robu'": ['erbgħa', "erba'", "raba'", 'kwart', 'kwadruplu', "mrabba'", 'rbiegħ'],
    kwadruplu: ['erbgħa', "erba'", "raba'", 'kwart', "robu'", "mrabba'", 'rbiegħ'],
    "mrabba'": ['erbgħa', "erba'", "raba'", 'kwart', "robu'", 'kwadruplu', 'rbiegħ'],
    rbiegħ: ['erbgħa', "erba'", "raba'", 'kwart', "robu'", 'kwadruplu', "mrabba'"],
    ħamsa: ['ħames', 'kwint', 'kwintuplu'],
    ħames: ['ħamsa', 'kwint', 'kwintuplu'],
    kwint: ['ħamsa', 'ħames', 'kwintuplu'],
    kwintuplu: ['ħamsa', 'ħames', 'kwint'],
    sitta: ['sitt', 'sest', 'sestuplu', 'stiet'],
    sitt: ['sitta', 'sest', 'sestuplu', 'stiet'],
    sest: ['sitta', 'sitt', 'sestuplu', 'stiet'],
    sestuplu: ['sitta', 'sitt', 'sest', 'stiet'],
    stiet: ['sitta', 'sitt', 'sest', 'sestuplu'],
    sebgħa: ["seba'", 'sebat', 'settimu', 'settuplu'],
    "seba'": ['sebgħa', 'sebat', 'settimu', 'settuplu'],
    sebat: ['sebgħa', "seba'", 'settimu', 'settuplu'],
    settimu: ['sebgħa', "seba'", 'sebat', 'settuplu'],
    settuplu: ['sebgħa', "seba'", 'sebat', 'settimu'],
    tmienja: ['tmien', 'tomon', 'ottav', 'ottuplu', 'tmint', 'tmjen'],
    tmien: ['tmienja', 'tomon', 'ottav', 'ottuplu', 'tmint', 'tmjen'],
    tomon: ['tmienja', 'tmien', 'ottav', 'ottuplu', 'tmint', 'tmjen'],
    ottav: ['tmienja', 'tmien', 'tomon', 'ottuplu', 'tmint', 'tmjen'],
    ottuplu: ['tmienja', 'tmien', 'tomon', 'ottav', 'tmint', 'tmjen'],
    disgħa: ["disa'", 'disat', 'nonu', 'nonuplu'],
    "disa'": ['disgħa', 'disat', 'nonu', 'nonuplu'],
    disat: ['disgħa', "disa'", 'nonu', 'nonuplu'],
    nonu: ['disgħa', "disa'", 'disat', 'nonuplu'],
    nonuplu: ['disgħa', "disa'", 'disat', 'nonu'],
    għaxra: ['għaxar', 'għaxart', 'deċmu', 'deċuplu'],
    għaxar: ['għaxra', 'għaxart', 'deċmu', 'deċuplu'],
    għaxart: ['għaxra', 'għaxar', 'deċmu', 'deċuplu'],
    deċmu: ['għaxra', 'għaxar', 'għaxart', 'deċuplu'],
    deċuplu: ['għaxra', 'għaxar', 'għaxart', 'deċmu'],
};

const NUMERAL_DISPLAY_FORMS: Record<string, Partial<Record<keyof NumeralDisplayForms, string[]>>> = {
    wieħed: {
        ordinal: ['ewwel'],
        adverbial: ['darba'],
        fractional: [],
        multiplier: ['uniku', 'fard', 'mwaħħad'],
        distributive: ['wieħed wieħed', '*uħied', 'uħud'],
    },
    tnejn: {
        ordinal: ['tieni'],
        adverbial: ['darbtejn'],
        fractional: ['nofs'],
        multiplier: ['doppju', 'mtenna'],
        distributive: ['tnejn tnejn'],
        attributive_short: ['żewġ'],
        attributive_long: ['żewġt'],
    },
    tlieta: {
        ordinal: ['tielet'],
        adverbial: ['tliet darbiet'],
        fractional: ['terz', '*tolt'],
        multiplier: ['triplu', '*tlieti', 'mtellet'],
        distributive: ['tlieta tlieta', '*tliet'],
        attributive_short: ['tliet'],
        attributive_long: ['tlitt'],
    },
    erbgħa: {
        ordinal: ["raba'"],
        adverbial: ["erba' darbiet"],
        fractional: ['kwart', "robu'"],
        multiplier: ['kwadruplu', '*rbiegħi', "mrabba'"],
        distributive: ["erbgħa erbgħa", 'rbiegħ'],
        attributive_short: ["erba'"],
        attributive_long: ['erbat'],
    },
    ħamsa: {
        ordinal: ['ħames'],
        adverbial: ['ħames darbiet'],
        fractional: ['*ħoms', 'kwint'],
        multiplier: ['kwintuplu', '*ħmies', '*mħammes'],
        distributive: ['ħamsa ħamsa', '*ħmies'],
        attributive_short: ['ħames'],
        attributive_long: ['ħamest'],
    },
    sitta: {
        ordinal: ['sitt'],
        adverbial: ['sitt darbiet'],
        fractional: ['*sott', 'sest'],
        multiplier: ['sestuplu', '*msettet'],
        distributive: ['sitta sitta', '*stiet'],
        attributive_short: ['sitt'],
        attributive_long: ['sitt'],
    },
    sebgħa: {
        ordinal: ["seba'"],
        adverbial: ["seba' darbiet"],
        fractional: ["*sobu'", 'settimu'],
        multiplier: ['settuplu', "*msabba'"],
        distributive: ["sebgħa sebgħa", '*sbiegħ'],
        attributive_short: ["seba'"],
        attributive_long: ['sebat'],
    },
    tmienja: {
        ordinal: ['tmien'],
        adverbial: ['tmien darbiet'],
        fractional: ['tomon', 'ottav'],
        multiplier: ['ottuplu', '*tmieni', '*mtemmen'],
        distributive: ['tmienja tmienja', 'tmien'],
        attributive_short: ['tmien'],
        attributive_long: ['tmint'],
    },
    disgħa: {
        ordinal: ["disa'"],
        adverbial: ["disa' darbiet"],
        fractional: ["*dosu'", 'nonu'],
        multiplier: ['nonuplu', "*mdissa'"],
        distributive: ["disgħa disgħa", '*dsiegħ'],
        attributive_short: ["disa'"],
        attributive_long: ['disat'],
    },
    għaxra: {
        ordinal: ['għaxar'],
        adverbial: ['għaxar darbiet'],
        fractional: ['*għoxor', 'deċmu'],
        multiplier: ['deċuplu', 'għexieri', '*mgħaxxer'],
        distributive: ['għaxra għaxra', 'għexier'],
        attributive_short: ['għaxar'],
        attributive_long: ['għaxart'],
    },
    għoxrin: {
        ordinal: ['l-għoxrin'],
        adverbial: ['għoxrin darba'],
        fractional: ['għoxrin', 'parti minn għoxrin'],
        multiplier: ['għoxrin darba daqs'],
        distributive: ['għoxrin għoxrin'],
        attributive_short: ['għoxrin'],
        attributive_long: ['għoxrin'],
    },
    mitt: {
        ordinal: ['il-mitt'],
        adverbial: ['mitt darba'],
        fractional: ['ċenteżmu', 'parti minn mija'],
        multiplier: ['mitt darba daqs', 'ċentuplu'],
        distributive: ['mitt mitt', 'mija mija'],
        attributive_short: ['mitt'],
        attributive_long: ['mitt'],
    },
    mija: {
        ordinal: ['il-mitt'],
        adverbial: ['mitt darba'],
        fractional: ['ċenteżmu', 'parti minn mija'],
        multiplier: ['mitt darba daqs', 'ċentuplu'],
        distributive: ['mija mija', 'mitt mitt'],
        attributive_short: ['mitt'],
        attributive_long: ['mitt'],
    },
    elf: {
        ordinal: ['l-elf'],
        adverbial: ['elf darba'],
        fractional: ['parti minn elf', 'millil'],
        multiplier: ['elf darba daqs'],
        distributive: ['elf elf'],
        attributive_short: ['elf'],
        attributive_long: ['elf'],
    },
    miljun: {
        ordinal: ['il-miljun'],
        adverbial: ['miljun darba'],
        fractional: ['parti minn miljun', 'miljuneżmu'],
        multiplier: ['miljun darba daqs'],
        distributive: ['miljun miljun'],
        attributive_short: ['miljun'],
        attributive_long: ['miljun'],
    },
    ewwel: {
        ordinal: ['ewwel'],
        adverbial: ['l-ewwel'],
        fractional: [],
        multiplier: ['uniku'],
        distributive: ['wieħed wieħed'],
        attributive_short: ['ewwel'],
        attributive_long: ['ewwel'],
    },
    tieni: {
        ordinal: ['tieni'],
        adverbial: ['it-tieni', 'darbtejn'],
        fractional: ['nofs'],
        multiplier: ['doppju'],
        distributive: ['tnejn tnejn'],
        attributive_short: ['tieni'],
        attributive_long: ['tieni'],
    },
    tielet: {
        ordinal: ['tielet'],
        adverbial: ['it-tielet', 'tliet darbiet'],
        fractional: ['terz'],
        multiplier: ['triplu'],
        distributive: ['tlieta tlieta'],
        attributive_short: ['tielet'],
        attributive_long: ['tielet'],
    },
    nofs: {
        ordinal: ['tieni'],
        adverbial: ['bin-nofs'],
        fractional: ['nofs'],
        multiplier: [],
        distributive: ['nofs nofs'],
        attributive_short: ['nofs'],
        attributive_long: ['nofs'],
    },
};

const NUMERAL_CANONICAL_OVERRIDES: Record<string, CanonicalNumeralOverrides> = {
    wieħed: {
        auto: {
            ordinal: 'ewwel',
            adverbial: 'darba',
            multiplier_form1: 'uniku',
            multiplier_form2: 'fard',
            distributive: 'wieħed wieħed',
        },
        display: {
            ordinal: ['ewwel'],
            adverbial: ['darba'],
            fractional: [],
            multiplier: ['uniku', 'fard', 'mwaħħad'],
            distributive: ['wieħed wieħed', '*uħied', 'uħud'],
        },
    },
    tnejn: {
        auto: {
            ordinal: 'tieni',
            adverbial: 'darbtejn',
            fractional_semitic: 'nofs',
            multiplier_form1: 'doppju',
            distributive: 'tnejn tnejn',
            attributive_short: 'żewġ',
            attributive_long: 'żewġt',
        },
        display: {
            ordinal: ['tieni'],
            adverbial: ['darbtejn'],
            fractional: ['nofs'],
            multiplier: ['doppju', 'mtenna'],
            distributive: ['tnejn tnejn'],
            attributive_short: ['żewġ'],
            attributive_long: ['żewġt'],
        },
    },
    tlieta: {
        auto: {
            ordinal: 'tielet',
            adverbial: 'tliet darbiet',
            fractional_semitic: 'terz',
            multiplier_form1: 'triplu',
            multiplier_form2: 'mtellet',
            distributive: 'tlieta tlieta',
            attributive_short: 'tliet',
            attributive_long: 'tlitt',
        },
        display: {
            ordinal: ['tielet'],
            adverbial: ['tliet darbiet'],
            fractional: ['terz', '*tolt'],
            multiplier: ['triplu', '*tlieti', 'mtellet'],
            distributive: ['tlieta tlieta', '*tliet'],
            attributive_short: ['tliet'],
            attributive_long: ['tlitt'],
        },
    },
    erbgħa: {
        auto: {
            ordinal: "raba'",
            adverbial: "erba' darbiet",
            fractional_semitic: 'kwart',
            multiplier_form1: 'kwadruplu',
            multiplier_form2: '*rbiegħi',
            distributive: "erbgħa erbgħa",
            attributive_short: "erba'",
            attributive_long: 'erbat',
        },
        display: {
            ordinal: ["raba'"],
            adverbial: ["erba' darbiet"],
            fractional: ['kwart', "robu'"],
            multiplier: ['kwadruplu', '*rbiegħi', "mrabba'"],
            distributive: ["erbgħa erbgħa", 'rbiegħ'],
            attributive_short: ["erba'"],
            attributive_long: ['erbat'],
        },
    },
    ħamsa: {
        auto: {
            ordinal: 'ħames',
            adverbial: 'ħames darbiet',
            fractional_semitic: '*ħoms',
            multiplier_form1: 'kwintuplu',
            multiplier_form2: '*ħmies',
            distributive: 'ħamsa ħamsa',
            attributive_short: 'ħames',
            attributive_long: 'ħamest',
        },
        display: {
            ordinal: ['ħames'],
            adverbial: ['ħames darbiet'],
            fractional: ['*ħoms', 'kwint'],
            multiplier: ['kwintuplu', '*ħmies', '*mħammes'],
            distributive: ['ħamsa ħamsa', '*ħmies'],
            attributive_short: ['ħames'],
            attributive_long: ['ħamest'],
        },
    },
    sitta: {
        auto: {
            ordinal: 'sitt',
            adverbial: 'sitt darbiet',
            fractional_semitic: '*sott',
            multiplier_form1: 'sestuplu',
            multiplier_form2: '*msettet',
            distributive: 'sitta sitta',
            attributive_short: 'sitt',
            attributive_long: 'sitt',
        },
        display: {
            ordinal: ['sitt'],
            adverbial: ['sitt darbiet'],
            fractional: ['*sott', 'sest'],
            multiplier: ['sestuplu', '*msettet'],
            distributive: ['sitta sitta', '*stiet'],
            attributive_short: ['sitt'],
            attributive_long: ['sitt'],
        },
    },
    sebgħa: {
        auto: {
            ordinal: "seba'",
            adverbial: "seba' darbiet",
            fractional_semitic: "*sobu'",
            multiplier_form1: 'settuplu',
            multiplier_form2: "*msabba'",
            distributive: "sebgħa sebgħa",
            attributive_short: "seba'",
            attributive_long: 'sebat',
        },
        display: {
            ordinal: ["seba'"],
            adverbial: ["seba' darbiet"],
            fractional: ["*sobu'", 'settimu'],
            multiplier: ['settuplu', "*msabba'"],
            distributive: ["sebgħa sebgħa", '*sbiegħ'],
            attributive_short: ["seba'"],
            attributive_long: ['sebat'],
        },
    },
    tmienja: {
        auto: {
            ordinal: 'tmien',
            adverbial: 'tmien darbiet',
            fractional_semitic: 'tomon',
            multiplier_form1: 'ottuplu',
            multiplier_form2: '*tmieni',
            distributive: 'tmienja tmienja',
            attributive_short: 'tmien',
            attributive_long: 'tmint',
        },
        display: {
            ordinal: ['tmien'],
            adverbial: ['tmien darbiet'],
            fractional: ['tomon', 'ottav'],
            multiplier: ['ottuplu', '*tmieni', '*mtemmen'],
            distributive: ['tmienja tmienja', 'tmien'],
            attributive_short: ['tmien'],
            attributive_long: ['tmint'],
        },
    },
    disgħa: {
        auto: {
            ordinal: "disa'",
            adverbial: "disa' darbiet",
            fractional_semitic: "*dosu'",
            multiplier_form1: 'nonuplu',
            multiplier_form2: "*mdissa'",
            distributive: "disgħa disgħa",
            attributive_short: "disa'",
            attributive_long: 'disat',
        },
        display: {
            ordinal: ["disa'"],
            adverbial: ["disa' darbiet"],
            fractional: ["*dosu'", 'nonu'],
            multiplier: ['nonuplu', "*mdissa'"],
            distributive: ["disgħa disgħa", '*dsiegħ'],
            attributive_short: ["disa'"],
            attributive_long: ['disat'],
        },
    },
    għaxra: {
        auto: {
            ordinal: 'għaxar',
            adverbial: 'għaxar darbiet',
            fractional_semitic: '*għoxor',
            multiplier_form1: 'deċuplu',
            multiplier_form2: 'għexieri',
            distributive: 'għaxra għaxra',
            attributive_short: 'għaxar',
            attributive_long: 'għaxart',
        },
        display: {
            ordinal: ['għaxar'],
            adverbial: ['għaxar darbiet'],
            fractional: ['*għoxor', 'deċmu'],
            multiplier: ['deċuplu', 'għexieri', '*mgħaxxer'],
            distributive: ['għaxra għaxra', 'għexier'],
            attributive_short: ['għaxar'],
            attributive_long: ['għaxart'],
        },
    },
    għoxrin: {
        auto: {
            ordinal: 'l-għoxrin',
            adverbial: 'għoxrin darba',
            fractional_semitic: 'għoxrin',
            multiplier_form1: 'għoxrin darba daqs',
            distributive: 'għoxrin għoxrin',
            attributive_short: 'għoxrin',
            attributive_long: 'għoxrin',
        },
        display: {
            ordinal: ['l-għoxrin'],
            adverbial: ['għoxrin darba'],
            fractional: ['għoxrin', 'parti minn għoxrin'],
            multiplier: ['għoxrin darba daqs'],
            distributive: ['għoxrin għoxrin'],
            attributive_short: ['għoxrin'],
            attributive_long: ['għoxrin'],
        },
    },
    mitt: {
        auto: {
            ordinal: 'il-mitt',
            adverbial: 'mitt darba',
            fractional_semitic: 'ċenteżmu',
            multiplier_form1: 'mitt darba daqs',
            multiplier_form2: 'ċentuplu',
            distributive: 'mitt mitt',
            attributive_short: 'mitt',
            attributive_long: 'mitt',
        },
        display: {
            ordinal: ['il-mitt'],
            adverbial: ['mitt darba'],
            fractional: ['ċenteżmu', 'parti minn mija'],
            multiplier: ['mitt darba daqs', 'ċentuplu'],
            distributive: ['mitt mitt', 'mija mija'],
            attributive_short: ['mitt'],
            attributive_long: ['mitt'],
        },
    },
    mija: {
        auto: {
            ordinal: 'il-mitt',
            adverbial: 'mitt darba',
            fractional_semitic: 'ċenteżmu',
            multiplier_form1: 'mitt darba daqs',
            multiplier_form2: 'ċentuplu',
            distributive: 'mija mija',
            attributive_short: 'mitt',
            attributive_long: 'mitt',
        },
        display: {
            ordinal: ['il-mitt'],
            adverbial: ['mitt darba'],
            fractional: ['ċenteżmu', 'parti minn mija'],
            multiplier: ['mitt darba daqs', 'ċentuplu'],
            distributive: ['mija mija', 'mitt mitt'],
            attributive_short: ['mitt'],
            attributive_long: ['mitt'],
        },
    },
    elf: {
        auto: {
            ordinal: 'l-elf',
            adverbial: 'elf darba',
            fractional_semitic: 'parti minn elf',
            multiplier_form1: 'elf darba daqs',
            distributive: 'elf elf',
            attributive_short: 'elf',
            attributive_long: 'elf',
        },
        display: {
            ordinal: ['l-elf'],
            adverbial: ['elf darba'],
            fractional: ['parti minn elf', 'millil'],
            multiplier: ['elf darba daqs'],
            distributive: ['elf elf'],
            attributive_short: ['elf'],
            attributive_long: ['elf'],
        },
    },
    miljun: {
        auto: {
            ordinal: 'il-miljun',
            adverbial: 'miljun darba',
            fractional_semitic: 'parti minn miljun',
            multiplier_form1: 'miljun darba daqs',
            distributive: 'miljun miljun',
            attributive_short: 'miljun',
            attributive_long: 'miljun',
        },
        display: {
            ordinal: ['il-miljun'],
            adverbial: ['miljun darba'],
            fractional: ['parti minn miljun', 'miljuneżmu'],
            multiplier: ['miljun darba daqs'],
            distributive: ['miljun miljun'],
            attributive_short: ['miljun'],
            attributive_long: ['miljun'],
        },
    },
    ewwel: {
        auto: {
            ordinal: 'ewwel',
            adverbial: 'l-ewwel',
            multiplier_form1: 'uniku',
            distributive: 'wieħed wieħed',
            attributive_short: 'ewwel',
            attributive_long: 'ewwel',
        },
        display: {
            ordinal: ['ewwel'],
            adverbial: ['l-ewwel'],
            fractional: [],
            multiplier: ['uniku'],
            distributive: ['wieħed wieħed'],
            attributive_short: ['ewwel'],
            attributive_long: ['ewwel'],
        },
    },
    tieni: {
        auto: {
            ordinal: 'tieni',
            adverbial: 'it-tieni',
            fractional_semitic: 'nofs',
            multiplier_form1: 'doppju',
            distributive: 'tnejn tnejn',
            attributive_short: 'tieni',
            attributive_long: 'tieni',
        },
        display: {
            ordinal: ['tieni'],
            adverbial: ['it-tieni', 'darbtejn'],
            fractional: ['nofs'],
            multiplier: ['doppju'],
            distributive: ['tnejn tnejn'],
            attributive_short: ['tieni'],
            attributive_long: ['tieni'],
        },
    },
    tielet: {
        auto: {
            ordinal: 'tielet',
            adverbial: 'it-tielet',
            fractional_semitic: 'terz',
            multiplier_form1: 'triplu',
            distributive: 'tlieta tlieta',
            attributive_short: 'tielet',
            attributive_long: 'tielet',
        },
        display: {
            ordinal: ['tielet'],
            adverbial: ['it-tielet', 'tliet darbiet'],
            fractional: ['terz'],
            multiplier: ['triplu'],
            distributive: ['tlieta tlieta'],
            attributive_short: ['tielet'],
            attributive_long: ['tielet'],
        },
    },
    nofs: {
        auto: {
            ordinal: 'tieni',
            adverbial: 'bin-nofs',
            fractional_semitic: 'nofs',
            distributive: 'nofs nofs',
            attributive_short: 'nofs',
            attributive_long: 'nofs',
        },
        display: {
            ordinal: ['tieni'],
            adverbial: ['bin-nofs'],
            fractional: ['nofs'],
            multiplier: [],
            distributive: ['nofs nofs'],
            attributive_short: ['nofs'],
            attributive_long: ['nofs'],
        },
    },
};

const SUPPLETIVE_NUMERAL_FAMILY_ALIASES: Record<string, string> = {
    ewwel: 'wieħed',
    waħda: 'wieħed',
    tieni: 'tnejn',
    nofs: 'tnejn',
    żewġ: 'tnejn',
    doppju: 'tnejn',
    mtenna: 'tnejn',
    tliet: 'tlieta',
    tielet: 'tlieta',
    terz: 'tlieta',
    triplu: 'tlieta',
    mtellet: 'tlieta',
    "erba'": 'erbgħa',
    "raba'": 'erbgħa',
    kwart: 'erbgħa',
    "robu'": 'erbgħa',
    kwadruplu: 'erbgħa',
    "mrabba'": 'erbgħa',
    rbiegħ: 'erbgħa',
    ħames: 'ħamsa',
    kwint: 'ħamsa',
    kwintuplu: 'ħamsa',
    sitt: 'sitta',
    sest: 'sitta',
    sestuplu: 'sitta',
    stiet: 'sitta',
    "seba'": 'sebgħa',
    sebat: 'sebgħa',
    settimu: 'sebgħa',
    settuplu: 'sebgħa',
    tmien: 'tmienja',
    tmint: 'tmienja',
    tomon: 'tmienja',
    ottav: 'tmienja',
    ottuplu: 'tmienja',
    "disa'": 'disgħa',
    disat: 'disgħa',
    nonu: 'disgħa',
    nonuplu: 'disgħa',
    għaxar: 'għaxra',
    għaxart: 'għaxra',
    deċmu: 'għaxra',
    deċuplu: 'għaxra',
};

const NUMERAL_MASC_SHORT_ATTRIBUTIVE_EXCEPTIONS = new Set([
    'wieħed',
    'ewwel',
    'tieni',
    'it-tnejn',
    "it-tnejn",
    'it-tieni',
]);

export function shouldSuppressNumeralAttributiveForms(headword: string): boolean {
    const normalizedHeadword = normalizeNumeralLookupKey(headword);
    return !!normalizedHeadword && NUMERAL_MASC_SHORT_ATTRIBUTIVE_EXCEPTIONS.has(normalizedHeadword);
}

export function buildNumeralAutoForms(headword: string, rootConsonants: string): NumeralAutoForms {
    const forms = generateNumeralForms(headword, rootConsonants);
    const override = NUMERAL_CANONICAL_OVERRIDES[normalizeNumeralLookupKey(headword)];
    if (override?.auto) {
        Object.assign(forms, override.auto);
    }
    if (shouldSuppressNumeralAttributiveForms(headword)) {
        (forms as any).attributive_short = null;
        (forms as any).attributive_long = null;
    }
    return forms;
}

export function getNumeralShortAttributiveRowLabel(): string {
    return 'Short-Attributive';
}

export function shouldCombineMasculineAndShortAttributive(headword: string): boolean {
    return !shouldSuppressNumeralAttributiveForms(headword);
}

export function getNumeralRelatedHeadwords(headword: string): string[] {
    const normalizedHeadword = normalizeNumeralLookupKey(headword);
    if (!normalizedHeadword) return [];

    return Array.from(new Set([
        normalizedHeadword,
        ...(NUMERAL_RELATED_HEADWORDS[normalizedHeadword] || []),
    ].map(normalizeNumeralLookupKey).filter(Boolean)));
}

export function normalizeNumeralLookupKey(value: string): string {
    return String(value || '')
        .trim()
        .toLowerCase()
        .normalize('NFC')
        .replace(/[’‘`´ˈ]/g, "'");
}

function normalizePatternValue(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed || null;
}

function extractLinkedEntryPattern(entry: LinkedNumeralEntry): string | null {
    const rootPattern = entry.root_pattern_form?.pattern;
    if (rootPattern && typeof rootPattern === 'object') {
        const patternValue = normalizePatternValue(rootPattern.cv_notation);
        if (patternValue) return patternValue;
    }

    return (
        normalizePatternValue(entry.cv_pattern)
        || normalizePatternValue(entry.pattern)
        || normalizePatternValue(entry.form_attributive_short_pattern)
        || normalizePatternValue(entry.form_plural_pattern)
        || normalizePatternValue(entry.morph_pattern)
        || normalizePatternValue(entry.numeral_morphology?.form_attributive_short_pattern)
        || normalizePatternValue(entry.numeral_morphology?.form_plural_pattern)
        || normalizePatternValue(entry.numeral_morphology?.morph_pattern)
        || normalizePatternValue(entry.numeral_morphology?.pattern)
    );
}

export const ROMANCE_NUMERAL_STEMS: Record<string, string> = {
    // Multipliers (-uplu / -plu is an affix)
    triplu: 'tri',
    tripla: 'tri',
    tripli: 'tri',
    kwadruplu: 'kwadr',
    kwadrupla: 'kwadr',
    kwadrupli: 'kwadr',
    kwintuplu: 'kwint',
    kwintupla: 'kwint',
    kwintupli: 'kwint',
    sestuplu: 'sest',
    sestupla: 'sest',
    sestupli: 'sest',
    settuplu: 'sett',
    settupla: 'sett',
    settupli: 'sett',
    ottuplu: 'ott',
    ottupla: 'ott',
    ottupli: 'ott',
    nonuplu: 'non',
    nonupla: 'non',
    nonupli: 'non',
    deċuplu: 'deċ',
    deċupla: 'deċ',
    deċupli: 'deċ',
    ċentuplu: 'ċent',
    ċentupla: 'ċent',
    ċentupli: 'ċent',
    doppju: 'doppj',
    doppja: 'doppj',
    doppji: 'doppj',
    uniku: 'unik',
    unika: 'unik',
    uniċi: 'unik',

    // Ordinals & Fractionals
    prim: 'prim',
    prima: 'prim',
    primi: 'prim',
    sekond: 'sekond',
    sekonda: 'sekond',
    sekondi: 'sekond',
    terz: 'terz',
    terza: 'terz',
    terzi: 'terz',
    kwart: 'kwart',
    kwarta: 'kwart',
    kwarti: 'kwart',
    kwint: 'kwint',
    kwinta: 'kwint',
    kwinti: 'kwint',
    sest: 'sest',
    sesta: 'sest',
    sesti: 'sest',
    settimu: 'sett',
    settima: 'sett',
    settimi: 'sett',
    ottav: 'ott',
    ottava: 'ott',
    ottavi: 'ott',
    nonu: 'non',
    nona: 'non',
    noni: 'non',
    deċmu: 'deċ',
    deċma: 'deċ',
    deċmi: 'deċ',
    ċenteżmu: 'ċent',
    ċenteżmi: 'ċent',

    // Large numbers & Zero
    miljun: 'miljun',
    miljuni: 'miljun',
    biljun: 'biljun',
    biljuni: 'biljun',
    triljun: 'triljun',
    triljuni: 'triljun',
    żero: 'żer',
    żeri: 'żer',
};

export function isRomanceNumeral(entryOrHeadword: any, extra?: any): boolean {
    if (!entryOrHeadword) return false;
    if (typeof entryOrHeadword === 'string') {
        const norm = normalizeNumeralLookupKey(stripTheoreticalPrefix(entryOrHeadword));
        if (ROMANCE_NUMERAL_STEMS[norm]) return true;
        if (extra && typeof extra === 'object') {
            if (extra.is_loanword === 1 || extra.is_loanword === true) return true;
            const src = String(extra.source_language || '').toLowerCase();
            if (src.includes('sicil') || src.includes('ital') || src.includes('roman') || src.includes('latin')) return true;
        }
        return false;
    }
    const headwordNorm = normalizeNumeralLookupKey(stripTheoreticalPrefix(entryOrHeadword.headword || entryOrHeadword.lemma || ''));
    if (ROMANCE_NUMERAL_STEMS[headwordNorm]) return true;
    if (entryOrHeadword.is_loanword === 1 || entryOrHeadword.is_loanword === true) return true;
    const sourceLang = String(entryOrHeadword.source_language || '').toLowerCase();
    if (sourceLang.includes('sicil') || sourceLang.includes('ital') || sourceLang.includes('roman') || sourceLang.includes('latin')) {
        return true;
    }
    return false;
}

export function getRomanceNumeralStem(entryOrHeadword: any): string {
    if (!entryOrHeadword) return '';
    if (typeof entryOrHeadword === 'object' && entryOrHeadword !== null) {
        const directStem = entryOrHeadword.stem || entryOrHeadword.zokk_morphology?.stem_string || entryOrHeadword.numeral_morphology?.stem;
        if (directStem) return String(directStem).replace(/^-+|-+$/g, '').trim();
    }
    const headword = typeof entryOrHeadword === 'string'
        ? entryOrHeadword
        : String(entryOrHeadword.headword || entryOrHeadword.lemma || '');
    const norm = normalizeNumeralLookupKey(stripTheoreticalPrefix(headword));
    if (ROMANCE_NUMERAL_STEMS[norm]) {
        return ROMANCE_NUMERAL_STEMS[norm];
    }
    return norm.replace(/[uai]$/i, '');
}

const DISTRIBUTIVE_12IE3_FORMS = new Set([
    'uħied',
    'tliet',
    'rbiegħ',
    'ħmies',
    'stiet',
    'sbiegħ',
    'tmien',
    'dsiegħ',
    'għexier',
    'għxier',
]);

const MULTIPLIER_12IE3I_FORMS = new Set([
    'tlieti',
    'rbiegħi',
    'ħmiesi',
    'stieti',
    'sbiegħi',
    'tmieni',
    'dsiegħi',
    'għexieri',
    'għxari',
    'għaxari',
]);

export function isDistributivePattern12ie3(value: string): boolean {
    const norm = normalizeNumeralLookupKey(stripTheoreticalPrefix(value));
    return DISTRIBUTIVE_12IE3_FORMS.has(norm);
}

export function isMultiplierPattern12ie3i(value: string): boolean {
    const norm = normalizeNumeralLookupKey(stripTheoreticalPrefix(value));
    return MULTIPLIER_12IE3I_FORMS.has(norm);
}

export function isTheoreticalNumeralSurface(value: string): boolean {
    const clean = stripTheoreticalPrefix(value).trim();
    if (!clean) return false;
    const norm = normalizeNumeralLookupKey(clean);
    // Multiplier forms 12ie3i: għexieri is attested/plain exception; all others are theoretical
    if (norm === 'għexieri') return false;
    if (MULTIPLIER_12IE3I_FORMS.has(norm)) return true;
    // Distributive forms 12ie3: rbiegħ, tmien, and għexier are attested/plain exceptions; all others are theoretical
    if (norm === 'rbiegħ' || norm === 'tmien' || norm === 'għexier' || norm === 'għxier') return false;
    if (DISTRIBUTIVE_12IE3_FORMS.has(norm)) return true;
    return false;
}

function getLinkedNumeralRootKey(entry: LinkedNumeralEntry): string {
    if (isRomanceNumeral(entry)) return '';
    return String(
        entry.root_consonants
        || (entry as any).root_pattern_form?.root?.consonants
        || '',
    ).trim().toLowerCase();
}

function getExplicitLinkedNumeralRole(entry: LinkedNumeralEntry): NumeralRole | null {
    return getExplicitNumeralEntryRole(entry);
}

export function normalizeNumeralRole(value: unknown): NumeralRole | null {
    const normalized = String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/g, '_');
    return normalized in NUMERAL_ROLE_META ? normalized as NumeralRole : null;
}

export function isCardinalNumeralRole(value: unknown): boolean {
    return (normalizeNumeralRole(value) || 'cardinal') === 'cardinal';
}

export function getExplicitNumeralEntryRole(entry: any): NumeralRole | null {
    return (
        normalizeNumeralRole(entry?.numeral_type)
        || normalizeNumeralRole(entry?.numeral_morphology?.numeral_type)
        || normalizeNumeralRole(entry?.num_type)
    );
}

function addNumeralRoleSurfaceKey(target: Set<string>, value: unknown) {
    const normalized = normalizeNumeralLookupKey(stripTheoreticalPrefix(String(value || '').trim()));
    if (normalized && normalized !== '-') target.add(normalized);
}

function getCardinalRoleSurfaceKeys(cardinal: LinkedNumeralEntry): Partial<Record<NumeralRole, Set<string>>> {
    const source = cardinal.numeral_morphology
        ? { ...cardinal, ...cardinal.numeral_morphology }
        : cardinal;
    const rootConsonants = getLinkedNumeralRootKey(cardinal);
    const generated = buildNumeralDisplayForms(String(cardinal.headword || ''), rootConsonants, []);
    const roleKeys: Partial<Record<NumeralRole, Set<string>>> = {};

    NUMERAL_ROLE_ORDER.forEach((role) => {
        if (role === 'cardinal') return;
        const roleMeta = NUMERAL_ROLE_META[role];
        const keys = new Set<string>();
        if (roleMeta.dbField) {
            splitNumeralStoredValues((source as any)[roleMeta.dbField]).forEach((value) => addNumeralRoleSurfaceKey(keys, value));
        }
        const displayKey = roleMeta.displayKey as keyof NumeralDisplayForms;
        (generated[displayKey] as NumeralSurfaceValue[] | undefined)?.forEach((item) => {
            addNumeralRoleSurfaceKey(keys, item.value);
        });
        if (keys.size > 0) roleKeys[role] = keys;
    });

    return roleKeys;
}

function inferNumeralRoleFromCardinalSurfaces(
    entry: LinkedNumeralEntry,
    familyEntries: LinkedNumeralEntry[] = [],
): NumeralRole | null {
    const headwordKey = normalizeNumeralLookupKey(String(entry.headword || ''));
    if (!headwordKey) return null;

    const entryRootKey = getLinkedNumeralRootKey(entry);

    for (const familyEntry of familyEntries) {
        if (!familyEntry || familyEntry === entry) continue;
        const explicitFamilyRole = getExplicitLinkedNumeralRole(familyEntry);
        if (explicitFamilyRole && explicitFamilyRole !== 'cardinal') continue;

        const familyRootKey = getLinkedNumeralRootKey(familyEntry);
        if (entryRootKey && familyRootKey && entryRootKey !== familyRootKey) continue;

        const roleKeys = getCardinalRoleSurfaceKeys(familyEntry);
        for (const role of NUMERAL_ROLE_ORDER) {
            if (role === 'cardinal') continue;
            if (roleKeys[role]?.has(headwordKey)) return role;
        }
    }

    return null;
}

export function getNumeralEntryRole(entry: any, familyEntries: any[] = []): NumeralRole {
    return (
        getExplicitNumeralEntryRole(entry)
        || inferNumeralRoleFromCardinalSurfaces(entry, familyEntries as LinkedNumeralEntry[])
        || 'cardinal'
    );
}

export function getNumeralRoleLabel(value: unknown): string {
    const role = normalizeNumeralRole(value);
    if (role) return NUMERAL_ROLE_META[role].label;
    const normalized = String(value || '').trim();
    if (!normalized) return NUMERAL_ROLE_META.cardinal.label;
    return normalized
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (char) => char.toUpperCase());
}

function splitNumeralStoredValues(value: unknown): string[] {
    if (Array.isArray(value)) {
        return value
            .map((item) => {
                if (typeof item === 'string') return item;
                if (item && typeof item === 'object') return String((item as any).value || (item as any).form || '').trim();
                return '';
            })
            .flatMap((item) => splitNumeralStoredValues(item));
    }

    if (typeof value !== 'string') return [];
    const trimmed = value.trim();
    if (!trimmed) return [];

    if (trimmed.startsWith('[')) {
        try {
            return splitNumeralStoredValues(JSON.parse(trimmed));
        } catch {
            // fallthrough
        }
    }

    if (trimmed.includes(',')) {
        return trimmed
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
    }

    return [trimmed];
}

function applyFallbackPattern(items: NumeralSurfaceValue[], pattern: unknown): NumeralSurfaceValue[] {
    const patternValue = normalizePatternValue(pattern);
    if (!patternValue) return items;
    return items.map((item) => item.pattern ? item : { ...item, pattern: patternValue });
}

function toSavedNumeralSurfaceList(
    value: unknown,
    linkedEntries: LinkedNumeralEntry[],
    pattern?: unknown,
): NumeralSurfaceValue[] {
    return applyFallbackPattern(
        toNumeralSurfaceList(splitNumeralStoredValues(value), linkedEntries, 'plain'),
        pattern,
    );
}

function toCurrentNumeralRoleSurface(headword: string, pattern?: unknown): NumeralSurfaceValue[] {
    const surface = toNumeralSurfaceValue(headword, [], 'plain');
    return surface ? applyFallbackPattern([surface], pattern) : [];
}

function unwrapLinkedNumeralEntry(item: unknown): LinkedNumeralEntry | null {
    if (!item || typeof item !== 'object') return null;
    const source = item as any;
    const entry = source.entry && typeof source.entry === 'object' ? source.entry : source;
    return entry && typeof entry === 'object' ? entry as LinkedNumeralEntry : null;
}

function getNestedLinkedNumeralEntries(entry: LinkedNumeralEntry): LinkedNumeralEntry[] {
    return [
        ...((entry as any).related_entries || []),
        ...((entry as any).numeral_morphology?.related_entries || []),
    ]
        .map(unwrapLinkedNumeralEntry)
        .filter((item): item is LinkedNumeralEntry => Boolean(item));
}

function getNumeralFamilyRelationshipSourcePriority(entry: LinkedNumeralEntry): number {
    const source = String((entry as any).relationship_source || '').trim().toLowerCase();
    if (source === 'explicit' || source === 'manual') return 3;
    if (source === 'reciprocal') return 2;
    if (source === 'same_root') return 1;
    return 0;
}

function hasMeaningfulNumeralMergeValue(value: unknown): boolean {
    return value !== undefined && value !== null && String(value).trim() !== '';
}

function mergeNumeralEntryData(primary: LinkedNumeralEntry, secondary: LinkedNumeralEntry): LinkedNumeralEntry {
    const result: LinkedNumeralEntry = { ...secondary };
    Object.entries(primary as Record<string, unknown>).forEach(([key, value]) => {
        if (key === 'numeral_morphology') return;
        if (hasMeaningfulNumeralMergeValue(value)) {
            (result as any)[key] = value;
        }
    });

    const secondaryMorphology = secondary.numeral_morphology && typeof secondary.numeral_morphology === 'object'
        ? secondary.numeral_morphology
        : {};
    const primaryMorphology = primary.numeral_morphology && typeof primary.numeral_morphology === 'object'
        ? primary.numeral_morphology
        : {};
    const mergedMorphology = { ...secondaryMorphology };
    Object.entries(primaryMorphology as Record<string, unknown>).forEach(([key, value]) => {
        if (hasMeaningfulNumeralMergeValue(value)) {
            (mergedMorphology as any)[key] = value;
        }
    });
    if (Object.keys(mergedMorphology).length > 0) {
        result.numeral_morphology = mergedMorphology as LinkedNumeralEntry['numeral_morphology'];
    }

    return result;
}

function getNumeralFamilyEntryAliases(entry: LinkedNumeralEntry): string[] {
    const aliases = [
        (entry as any).id,
        (entry as any).target_id,
        (entry as any).entry_id,
        normalizeNumeralLookupKey(String(entry.headword || '')),
    ]
        .map((value) => String(value || '').trim().toLowerCase())
        .filter(Boolean);

    return Array.from(new Set(aliases));
}

function isRicherLinkedNumeralEntry(next: LinkedNumeralEntry, current: LinkedNumeralEntry) {
    const nextRole = getExplicitLinkedNumeralRole(next);
    const currentRole = getExplicitLinkedNumeralRole(current);
    if (nextRole && !currentRole) return true;
    if (next.numeral_morphology && !current.numeral_morphology) return true;
    if (extractLinkedEntryPattern(next) && !extractLinkedEntryPattern(current)) return true;
    if (getLinkedNumeralRootKey(next) && !getLinkedNumeralRootKey(current)) return true;
    return false;
}

export function mergeNumeralFamilyEntries(...entryLists: LinkedNumeralEntry[][]): LinkedNumeralEntry[] {
    const merged: LinkedNumeralEntry[] = [];
    const indexes = new Map<string, number>();

    const indexAliases = (entry: LinkedNumeralEntry, index: number) => {
        getNumeralFamilyEntryAliases(entry).forEach((alias) => {
            if (!indexes.has(alias)) indexes.set(alias, index);
        });
    };

    const append = (rawEntry: LinkedNumeralEntry | null) => {
        const entry = unwrapLinkedNumeralEntry(rawEntry);
        if (!entry) return;
        const aliases = getNumeralFamilyEntryAliases(entry);
        if (aliases.length === 0) return;

        const existingIndex = aliases
            .map((alias) => indexes.get(alias))
            .find((index): index is number => index !== undefined);

        if (existingIndex === undefined) {
            merged.push(entry);
            indexAliases(entry, merged.length - 1);
            return;
        }

        const current = merged[existingIndex];
        const nextPriority = getNumeralFamilyRelationshipSourcePriority(entry);
        const currentPriority = getNumeralFamilyRelationshipSourcePriority(current);
        const nextWins = nextPriority > currentPriority
            || (nextPriority === currentPriority && isRicherLinkedNumeralEntry(entry, current));
        const next = nextWins
            ? mergeNumeralEntryData(entry, current)
            : mergeNumeralEntryData(current, entry);

        merged[existingIndex] = next;
        indexAliases(next, existingIndex);
    };

    entryLists.forEach((list) => (list || []).forEach(append));
    return merged;
}

function expandLinkedNumeralEntries(linkedEntries: LinkedNumeralEntry[]): LinkedNumeralEntry[] {
    const expanded: LinkedNumeralEntry[] = [];
    const indexes = new Map<string, number>();
    const append = (entry: LinkedNumeralEntry | null) => {
        if (!entry) return;
        const key = String(entry.id || normalizeNumeralLookupKey(entry.headword || '')).toLowerCase().trim();
        if (!key) return;

        const existingIndex = indexes.get(key);
        if (existingIndex !== undefined) {
            if (isRicherLinkedNumeralEntry(entry, expanded[existingIndex])) {
                expanded[existingIndex] = { ...expanded[existingIndex], ...entry };
            }
            return;
        }

        indexes.set(key, expanded.length);
        expanded.push(entry);
    };

    linkedEntries.forEach((entry) => {
        append(unwrapLinkedNumeralEntry(entry));
        getNestedLinkedNumeralEntries(entry).forEach(append);
    });

    return expanded;
}

function toLinkedNumeralSurface(entry: LinkedNumeralEntry): NumeralSurfaceValue | null {
    const value = String(entry.headword || '').trim();
    if (!value) return null;
    return {
        value,
        marker: 'plain',
        entryId: entry.id,
        pattern: extractLinkedEntryPattern(entry),
    };
}

export function isCompatibleNumeralFamilyEntry(
    currentHeadword: string,
    currentRoot: string,
    candidateEntry: any,
): boolean {
    if (!currentHeadword || !candidateEntry) return false;
    const currentKey = normalizeNumeralLookupKey(currentHeadword);
    const candidateHeadword = normalizeNumeralLookupKey(String(candidateEntry.headword || candidateEntry.lemma || ''));
    if (!candidateHeadword) return false;
    if (candidateHeadword === currentKey) return true;

    const candidatePos = String(candidateEntry.pos || 'numeral').trim().toLowerCase();
    if (candidatePos !== 'numeral') return false;

    const normCurrentRoot = normalizeNumeralLookupKey(currentRoot);
    const candidateRoot = normalizeNumeralLookupKey(getLinkedNumeralRootKey(candidateEntry) || candidateEntry.root_consonants || '');
    const matchesRoot = !!(normCurrentRoot && candidateRoot && normCurrentRoot === candidateRoot);

    const relatedHeadwords = new Set(getNumeralRelatedHeadwords(currentHeadword).map(normalizeNumeralLookupKey));
    const candidateRelatedHeadwords = new Set(getNumeralRelatedHeadwords(candidateHeadword).map(normalizeNumeralLookupKey));
    const matchesFamilyHeadword = relatedHeadwords.has(candidateHeadword) || candidateRelatedHeadwords.has(currentKey);

    const generated = buildNumeralDisplayForms(currentHeadword, normCurrentRoot || '', []);
    const validSurfaces = new Set<string>();
    Object.values(generated).forEach((list) => {
        (list as NumeralSurfaceValue[] | undefined)?.forEach((item) => {
            const k = normalizeNumeralLookupKey(item.value);
            if (k) validSurfaces.add(k);
        });
    });
    const matchesSurface = validSurfaces.has(candidateHeadword);

    return matchesRoot || matchesFamilyHeadword || matchesSurface;
}

function buildNumeralFamilyRoleForms(
    linkedEntries: LinkedNumeralEntry[],
    currentHeadword: string,
): Partial<Record<NumeralRole, NumeralSurfaceValue[]>> {
    const currentKey = normalizeNumeralLookupKey(currentHeadword);
    const seen = new Set<string>();
    const forms: Partial<Record<NumeralRole, NumeralSurfaceValue[]>> = {};

    const currentEntry = linkedEntries.find((e) => normalizeNumeralLookupKey(e.headword || '') === currentKey);
    const currentRoot = currentEntry ? getLinkedNumeralRootKey(currentEntry) : '';

    linkedEntries.forEach((entry) => {
        if (String(entry.pos || 'numeral').trim().toLowerCase() !== 'numeral') return;

        const valueKey = normalizeNumeralLookupKey(String(entry.headword || ''));
        if (!valueKey || valueKey === currentKey) return;

        if (!isCompatibleNumeralFamilyEntry(currentHeadword, currentRoot, entry)) {
            return;
        }

        const identity = String(entry.id || valueKey).trim().toLowerCase();
        if (!identity || seen.has(identity)) return;
        seen.add(identity);

        const surface = toLinkedNumeralSurface(entry);
        if (!surface) return;

        const role = getExplicitLinkedNumeralRole(entry) || inferNumeralRoleFromCardinalSurfaces(entry, linkedEntries);
        if (!role) return;
        if (!forms[role]) forms[role] = [];
        forms[role]!.push(surface);
    });

    return forms;
}

function toNumeralSurfaceValue(
    rawValue: string | undefined,
    linkedEntries: LinkedNumeralEntry[],
    fallbackMarker: Exclude<NumeralSurfaceMarker, 'theoretical'> = 'auto_generated',
): NumeralSurfaceValue | null {
    if (!rawValue || rawValue === '-') return null;

    const normalizedValue = rawValue.trim();
    const isTheoreticalExplicit = normalizedValue.startsWith('*');
    const isAutoGenerated = normalizedValue.startsWith('✦');
    const value = stripTheoreticalPrefix(normalizedValue);
    if (!value) return null;

    const isTheoreticalPattern = isTheoreticalNumeralSurface(value);
    const isTheoretical = isTheoreticalExplicit || isTheoreticalPattern;

    const existing = linkedEntries.find((entry) => normalizeNumeralLookupKey(entry.headword || '') === normalizeNumeralLookupKey(value));
    if (existing) {
        return {
            value,
            marker: isTheoretical ? 'theoretical' : 'plain',
            entryId: existing.id,
            pattern: extractLinkedEntryPattern(existing),
        };
    }

    if (isTheoretical) {
        return { value, marker: 'theoretical', pattern: null };
    }

    if (isAutoGenerated) {
        return { value, marker: 'auto_generated', pattern: null };
    }

    return { value, marker: fallbackMarker, pattern: null };
}

function toNumeralSurfaceList(
    values: string[] | undefined,
    linkedEntries: LinkedNumeralEntry[],
    fallbackMarker: Exclude<NumeralSurfaceMarker, 'theoretical'> = 'auto_generated',
): NumeralSurfaceValue[] {
    return (values || [])
        .map((value) => toNumeralSurfaceValue(value, linkedEntries, fallbackMarker))
        .filter((value): value is NumeralSurfaceValue => Boolean(value));
}

export function hasVisibleNumeralSurface(value: NumeralSurfaceValue | NumeralSurfaceValue[] | null | undefined): boolean {
    if (!value) return false;

    const values = Array.isArray(value) ? value : [value];
    return values.some((item) => {
        const normalized = String(item?.value || '').trim();
        return !!normalized && normalized !== '-';
    });
}

export function getNumeralDerivedCandidateHeadwords(headword: string, rootConsonants: string): string[] {
    const normalizedHeadword = normalizeNumeralLookupKey(headword);
    if (!normalizedHeadword || !rootConsonants) return [];

    const forms = buildNumeralDisplayForms(headword, rootConsonants, []);
    const seen = new Set<string>();
    const candidates: string[] = [];

    Object.values(forms).forEach((items: NumeralSurfaceValue[]) => {
        items.forEach((item) => {
            const value = String(item?.value || '').trim();
            const key = normalizeNumeralLookupKey(value);
            if (!value || !key || key === normalizedHeadword || value === '-' || seen.has(key)) return;
            seen.add(key);
            candidates.push(value);
        });
    });

    return candidates;
}

export type NumeralRelationshipCandidate = {
    id?: string | null;
    target_id?: string | null;
    headword?: string | null;
    pos?: string | null;
    numeral_type?: string | null;
    numeral_morphology?: {
        numeral_type?: string | null;
    } | null;
};

export type NumeralRelationshipSelectionOptions = {
    currentEntryId?: string | null;
    currentNumeralType?: string | null;
    existingRelatedEntries?: unknown[];
    candidateHeadwords?: string[];
    entries?: unknown[];
};

function unwrapNumeralSearchResult(item: unknown): NumeralRelationshipCandidate | null {
    if (!item || typeof item !== 'object') return null;
    const source = item as any;
    const entry = (source.entry && typeof source.entry === 'object') ? source.entry : source;
    return entry && typeof entry === 'object' ? entry as NumeralRelationshipCandidate : null;
}

function getRelationshipTargetId(item: unknown): string {
    if (typeof item === 'string') return item.trim();
    if (!item || typeof item !== 'object') return '';
    const source = item as any;
    return String(source.id || source.target_id || source.entry_id || '').trim();
}

export function selectNumeralRelationshipEntries({
    currentEntryId,
    currentNumeralType,
    existingRelatedEntries = [],
    candidateHeadwords = [],
    entries = [],
}: NumeralRelationshipSelectionOptions): NumeralRelationshipCandidate[] {
    const currentId = String(currentEntryId || '').trim();
    const currentRole = normalizeNumeralRole(currentNumeralType) || 'cardinal';
    const existingIds = new Set(existingRelatedEntries.map(getRelationshipTargetId).filter(Boolean));
    const candidateHeadwordKeys = new Set(candidateHeadwords.map(normalizeNumeralLookupKey).filter(Boolean));
    const seenIds = new Set<string>();
    const candidates: NumeralRelationshipCandidate[] = [];

    for (const rawEntry of entries) {
        const entry = unwrapNumeralSearchResult(rawEntry);
        if (!entry) continue;

        const id = getRelationshipTargetId(entry);
        if (!id || id === currentId || existingIds.has(id) || seenIds.has(id)) continue;
        if (String(entry.pos || '').trim().toLowerCase() !== 'numeral') continue;
        if (candidateHeadwordKeys.size > 0 && !candidateHeadwordKeys.has(normalizeNumeralLookupKey(entry.headword || ''))) continue;

        seenIds.add(id);
        candidates.push(entry);
    }

    if (currentRole === 'cardinal') {
        return candidates.filter((entry) => getNumeralEntryRole(entry, candidates) !== 'cardinal');
    }

    const cardinalMatches = candidates.filter((entry) => getNumeralEntryRole(entry, candidates) === 'cardinal');
    if (cardinalMatches.length > 0) return cardinalMatches;

    return candidates.filter((entry) => getNumeralEntryRole(entry, candidates) !== currentRole);
}

export function buildNumeralDisplayForms(
    headword: string,
    rootConsonants: string,
    linkedEntries: LinkedNumeralEntry[] = [],
): NumeralDisplayForms {
    const isRomance = isRomanceNumeral(headword);
    const effectiveRootConsonants = isRomance ? '' : rootConsonants;
    const expandedLinkedEntries = expandLinkedNumeralEntries(linkedEntries);
    const emptyForms: NumeralDisplayForms = {
        ordinal: [],
        adverbial: [],
        fractional: [],
        multiplier: [],
        distributive: [],
        attributive_short: [],
        attributive_long: [],
    };

    const normalizedHeadword = normalizeNumeralLookupKey(headword);
    if (!normalizedHeadword) {
        return emptyForms;
    }

    const familyHeadword = SUPPLETIVE_NUMERAL_FAMILY_ALIASES[normalizedHeadword] || normalizedHeadword;
    const hasCanonical = !!(
        NUMERAL_CANONICAL_OVERRIDES[normalizedHeadword]
        || NUMERAL_DISPLAY_FORMS[normalizedHeadword]
        || NUMERAL_DISPLAY_FORMS[familyHeadword]
    );
    if (!effectiveRootConsonants && !hasCanonical) {
        return emptyForms;
    }
    const displayOverride = NUMERAL_CANONICAL_OVERRIDES[normalizedHeadword]?.display;
    const displayForms = {
        ...(NUMERAL_DISPLAY_FORMS[familyHeadword] || {}),
        ...(displayOverride || {}),
    };

    const autoForms = generateNumeralForms(headword, effectiveRootConsonants);
    const canonicalAutoOverride = NUMERAL_CANONICAL_OVERRIDES[normalizedHeadword]?.auto;
    const mergedAutoForms = canonicalAutoOverride ? { ...autoForms, ...canonicalAutoOverride } : autoForms;

    const resolveDisplayValues = (key: keyof NumeralDisplayForms, fallback: string[] | string | null | undefined) => {
        const override = displayForms?.[key];
        if (override !== undefined) return override;
        if (fallback === undefined || fallback === null) return [];
        return Array.isArray(fallback) ? fallback : [fallback];
    };

    return {
        ordinal: toNumeralSurfaceList(resolveDisplayValues('ordinal', mergedAutoForms.ordinal), expandedLinkedEntries, 'plain'),
        adverbial: toNumeralSurfaceList(resolveDisplayValues('adverbial', mergedAutoForms.adverbial), expandedLinkedEntries, 'plain'),
        fractional: toNumeralSurfaceList(resolveDisplayValues('fractional', mergedAutoForms.fractional_semitic), expandedLinkedEntries, 'plain'),
        multiplier: toNumeralSurfaceList(
            resolveDisplayValues(
                'multiplier',
                [mergedAutoForms.multiplier_form1, mergedAutoForms.multiplier_form2].filter((value): value is string => Boolean(value)),
            ),
            expandedLinkedEntries,
            'plain',
        ),
        distributive: toNumeralSurfaceList(resolveDisplayValues('distributive', mergedAutoForms.distributive), expandedLinkedEntries, 'plain'),
        attributive_short: toNumeralSurfaceList(resolveDisplayValues('attributive_short', shouldSuppressNumeralAttributiveForms(headword) ? [] : mergedAutoForms.attributive_short), expandedLinkedEntries, 'auto_generated'),
        attributive_long: toNumeralSurfaceList(resolveDisplayValues('attributive_long', shouldSuppressNumeralAttributiveForms(headword) ? [] : mergedAutoForms.attributive_long), expandedLinkedEntries, 'auto_generated'),
    };
}

export function buildNumeralMorphologyDisplayForms(
    headword: string,
    rootConsonants: string,
    morphology: any = {},
    linkedEntries: LinkedNumeralEntry[] = [],
): NumeralMorphologyDisplayForms {
    const isRomance = isRomanceNumeral(headword, morphology);
    const effectiveRootConsonants = isRomance ? '' : (morphology?.root_consonants || morphology?.numeral_morphology?.root_consonants || rootConsonants || '');
    const expandedLinkedEntries = expandLinkedNumeralEntries(linkedEntries);
    const saved = morphology?.numeral_morphology
        ? { ...morphology, ...morphology.numeral_morphology }
        : (morphology || {});
    const currentEntryForRole = {
        ...saved,
        headword,
        root_consonants: effectiveRootConsonants,
    };
    const role = normalizeNumeralRole(saved.numeral_type)
        || inferNumeralRoleFromCardinalSurfaces(currentEntryForRole, expandedLinkedEntries)
        || 'cardinal';
    const roleMeta = NUMERAL_ROLE_META[role];
    const familyRoleForms = buildNumeralFamilyRoleForms(expandedLinkedEntries, headword);
    const currentRolePattern = saved.cv_pattern || saved.entry_cv_pattern || saved.pattern || (roleMeta.patternField ? saved[roleMeta.patternField] : null);
    const currentRoleSurface = toCurrentNumeralRoleSurface(headword, currentRolePattern);
    const linkedCardinal = expandedLinkedEntries.find((entry) => getExplicitLinkedNumeralRole(entry) === 'cardinal')
        || expandedLinkedEntries.find((entry) => getNumeralEntryRole(entry, expandedLinkedEntries) === 'cardinal');
    const cardinal = role === 'cardinal'
        ? currentRoleSurface
        : linkedCardinal
            ? [toNumeralSurfaceValue(linkedCardinal.headword || '', expandedLinkedEntries, 'plain')].filter((item): item is NumeralSurfaceValue => Boolean(item))
            : [];

    const mergeRoleForms = (
        familyValues: NumeralSurfaceValue[] | undefined,
        savedValues: NumeralSurfaceValue[],
    ): NumeralSurfaceValue[] => {
        if (!familyValues?.length) return savedValues;
        const result: NumeralSurfaceValue[] = [...familyValues];
        const seen = new Set(result.map((r) => normalizeNumeralLookupKey(r.value)));

        savedValues.forEach((sv) => {
            const svKey = normalizeNumeralLookupKey(sv.value);
            if (!seen.has(svKey)) {
                result.push(sv);
                seen.add(svKey);
            }
        });
        return result;
    };

    if (role !== 'cardinal') {
        const emptyForms: NumeralMorphologyDisplayForms = {
            cardinal,
            ordinal: [],
            adverbial: [],
            fractional: [],
            multiplier: [],
            distributive: [],
            attributive_short: [],
            attributive_long: [],
        };

        const cardinalForms = linkedCardinal
            ? buildNumeralMorphologyDisplayForms(
                linkedCardinal.headword || '',
                isRomanceNumeral(linkedCardinal) ? '' : (linkedCardinal.root_consonants || (isRomance ? '' : rootConsonants)),
                {
                    ...(linkedCardinal.numeral_morphology || {}),
                    numeral_type: 'cardinal',
                    cv_pattern: extractLinkedEntryPattern(linkedCardinal),
                },
                expandedLinkedEntries,
            )
            : emptyForms;

        const displayForms: NumeralMorphologyDisplayForms = {
            ...emptyForms,
            ...cardinalForms,
            cardinal,
        };
        NUMERAL_ROLE_ORDER.forEach((familyRole) => {
            if (familyRole === role) return;
            const familyValues = familyRoleForms[familyRole];
            if (familyValues?.length) {
                const baseForms = (displayForms[NUMERAL_ROLE_META[familyRole].displayKey] as NumeralSurfaceValue[]) || [];
                (displayForms[NUMERAL_ROLE_META[familyRole].displayKey] as NumeralSurfaceValue[]) = mergeRoleForms(familyValues, baseForms);
            }
        });
        (displayForms[roleMeta.displayKey] as NumeralSurfaceValue[]) = currentRoleSurface;
        return displayForms;
    }

    const generated = buildNumeralDisplayForms(headword, rootConsonants, expandedLinkedEntries);
    const pickSaved = (
        dbKey: string,
        generatedItems: NumeralSurfaceValue[],
        pattern?: unknown,
        altDbKey?: string,
    ) => {
        const raw = saved[dbKey] ?? (altDbKey ? saved[altDbKey] : undefined);
        const savedItems = toSavedNumeralSurfaceList(raw, expandedLinkedEntries, pattern);
        return savedItems.length > 0 ? savedItems : generatedItems;
    };

    const displayForms: NumeralMorphologyDisplayForms = {
        cardinal,
        attributive_short: mergeRoleForms(
            familyRoleForms.attributive_short,
            pickSaved('form_attributive_short', generated.attributive_short, saved.form_attributive_short_pattern, 'attributive_short_form')
        ),
        attributive_long: mergeRoleForms(
            familyRoleForms.attributive_long,
            pickSaved('form_attributive_long', generated.attributive_long, undefined, 'attributive_long_form')
        ),
        ordinal: mergeRoleForms(
            familyRoleForms.ordinal,
            pickSaved('ordinal_form', generated.ordinal, undefined, 'numeral_ordinal')
        ),
        adverbial: mergeRoleForms(
            familyRoleForms.adverbial,
            pickSaved('adverbial_form', generated.adverbial, undefined, 'numeral_adverbial')
        ),
        fractional: mergeRoleForms(
            familyRoleForms.fractional,
            pickSaved('fractional_form', generated.fractional, undefined, 'numeral_fractional')
        ),
        multiplier: mergeRoleForms(
            familyRoleForms.multiplier,
            pickSaved('multiplier_form', generated.multiplier, undefined, 'numeral_multiplier')
        ),
        distributive: mergeRoleForms(
            familyRoleForms.distributive,
            pickSaved('distributive_form', generated.distributive, undefined, 'numeral_distributive')
        ),
    };

    return displayForms;
}

export function seedNumeralDerivedFields<T extends NumeralDerivedFieldState>(
    form: T,
    autoForms: NumeralAutoForms,
): T {
    const next = { ...form };
    const numeralType = String(next.numeral_type || '').trim();

    next.numeral_type = numeralType || 'cardinal';
    next.form_attributive_short = next.form_attributive_short || autoForms.attributive_short || '';
    next.form_attributive_long = next.form_attributive_long || autoForms.attributive_long || '';

    return next;
}

export const NUMERAL_MORPHOLOGY_DB_FIELD_KEYS = [
    'numeral_type', 'form_attributive_short', 'form_attributive_long',
    'ordinal_form', 'adverbial_form',
    'fractional_form', 'multiplier_form', 'distributive_form',
    'form_attributive_short_pattern', 'form_plural_pattern',
    'vowel_set_sg', 'vowel_set_pl', 'vowel_set_opp', 'vowel_set_dual',
    'plural_forms'
];

export const NUMERAL_MORPHOLOGY_UI_MAPPING = {
    numeral_type: 'numeral_type',
    form_attributive_short: 'form_attributive_short',
    form_attributive_long: 'form_attributive_long',
    form_attributive_short_pattern: 'form_attributive_short_pattern',
    numeral_ordinal: 'ordinal_form',
    numeral_adverbial: 'adverbial_form',
    numeral_fractional: 'fractional_form',
    numeral_multiplier: 'multiplier_form',
    numeral_distributive: 'distributive_form'
};

export function applyNumeralMorphologyCompatibility(target: any, _entry: any, source: any) {
    const src = source?.numeral_morphology || source;
    if (!hasNumeralMorphologyInput(src)) return target;

    target.numeral_morphology = {
        numeral_type: src.numeral_type,
        form_attributive_short: src.form_attributive_short,
        form_attributive_long: src.form_attributive_long,
        form_attributive_short_pattern: src.form_attributive_short_pattern,
        ordinal_form: src.ordinal_form,
        adverbial_form: src.adverbial_form,
        fractional_form: src.fractional_form,
        multiplier_form: src.multiplier_form,
        distributive_form: src.distributive_form,
        form_plural_pattern: src.form_plural_pattern,
        vowel_set_sg: src.vowel_set_sg,
        vowel_set_pl: src.vowel_set_pl,
        vowel_set_opp: src.vowel_set_opp,
        vowel_set_dual: src.vowel_set_dual,
        plural_forms: src.plural_forms,
    };

    return target;
}

export function hasNumeralMorphologyInput(source: any) {
    if (!source) return false;
    const pos = String(source.pos || source.numeral_morphology?.pos || '').toLowerCase().trim();
    if (pos && pos !== 'numeral') return false;
    const src = source.numeral_morphology || source;
    return !!(
        src.numeral_type || src.form_attributive_short || src.form_attributive_long ||
        src.form_attributive_short_pattern ||
        src.ordinal_form || src.numeral_ordinal || src.adverbial_form || src.numeral_adverbial ||
        src.fractional_form || src.numeral_fractional || src.multiplier_form || src.numeral_multiplier ||
        src.distributive_form || src.numeral_distributive ||
        src.form_masc || src.form_fem || src.form_masc_pattern || src.form_fem_pattern ||
        src.plural_form || src.plural_forms || src.plural
    );
}

export function buildNumeralMorphologyRecord(entry: any, source: any) {
    const entryId = entry?.id || source?.entry_id || source?.id;
    const normalized = normalizeNumeralMorphologyForEntry(source);

    return {
        entry_id: entryId,
        ...normalized,
        updated_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
    };
}

export function normalizeNumeralMorphologyInput(source: any) {
    if (!source) return {};
    const result: any = {};

    // Map UI/Legacy fields to DB fields
    for (const [uiKey, dbKey] of Object.entries(NUMERAL_MORPHOLOGY_UI_MAPPING)) {
        if (source[uiKey] !== undefined) result[dbKey] = source[uiKey];
    }

    // Also check for direct DB keys
    for (const dbKey of NUMERAL_MORPHOLOGY_DB_FIELD_KEYS) {
        if (source[dbKey] !== undefined && result[dbKey] === undefined) {
            result[dbKey] = source[dbKey];
        }
    }

    return result;
}

export function normalizeNumeralMorphologyForEntry(source: any) {
    if (!source) return {};
    const src = source?.numeral_morphology
        ? { ...source, ...source.numeral_morphology }
        : source;
    const normalized = normalizeNumeralMorphologyInput(src);
    const role = normalizeNumeralRole(normalized.numeral_type || src.numeral_type) || 'cardinal';
    normalized.numeral_type = role;

    if (role === 'cardinal') return normalized;

    const roleMeta = NUMERAL_ROLE_META[role];
    const result: any = { numeral_type: role };
    const headword = String(src.headword || '').trim();
    const storedRoleValue = roleMeta.dbField ? String(normalized[roleMeta.dbField] || '').trim() : '';
    const roleValue = headword || storedRoleValue;
    if (roleMeta.dbField && roleValue) {
        result[roleMeta.dbField] = roleValue;
    }

    const cvPattern = String(src.cv_pattern || src.entry_cv_pattern || '').trim();
    if (roleMeta.patternField && cvPattern) {
        result[roleMeta.patternField] = cvPattern;
    }

    return result;
}

export async function ensureNumeralMorphologyTable(client: any, options: { backfill?: boolean } = {}) {
    const info = await client.execute("PRAGMA table_info(numeral_morphology)");
    if (info.rows.length === 0) {
        await client.execute(`
            CREATE TABLE IF NOT EXISTS numeral_morphology (
                entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
                numeral_type TEXT,
                form_attributive_short TEXT,
                form_attributive_long TEXT,
                form_attributive_short_pattern TEXT,
                ordinal_form TEXT,
                adverbial_form TEXT,
                fractional_form TEXT,
                multiplier_form TEXT,
                distributive_form TEXT,
                form_plural_pattern TEXT,
                vowel_set_sg TEXT,
                vowel_set_pl TEXT,
                vowel_set_opp TEXT,
                vowel_set_dual TEXT,
                plural_forms TEXT,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
            )
        `);
    } else {
        // Add missing columns
        const existingColumns = new Set(info.rows.map((r: any) => (r.name || r[1])));
        const requiredColumns = [
            ['vowel_set_sg', 'TEXT'],
            ['vowel_set_pl', 'TEXT'],
            ['vowel_set_opp', 'TEXT'],
            ['vowel_set_dual', 'TEXT'],
            ['form_attributive_short_pattern', 'TEXT'],
            ['form_plural_pattern', 'TEXT'],
            ['plural_forms', 'TEXT'],
        ];

        const missingColumnStatements = requiredColumns
            .filter(([col]) => !existingColumns.has(col))
            .map(([col, type]) => `ALTER TABLE numeral_morphology ADD COLUMN ${col} ${type}`);
        await executeSqlStatementsBestEffort(client, missingColumnStatements, (error, sql) => {
            const column = sql.match(/ADD COLUMN (\w+)/)?.[1] || 'unknown';
            console.warn(`Could not add column ${column} to numeral_morphology:`, error instanceof Error ? error.message : String(error));
        });
    }


    if (options.backfill) {
        // Check if legacy columns still exist in entries table
        const tableInfo = await client.execute("PRAGMA table_info(entries)");
        const availableColumns = new Set((tableInfo.rows || []).map((r: any) => (r as any).name || (Array.isArray(r) ? r[1] : '')));

        const legacyCols = [
            'numeral_type', 'form_attributive_short', 'form_attributive_long',
            'vowel_set_sg', 'vowel_set_pl', 'vowel_set_opp', 'vowel_set_dual',
            'form_attributive_short_pattern', 'form_plural_pattern'
        ].filter(c => availableColumns.has(c));

        if (legacyCols.length > 0) {
            const selectCols = ['id', ...legacyCols].join(', ');
            const backfillRows = await client.execute(`
                SELECT ${selectCols}
                FROM entries 
                WHERE (${legacyCols[0]} IS NOT NULL OR ${legacyCols.includes('numeral_type') ? 'numeral_type' : legacyCols[0]} IS NOT NULL)
                  AND id NOT IN (SELECT entry_id FROM numeral_morphology)
            `);

            for (const row of backfillRows.rows) {
                const record = buildNumeralMorphologyRecord({ id: row.id as string }, row);
                const cols = Object.keys(record);
                const vals = Object.values(record);
                const placeholders = cols.map(() => '?').join(', ');
                await client.execute({
                    sql: `INSERT OR REPLACE INTO numeral_morphology (${cols.join(', ')}) VALUES (${placeholders})`,
                    args: vals
                });
            }
        }
    }
}

export async function syncNumeralMorphology(client: any, entryId: string, body: any) {
    const pos = String(body?.pos || body?.numeral_morphology?.pos || '').toLowerCase().trim();
    if (pos && pos !== 'numeral') return;
    if (!hasNumeralMorphologyInput(body)) return;

    const record = buildNumeralMorphologyRecord({ id: entryId }, body);
    if (record.plural_forms !== undefined && record.plural_forms !== null && typeof record.plural_forms !== 'string') {
        record.plural_forms = JSON.stringify(record.plural_forms);
    }
    const cols = Object.keys(record);
    const vals = Object.values(record);
    const placeholders = cols.map(() => '?').join(', ');

    await client.execute({
        sql: `INSERT OR REPLACE INTO numeral_morphology (${cols.join(', ')}) VALUES (${placeholders})`,
        args: vals
    });
}
