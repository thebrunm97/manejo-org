import React from 'react';
import { MapPin, X } from 'lucide-react';

interface CampoLocaisProps {
    locais: string[];
    onChange: (locais: string[]) => void;
    onOpen: () => void;
    label?: string;
    dica?: string;
}

/** Talhões e canteiros escolhidos; tocar abre a lista da propriedade. */
const CampoLocais: React.FC<CampoLocaisProps> = ({ locais, onChange, onOpen, label = 'Talhões / Canteiros', dica }) => (
    <div>
        <span className="block text-sm font-semibold text-slate-900 mb-1.5">{label}</span>
        <div className="flex flex-wrap gap-2 p-2 border border-dashed border-slate-300 rounded-xl items-center">
            {locais.map(local => (
                <span key={local} className="inline-flex max-w-full items-center pl-4 rounded-full text-sm font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                    <span className="min-w-0 break-words py-1.5">{local}</span>
                    <button
                        type="button"
                        aria-label={`Remover ${local}`}
                        onClick={() => onChange(locais.filter(x => x !== local))}
                        className="inline-flex shrink-0 items-center justify-center h-11 w-11 rounded-full text-emerald-700 hover:bg-emerald-200"
                    >
                        <X size={16} />
                    </button>
                </span>
            ))}
            <button
                type="button"
                onClick={onOpen}
                className="inline-flex min-h-11 items-center gap-2 px-3 rounded-lg text-left text-sm font-medium text-slate-700 hover:bg-white"
            >
                <MapPin size={20} className="shrink-0 text-emerald-700" />
                {locais.length === 0 ? 'Escolher talhão ou canteiro' : 'Mudar'}
            </button>
        </div>
        {dica && <p className="mt-1 text-xs text-slate-600">{dica}</p>}
    </div>
);

export default CampoLocais;
