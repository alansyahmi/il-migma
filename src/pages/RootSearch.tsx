import React, { useState, useEffect, Fragment } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useLinguisticMode } from '@/contexts/LinguisticModeContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useHideTheoreticalForms } from '@/contexts/HideTheoreticalFormsContext';
import { generateRootForms, getAttestedEntries, markGeneratedForms, type FormMarker, type MarkedVerbForm } from '@/lib/conjugationEngine';
import { overlayVerbPreviewRowsFromEngine } from '@/lib/verbMorphology';
import { resolveImalaBlocked } from '@/lib/imala';
import { apiSearch, apiSearchRoots } from '@/lib/api';
import { Spinner } from '@/components/ui/Spinner';
import type { SearchResult } from '@/types';
import { BookOpen, ChevronDown, Search } from 'lucide-react';
import { formatStemDisplay } from '@/lib/stemDefaults';
import { STEM_STRIPPING_AFFIX_GROUPS } from '@/lib/stemStripping';
import { shouldHideSurface, stripTheoreticalPrefix } from '@/lib/theoreticalForms';

const MAX_RADICALS = 4;

type MarkedCellItem = { value: string; marker: FormMarker; entryId?: string };

function MarkedCell({ data }: { data: { value: string; marker: FormMarker; entryId?: string; items?: MarkedCellItem[] } }) {
    const { term } = useLinguisticMode();
    const { hideTheoreticalForms } = useHideTheoreticalForms();
    const rawValue = String(data.value || '').trim();
    if (!rawValue || rawValue === '-') return <span className="opacity-40">-</span>;

    const items: MarkedCellItem[] = data.items?.length
        ? data.items
        : rawValue
            .split(';')
            .map(s => s.trim())
            .filter(Boolean)
            .map((val, idx) => ({
                value: val,
                marker: data.marker,
                entryId: idx === 0 ? data.entryId : undefined,
            }));

    const visibleItems = items.filter((item) => {
        if (!item.value || item.value === '-') return false;
        return !(hideTheoreticalForms && shouldHideSurface(item, hideTheoreticalForms));
    });

    if (visibleItems.length === 0) return <span className="opacity-40">-</span>;

    return (
        <span className="inline-flex items-center flex-wrap">
            {visibleItems.map((item, idx) => {
                const value = hideTheoreticalForms ? stripTheoreticalPrefix(item.value) : item.value;
                const mark = item.marker === 'theoretical' ? '*' : '✦';
                return (
                    <Fragment key={`${item.entryId || value}-${idx}`}>
                        {idx > 0 && <span className="text-black/40 font-sans mx-0.5">, </span>}
                        {item.marker === 'plain' ? (
                            <Link
                                to={item.entryId ? `/entry/${item.entryId}` : `/search?q=${encodeURIComponent(value)}`}
                                className="text-[#1034A6] hover:underline"
                            >
                                {value}
                            </Link>
                        ) : (
                            <span className="opacity-55 text-black" title={item.marker === 'theoretical' ? term('theoretical') : term('auto-generated')}>
                                {hideTheoreticalForms ? value : `${mark}${item.value}`}
                            </span>
                        )}
                    </Fragment>
                );
            })}
        </span>
    );
}

