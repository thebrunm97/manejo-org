import React from 'react';
import { Leaf, Edit } from 'lucide-react';

interface PlanoAtualCardProps {
    nomePlano: string | null;
    versao?: number;
    status?: string;
    onVer: () => void;
    onEditar: () => void;
}

const PlanoAtualCard: React.FC<PlanoAtualCardProps> = ({
    nomePlano,
    versao = 1,
    status = 'Em andamento',
    onVer,
    onEditar,
}) => {
    return (
        <div data-guia="plano-atual" className="bg-white rounded-2xl border border-stone-200 p-5 lg:p-6 transition-colors hover:border-stone-400 relative overflow-hidden flex flex-col h-full min-h-[200px]">
            {/* Header: Icon + Label */}
            <div className="flex items-center gap-3 mb-5">
                <div className="p-2.5 bg-emerald-50 border border-emerald-200/70 rounded-xl text-emerald-700">
                    <Leaf size={20} />
                </div>
                <span className="text-[11px] font-bold text-stone-600 tracking-wider uppercase bg-stone-100 px-2.5 py-1 rounded-lg">
                    PLANO ATUAL
                </span>
            </div>

            {/* Content */}
            {nomePlano ? (
                <div className="flex flex-col flex-1">
                    <h3 className="font-outfit text-xl sm:text-2xl font-bold text-stone-900 leading-tight mb-2 break-words">
                        {nomePlano}
                    </h3>

                    <div className="text-sm text-stone-600 mb-6 flex items-center gap-2 font-medium">
                        <span className="font-mono font-semibold text-stone-700">v{versao}</span>
                        <span className="text-stone-300">•</span>
                        <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-600 block" />
                            <span>{status}</span>
                        </div>
                    </div>

                    {/* Footer: Buttons */}
                    <div className="mt-auto flex gap-2">
                        <button
                            onClick={onVer}
                            className="flex-1 min-h-11 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold px-4 rounded-lg transition-colors"
                        >
                            Ver Plano
                        </button>
                        <button
                            onClick={onEditar}
                            className="min-h-11 min-w-11 flex items-center justify-center text-stone-700 hover:text-stone-900 hover:bg-stone-100 rounded-lg transition-colors border border-stone-300"
                            aria-label="Editar plano"
                        >
                            <Edit size={18} />
                        </button>
                    </div>
                </div>
            ) : (
                <div className="flex-1 flex items-center justify-center text-stone-500 font-medium text-sm">
                    Nenhum plano selecionado
                </div>
            )}
        </div>
    );
};

export default PlanoAtualCard;
