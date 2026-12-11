import React from 'react';
import { ArrowRight, Info } from 'lucide-react';
import { useLinguisticMode } from '@/contexts/LinguisticModeContext';
import type { Etymology } from '@/types';
import {
    formatEtymologyConnector,
    formatEtymologyRelationship,
    isConjunctiveEtymologyRelationship,
    normalizeDictionaryEtymologyChain,
} from './etymology';

interface EtymologyChainProps {
    etymologies: Etymology[];
}

const LANGUAGE_COLORS: Record<string, { bg: string; text: string }> = {
    Arabic: { bg: 'bg-emerald-50', text: 'text-emerald-800' },
    Sicilian: { bg: 'bg-orange-50', text: 'text-orange-800' },
    Italian: { bg: 'bg-blue-50', text: 'text-blue-800' },
    Latin: { bg: 'bg-purple-50', text: 'text-purple-800' },
    French: { bg: 'bg-sky-50', text: 'text-sky-800' },
    English: { bg: 'bg-gray-100', text: 'text-gray-700' },
    Spanish: { bg: 'bg-yellow-50', text: 'text-yellow-800' },
    Berber: { bg: 'bg-amber-50', text: 'text-amber-800' },
    Greek: { bg: 'bg-indigo-50', text: 'text-indigo-800' },
    Uncertain: { bg: 'bg-gray-100', text: 'text-gray-500' },
};

export function EtymologyChain({ etymologies }: EtymologyChainProps) {
    const { term } = useLinguisticMode();
    if (!etymologies?.length) return null;

    return (
        <div className="space-y-4">
            {etymologies.map((ety) => (
                <div key={ety.id} className="space-y-2">
                    {/* Chain nodes */}
                    <div className="flex flex-wrap items-center gap-2">
                        {normalizeDictionaryEtymologyChain(ety.chain).map((node, i, nodes) => {
                            const colors = LANGUAGE_COLORS[node.language] ?? LANGUAGE_COLORS.Uncertain;
                            const nextNode = nodes[i + 1];
                            const nextIsConjunctive = isConjunctiveEtymologyRelationship(nextNode?.relationship);
                            return (
                                <React.Fragment key={i}>
                                    <div className={`rounded-lg border px-3 py-2 min-w-[96px] ${colors.bg} border-current/10`}>
                                        {node.relationship && !isConjunctiveEtymologyRelationship(node.relationship) && (
                                            <div className="text-[10px] uppercase tracking-wider font-semibold mb-0.5 text-[#A07030]/75">
                                                {formatEtymologyRelationship(node.relationship, (key) => term(key))}
                                            </div>
                                        )}
                                        <div className={`text-[10px] uppercase tracking-wider font-semibold mb-0.5 ${colors.text} opacity-70`}>
                                            {node.language}
                                        </div>
                                        <div className={`font-serif text-sm font-semibold ${colors.text}`}>
                                            <em>{node.term || node.form}</em>
                                        </div>
                                        {node.pronunciation && (
                                            <div className="text-[11px] text-gray-500 mt-0.5">({node.pronunciation})</div>
                                        )}
                                        {(node.definition || node.meaning) && (
                                            <div className="text-[11px] text-gray-500 mt-0.5">"{node.definition || node.meaning}"</div>
                                        )}
                                        {node.script && (
                                            <div className="font-arabic text-base leading-tight text-right mt-0.5">
                                                {node.script}
                                            </div>
                                        )}
                                        {node.time_period && (
                                            <div className="text-[10px] text-gray-400 mt-0.5">{node.time_period}</div>
                                        )}
                                    </div>
                                    {i < nodes.length - 1 && (
                                        nextIsConjunctive ? (
                                            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#A07030] shrink-0 px-1">
                                                {formatEtymologyConnector(nextNode?.relationship, (key) => term(key))}
                                            </span>
                                        ) : (
                                            <ArrowRight size={14} className="text-[#A07030] shrink-0" />
                                        )
                                    )}
                                </React.Fragment>
                            );
                        })}

                        {/* Final arrow to Maltese */}
                        <ArrowRight size={14} className="text-[#A07030] shrink-0" />
                        <div className="rounded-lg border border-[#1034A6]/20 bg-[#1034A6]/5 px-3 py-2">
                            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#1034A6]/60 mb-0.5">
                                {term('maltese')}
                            </div>
                            <div className="font-serif text-sm font-bold text-[#1034A6]">
                                ← {term('this-word')}
                            </div>
                        </div>
                    </div>

                    {/* Notes */}
                    {ety.notes && (
                        <p className="text-xs text-text-muted bg-surface-soft border border-border-light rounded px-3 py-2 leading-relaxed flex gap-2">
                            <Info size={12} className="text-[#A07030] mt-0.5 shrink-0" />
                            {ety.notes}
                        </p>
                    )}
                </div>
            ))}
        </div>
    );
}