function RootResultView({ rootRadicals, extraRoots = [] }: { rootRadicals: string[], extraRoots?: any[] }) {
    const { term } = useLinguisticMode();
    const { hideTheoreticalForms } = useHideTheoreticalForms();
    // Unique matching roots by ID (preserving homographs)
    const matchingRootsMap = new Map<string, any>();

    // 1. Process DB Data
    extraRoots.forEach(r => {
        const key = r.id || r.consonants;
        if (key && !matchingRootsMap.has(key)) {
            matchingRootsMap.set(key, {
                rootObj: r,
                verbs: Array.isArray(r.entries) ? r.entries : []
            });
        }
    });

    const matchingRoots = Array.from(matchingRootsMap.values());
    const formLabels = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'Xa', 'Xb'];
    const rootRows = matchingRoots.map(({ rootObj, verbs }) => {
        const primaryVerb = verbs.find((v: any) => v.verb_morphology?.form === 'I') || verbs[0];
        const vm = primaryVerb?.verb_morphology || { vowel_set_perfect: 'a-a', vowel_set_imperfect: 'i-a' };
        const rawStrength = String(rootObj.strength || vm.class || 'strong').trim().toLowerCase();
        const strength = rawStrength === 'doubled' ? 'geminated' : (rawStrength || 'strong');
        const weakClass = String(rootObj.weak_class || vm.weak_class || '').trim().toLowerCase() || undefined;
        const pvSet = rootObj.vowel_set_perf || vm.vowel_set_perf || vm.vowel_set_perfect || 'a-a';
        const ipvSet = rootObj.vowel_set_impf || vm.vowel_set_impf || vm.vowel_set_imperfect || 'i-a';
        const impSet = rootObj.vowel_set_imp || vm.vowel_set_impv || 'o-o';
        const imalaBlocked = resolveImalaBlocked({
            is_imala_blocked: rootObj.is_imala_blocked,
            consonants: rootObj.consonants,
            vowel_set_perf: pvSet,
            vowel_set_impf: ipvSet,
            vowel_set_imp: impSet,
        });

        const rawGen = generateRootForms(
            rootObj.consonants,
            pvSet,
            ipvSet,
            strength,
            weakClass,
            imalaBlocked,
        );

        const attested = getAttestedEntries(verbs);

        return {
            rootObj,
            strength,
            weakClass,
            verbs,
            rowsData: overlayVerbPreviewRowsFromEngine(markGeneratedForms(rawGen, attested), verbs),
        };
    });
    const visibleFormLabels = hideTheoreticalForms
        ? formLabels.filter(fl => rootRows.some(({ rowsData }) => {
            const rData = rowsData.find((r: MarkedVerbForm) => r.form === fl);
            return rData && !shouldHideSurface(rData.perfect, hideTheoreticalForms);
        }))
        : formLabels;

    if (matchingRoots.length === 0) {
        const joined = rootRadicals.filter(Boolean).join('-');
        if (!joined) return null; // Don't show anything if search is completely empty

        return (
            <div className="bg-white rounded-xl border border-black/8 shadow-sm p-6 mt-8 text-center max-w-2xl mx-auto">
                <p className="text-sm text-black/55">{term('no-attested-data', { q: joined })}</p>
                <Link to={`/root/${joined}`} className="text-xs font-semibold text-[#1034A6] mt-2 block hover:underline">
                    {term('view-root-anyway')}
                </Link>
            </div>
        );
    }

    return (
        <div className="bg-white rounded-xl border border-black/8 shadow-sm overflow-hidden mt-8 max-w-7xl mx-auto">
            <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[900px]">
                    <thead>
                        <tr className="bg-black/5 border-b border-black/10 text-black/40">
                            <th className="px-4 py-3 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap min-w-[100px]">{term('root')}</th>
                            <th className="px-4 py-3 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">{term('class')}</th>
                            {visibleFormLabels.map(f => (
                                <th key={f} className="px-4 py-3 text-[10px] font-bold tracking-wider">{f}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rootRows.map(({ rootObj, strength, weakClass, rowsData }) => {
                            const strengthLabel = strength.toUpperCase();

                            return (
                                <tr key={rootObj.id || rootObj.consonants} className="hover:bg-black/1 transition-colors border-b border-black/5 last:border-0">
                                    <td className="px-4 py-4 whitespace-nowrap">
                                        <Link to={`/root/${rootObj.id || rootObj.consonants}`} className="font-serif font-bold text-xl text-black hover:underline">
                                            {rootObj.consonants}
                                        </Link>
                                    </td>
                                    <td className="px-4 py-4 whitespace-nowrap">
                                        <span className="inline-flex items-center text-[10px] bg-black/5 px-2 py-1 rounded text-black/50 font-bold tracking-wider gap-1.5 leading-none">
                                            {strength !== 'geminated' && <span>{strengthLabel}</span>}
                                            {weakClass && <span>• {term(weakClass).toUpperCase()}</span>}
                                            {strength === 'geminated' && <span>• {term('geminated').toUpperCase()}</span>}
                                        </span>
                                    </td>
                                    {visibleFormLabels.map(fl => {
                                        const rData = rowsData.find((r: MarkedVerbForm) => r.form === fl);
                                        return (
                                            <td key={fl} className="px-4 py-4 text-sm font-serif min-w-[60px]">
                                                {rData ? <MarkedCell data={rData.perfect} /> : '—'}
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// ── Root radical slot ──────────────────────────────────────────────────────
function RootRadicalsInput({
    label, values, onChange,
}: {
    label: string;
    values: string[];
    onChange: (i: number, v: string) => void;
}) {
    return (
        <div className="flex flex-col items-center">
            <p className="text-xs font-medium text-black mb-2">{label}</p>
            <div className="flex gap-2">
                {values.map((v, i) => (
                    <input
                        key={i}
                        type="text"
                        maxLength={2}
                        value={v}
                        onChange={e => onChange(i, e.target.value)}
                        className="w-12 h-12 text-center bg-white border border-black/10 rounded-lg text-lg text-black font-serif shadow-sm focus:outline-none focus:border-[#1034A6] focus:ring-1 focus:ring-[#1034A6]"
                        placeholder="—"
                    />
                ))}
            </div>
        </div>
    );
}

const CREAM_RGBA = 'rgba(244,243,240,0.88)';

type SearchMode = 'root' | 'stem';

function SearchModeTabs({ mode }: { mode: SearchMode }) {
    const { term } = useLinguisticMode();
    const navigate = useNavigate();
    const isStem = mode === 'stem';

    return (
        <div className="flex justify-center mb-6">
            <div className="relative grid w-full max-w-[340px] grid-cols-2 rounded-full border border-black/10 bg-white/80 p-1 shadow-sm overflow-hidden">
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.125rem)] rounded-full bg-[#1034A6] shadow-sm transition-transform duration-300 ease-out"
                    style={{ transform: isStem ? 'translateX(100%)' : 'translateX(0)' }}
                />
                <button
                    type="button"
                    onClick={() => navigate('/root-search')}
                    aria-pressed={mode === 'root'}
                    className="relative z-10 px-4 py-2 text-sm font-medium rounded-full text-center transition-colors duration-300"
                    style={{ color: mode === 'root' ? 'white' : 'rgba(0,0,0,0.65)' }}
                >
                    {term('root-search')}
                </button>
                <button
                    type="button"
                    onClick={() => navigate('/root-search?mode=stem')}
                    aria-pressed={mode === 'stem'}
                    className="relative z-10 px-4 py-2 text-sm font-medium rounded-full text-center transition-colors duration-300"
                    style={{ color: mode === 'stem' ? 'white' : 'rgba(0,0,0,0.65)' }}
                >
                    {term('stem-search')}
                </button>
            </div>
        </div>
    );
}

function SearchPageShell({ children }: { children: React.ReactNode }) {
    return (
        <div style={{
            background: `linear-gradient(${CREAM_RGBA}, ${CREAM_RGBA}), url("/bg-pattern.webp") center/cover no-repeat`,
            minHeight: 'calc(100vh - 56px)',
        }}>
            <div className="max-w-6xl mx-auto px-7 sm:px-8 py-8 animate-fade-in">
                {children}
            </div>
        </div>
    );
}

function RootSearchPanelContent() {
    const { term } = useLinguisticMode();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    // Parse filters from URL
    const parseRadicals = () => {
        const rads = Array(MAX_RADICALS).fill('');
        for (let i = 0; i < MAX_RADICALS; i++) {
            rads[i] = searchParams.get(`r${i + 1}`) || '';
        }
        return rads;
    };

    const [rootRadicals, setRootRadicals] = useState<string[]>(parseRadicals());
    const [searchedRadicals, setSearchedRadicals] = useState<string[]>(parseRadicals());
    const [hasSearched, setHasSearched] = useState(false);
    const [extraRoots, setExtraRoots] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);

    // Sync with URL changes (e.g., back navigation)
    useEffect(() => {
        const rads = parseRadicals();
        setRootRadicals(rads);
        setSearchedRadicals(rads);
        const hasContent = rads.some(r => r.trim() !== '');

        if (hasContent) {
            setHasSearched(true);
            setLoading(true);
            const joined = rads.filter(Boolean).join('-');
            document.title = `${term('root-search')}: ${joined} | Il-Miġma'`;

            apiSearchRoots(rads)
                .then(res => setExtraRoots(res.roots))
                .catch(() => setExtraRoots([]))
                .finally(() => setLoading(false));
        } else {
            setHasSearched(false);
            setExtraRoots([]);
            document.title = `${term('root-search')} | Il-Miġma'`;
        }
    }, [searchParams, term]);

    const handleSearch = (e?: React.FormEvent) => {
        if (e) e.preventDefault();

        // Sync to URL
        const params = new URLSearchParams();
        rootRadicals.forEach((rad, i) => {
            if (rad.trim()) params.set(`r${i + 1}`, rad.trim());
        });

        // Use Navigate instead of direct history manipulation so router knows
        const query = params.toString();
        navigate(query ? `/root-search?${query}` : '/root-search');
        setSearchedRadicals([...rootRadicals]);
        setHasSearched(true);
    };

    // Global Enter key listener for root search
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Enter') {
                const target = e.target as HTMLElement;
                const isFormInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);

                // Allow enter to trigger search if not focused on another interactive element,
                // OR if focused on one of the root radical inputs.
                if (!isFormInput || target.closest('.root-radical-input-group')) {
                    e.preventDefault();
                    handleSearch();
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [rootRadicals]);

    const handleRootRadicalChange = (index: number, val: string) => {
        const newRads = [...rootRadicals];
        newRads[index] = val.toLowerCase().trim().normalize('NFC');
        setRootRadicals(newRads);
    };

    return (
        <>
            <h1 className="text-3xl font-serif font-bold text-black mb-2 text-center">
                {term('root-search')}
            </h1>
            <p className="text-sm text-black/60 mb-8 max-w-2xl mx-auto text-center leading-relaxed">
                {term('root-search-desc')}
            </p>

            {/* Horizontal Filter Bar */}
            <div className="bg-[#F4F3F0] border border-border rounded-xl p-6 shadow-sm max-w-2xl mx-auto mb-8">
                <form onSubmit={handleSearch} className="root-radical-input-group flex flex-col items-center gap-6">
                    <RootRadicalsInput
                        label={term('root-radicals')}
                        values={rootRadicals}
                        onChange={handleRootRadicalChange}
                    />

                    <div className="flex gap-3">
                        <button
                            type="button"
                            onClick={() => {
                                setRootRadicals(Array(MAX_RADICALS).fill(''));
                                navigate('/root-search');
                                setHasSearched(false);
                                setExtraRoots([]);
                            }}
                            className="px-4 py-2 text-sm font-medium text-black/60 bg-white border border-border rounded-md hover:bg-black/5 transition-colors"
                        >
                            {term('clear')}
                        </button>
                        <button
                            type="submit"
                            className="bg-[#1034A6] text-white px-8 py-2 rounded-md font-medium text-sm hover:bg-[#1034A6]/90 transition-colors shadow-sm"
                        >
                            {term('search-roots')}
                        </button>
                    </div>
                </form>
            </div>

            {/* Results Area (Full Width) */}
            {loading ? (
                <div className="flex justify-center py-12">
                    <Spinner />
                </div>
            ) : hasSearched && (
                <RootResultView rootRadicals={searchedRadicals} extraRoots={extraRoots} />
            )}
        </>
    );
}

function StemSearchPanelContent() {
    const { term } = useLinguisticMode();
    const { language } = useLanguage();
    const { hideTheoreticalForms } = useHideTheoreticalForms();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    const [q, setQ] = useState(searchParams.get('q') || '');
    const [results, setResults] = useState<SearchResult[]>([]);
    const [loading, setLoading] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);
    const [showAffixGuide, setShowAffixGuide] = useState(false);

    useEffect(() => {
        const query = searchParams.get('q') || '';
        let cancelled = false;

        setQ(query);
        setLoading(true);

        (async () => {
            try {
                const res = await apiSearch(query, { zokk: true, limit: 50 });
                if (cancelled) return;
                setResults(res.results);
                setHasSearched(true);
            } catch (err) {
                if (cancelled) return;
                console.error('Stem search failed:', err);
                setResults([]);
                setHasSearched(true);
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        })();

        document.title = query ? `${term('stem-search')}: ${query} | Il-Miġma'` : `${term('stem-search')} | Il-Miġma'`;

        return () => {
            cancelled = true;
        };
    }, [searchParams, term]);

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault();
        const params = new URLSearchParams();
        params.set('mode', 'stem');
        if (q.trim()) params.set('q', q.trim());
        navigate(`/root-search?${params.toString()}`);
    };

    return (
        <>
            <h1 className="text-3xl font-serif font-bold text-black mb-2 text-center">
                {term('stem-search')}
            </h1>
            <p className="text-sm text-black/60 mb-8 max-w-2xl mx-auto text-center leading-relaxed">
                {term('stem-search-desc')}
            </p>

            <div className="max-w-2xl mx-auto mb-6">
                <form onSubmit={handleSearch} className="relative group">
                    <input
                        type="text"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder={term('search-stems-placeholder')}
                        className="w-full bg-white border border-black/10 rounded-2xl px-6 py-4 pl-14 text-lg font-serif shadow-sm focus:outline-none focus:ring-2 focus:ring-[#1034A6]/20 focus:border-[#1034A6] transition-all"
                    />
                    <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-black/20 group-focus-within:text-[#1034A6] transition-colors" size={24} />
                    <button
                        type="submit"
                        className="absolute right-3 top-1/2 -translate-y-1/2 bg-[#1034A6] text-white px-6 py-2 rounded-xl font-medium text-sm hover:bg-[#1034A6]/90 transition-colors shadow-sm"
                    >
                        {term('search')}
                    </button>
                </form>
                <div className="mt-3 flex justify-center">
                    <button
                        type="button"
                        onClick={() => setShowAffixGuide((prev) => !prev)}
                        aria-expanded={showAffixGuide}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1034A6] hover:underline"
                    >
                        <BookOpen size={14} />
                        <span>
                            {language === 'mt'
                                ? 'Gwida għat-Tneħħija tal-Affissi miż-Zokk'
                                : 'Stem Stripping & Affix Guide'}
                        </span>
                        <ChevronDown
                            size={14}
                            className={`transition-transform duration-200 ${showAffixGuide ? 'rotate-180' : ''}`}
                        />
                    </button>
                </div>
            </div>

            {showAffixGuide && (
                <section
                    aria-label={language === 'mt' ? 'Gwida tal-Affissi taż-Zokk' : 'Stem Stripping & Affix Guide'}
                    className="max-w-4xl mx-auto mb-10 rounded-2xl border border-black/8 bg-white/85 backdrop-blur-sm p-6 shadow-sm"
                >
                    <p className="text-xs text-black/65 leading-relaxed mb-4">
                        {language === 'mt'
                            ? "Il-kliem mhux Semitiku juża zokk kanoniku (-zokk-) għat-tfittxija. Forom relatati jistgħu jaqsmu l-istess zokk tal-familja anki meta l-analiżi tal-affissi tagħhom tkun differenti."
                            : "Non-Semitic loanwords use a canonical hyphen-delimited searchable stem (-stem-). Related forms can share a human-reviewed family stem even when their individual affix analyses differ."}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {STEM_STRIPPING_AFFIX_GROUPS.map((group) => (
                            <div key={group.id} className="rounded-xl border border-black/6 bg-[#faf8f4] p-4">
                                <h2 className="text-xs font-bold uppercase tracking-wider text-[#1034A6] mb-1">
                                    {language === 'mt' ? group.titleMt : group.titleEn}
                                </h2>
                                <p className="text-[11px] text-black/60 mb-3 leading-relaxed">
                                    {language === 'mt' ? group.summaryMt : group.summaryEn}
                                </p>
                                <div className="space-y-2">
                                    {group.rules.map((rule) => (
                                        <div key={rule.affix} className="text-xs border-t border-black/5 pt-2 first:border-t-0 first:pt-0">
                                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                                                <code className="font-mono font-semibold text-black bg-black/5 px-1.5 py-0.5 rounded">
                                                    {rule.affix}
                                                </code>
                                                <span className="text-[11px] text-black/55">
                                                    {language === 'mt' ? rule.descriptionMt : rule.descriptionEn}
                                                </span>
                                            </div>
                                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                                                {rule.examples.slice(0, 4).map((ex) => (
                                                    <Link
                                                        key={`${ex.headword}-${ex.stem}`}
                                                        to={`/stem/${encodeURIComponent(ex.stem)}`}
                                                        className="inline-flex items-center gap-1 rounded-full bg-white border border-black/8 px-2 py-0.5 text-[11px] text-black/75 hover:border-[#1034A6]/40 hover:text-[#1034A6]"
                                                    >
                                                        <span>{ex.headword}</span>
                                                        <span className="opacity-45">→</span>
                                                        <span className="font-mono font-medium">{ex.stem}</span>
                                                    </Link>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {loading ? (
                <div className="flex justify-center py-12">
                    <Spinner />
                </div>
            ) : hasSearched && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {results.length > 0 ? (
                        results.map((res) => (
                            <Link
                                key={res.id}
                                to={res.zokk_morphology ? `/stem/${res.zokk_morphology.stem_string}` : `/entry/${res.id}`}
                                className="bg-white rounded-2xl border border-black/5 p-6 shadow-sm hover:shadow-md hover:border-[#1034A6]/20 transition-all group"
                            >
                                <div className="flex justify-between items-start mb-2">
                                    <h3 className="text-xl font-serif font-bold text-black group-hover:text-[#1034A6] transition-colors line-break-anywhere">
                                        {hideTheoreticalForms ? stripTheoreticalPrefix(res.headword) : res.headword}
                                    </h3>
                                    <span className="text-[10px] font-bold uppercase tracking-tighter text-black/30 bg-black/5 px-2 py-0.5 rounded">
                                        {term(res.pos || 'unknown')}
                                    </span>
                                </div>
                                <p className="text-sm text-black/60 line-clamp-2 italic font-serif">
                                    "{language === 'mt' && res.definition_mt ? res.definition_mt : res.definition_en}"
                                </p>
                                {res.zokk_morphology && (
                                    <div className="mt-4 pt-4 border-t border-black/5 flex flex-wrap gap-4 text-[11px] font-medium text-black/40 uppercase tracking-wider">
                                        <div>
                                            <span className="opacity-50 mr-1">{term('stem')}:</span>
                                            <span className="text-black/60">{formatStemDisplay(res.zokk_morphology.stem_string)}</span>
                                        </div>
                                        <div>
                                            <span className="opacity-50 mr-1">{term('class')}:</span>
                                            <span className="text-black/60">-{res.zokk_morphology.class_type}</span>
                                        </div>
                                        {res.zokk_morphology.is_hybrid && !hideTheoreticalForms && (
                                            <div className="text-[#1034A6]/60 font-bold">
                                                ✦ {term('hybrid')}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </Link>
                        ))
                    ) : (
                        <div className="col-span-full py-12 text-center bg-white/50 backdrop-blur-sm rounded-3xl border border-white/40 shadow-sm">
                            <p className="text-black/40 italic">{term('no-stems-found')}</p>
                        </div>
                    )}
                </div>
            )}
        </>
    );
}

export function RootSearch() {
    const [searchParams] = useSearchParams();
    const mode = searchParams.get('mode') === 'stem' ? 'stem' : 'root';

    return (
        <SearchPageShell>
            <SearchModeTabs mode={mode} />
            {mode === 'stem' ? <StemSearchPanelContent /> : <RootSearchPanelContent />}
        </SearchPageShell>
    );
}
