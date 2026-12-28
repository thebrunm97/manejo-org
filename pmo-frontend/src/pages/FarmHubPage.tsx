// src/pages/FarmHubPage.tsx
import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Home, MapPin, Layers, ArrowRight, CheckCircle2, Loader2, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Propriedade } from '../domain/pmo/pmoTypes';
import { cn } from '../utils/cn';
import { podeCriarPropriedade } from '../utils/limitesCultivo';
import { toast } from 'react-toastify';

const MODALITY_CONFIG = {
    ORGANICO: { label: 'Orgânico', bg: 'bg-emerald-100', text: 'text-emerald-800', dot: 'bg-emerald-500' },
    TRANSICAO: { label: 'Transição', bg: 'bg-amber-100', text: 'text-amber-800', dot: 'bg-amber-500' },
    CONVENCIONAL: { label: 'Convencional', bg: 'bg-slate-100', text: 'text-slate-700', dot: 'bg-slate-400' },
};

interface FarmCardProps {
    farm: Propriedade;
    isActive: boolean;
    onSelect: (farm: Propriedade) => void;
    isLoading: boolean;
}

const FarmCard: React.FC<FarmCardProps> = ({ farm, isActive, onSelect, isLoading }) => {
    const modality = MODALITY_CONFIG[farm.modalidade_predominante] ?? MODALITY_CONFIG.CONVENCIONAL;

    return (
        <button
            onClick={() => onSelect(farm)}
            disabled={isLoading}
            className={cn(
                "group relative w-full text-left bg-white rounded-2xl border p-6",
                "transition-colors disabled:opacity-60 disabled:cursor-not-allowed",
                isActive
                    ? "border-emerald-700 ring-2 ring-emerald-700/20"
                    : "border-stone-200 hover:border-stone-400"
            )}
        >
            {/* Active Badge */}
            {isActive && (
                <div className="absolute top-4 right-4 flex items-center gap-1.5 px-2.5 py-1 bg-emerald-700 text-white rounded-full text-xs font-semibold">
                    <CheckCircle2 size={12} />
                    Ativa
                </div>
            )}

            {/* Card Header */}
            <div className="flex items-start gap-3.5 mb-5">
                <div className={cn(
                    "w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border transition-colors",
                    isActive ? "bg-emerald-700 border-emerald-700 text-white" : "bg-stone-100 border-stone-200 text-stone-600 group-hover:bg-emerald-50 group-hover:border-emerald-200 group-hover:text-emerald-700"
                )}>
                    <Home size={22} />
                </div>
                <div className="min-w-0">
                    <h3 className="font-outfit text-lg font-bold text-stone-900 tracking-tight truncate">{farm.nome}</h3>
                    {farm.endereco_cadastral && (
                        <p className="text-sm text-stone-600 flex items-center gap-1 mt-0.5 truncate">
                            <MapPin size={12} className="shrink-0 text-stone-400" />
                            {farm.endereco_cadastral}
                        </p>
                    )}
                </div>
            </div>

            {/* Modality Badge */}
            <div className="flex items-center gap-2 mb-5">
                <span className={cn("flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold", modality.bg, modality.text)}>
                    <span className={cn("w-1.5 h-1.5 rounded-full", modality.dot)} />
                    {modality.label}
                </span>
                {farm.tem_producao_paralela && (
                    <span className="px-2.5 py-1 bg-sky-50 text-sky-800 rounded-full text-xs font-semibold">
                        Paralela
                    </span>
                )}
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-2 gap-3">
                <div className="bg-stone-50 border border-stone-200/80 rounded-xl p-3.5">
                    <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-1">Área</p>
                    <p className="font-outfit text-lg font-bold text-stone-900">
                        {farm.area_total_ha > 0 ? farm.area_total_ha.toLocaleString('pt-BR') : '—'}
                        <span className="font-sans text-xs font-semibold text-stone-500 ml-1">ha</span>
                    </p>
                </div>
                <div className="bg-stone-50 border border-stone-200/80 rounded-xl p-3.5">
                    <p className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-1">CAR</p>
                    <p className="text-sm font-semibold text-stone-700 truncate">{farm.car || '—'}</p>
                </div>
            </div>

            {/* CTA */}
            <div className={cn(
                "mt-5 flex items-center justify-between py-2.5 px-3.5 rounded-xl transition-colors",
                isActive
                    ? "bg-emerald-50 text-emerald-800"
                    : "bg-stone-100 text-stone-700 group-hover:bg-emerald-50 group-hover:text-emerald-800"
            )}>
                <span className="text-sm font-semibold">
                    {isLoading ? 'Entrando...' : isActive ? 'Dashboard desta fazenda' : 'Abrir fazenda'}
                </span>
                {isLoading
                    ? <Loader2 size={16} className="animate-spin" />
                    : <ArrowRight size={16} className="transition-transform group-hover:translate-x-1" />
                }
            </div>
        </button>
    );
};

const FarmHubPage: React.FC = () => {
    const navigate = useNavigate();
    const { allPropriedades, currentPropriedade, switchPropriedade, isLoadingRole, profile } = useAuth();
    const [selectingId, setSelectingId] = React.useState<number | null>(null);

    // If user ends up with only 1 or 0 properties, redirect to dashboard
    useEffect(() => {
        if (!isLoadingRole && allPropriedades.length === 1) {
            navigate('/dashboard', { replace: true });
        }
    }, [allPropriedades.length, isLoadingRole, navigate]);

    const handleSelect = async (farm: Propriedade) => {
        setSelectingId(farm.id);
        await switchPropriedade(farm);
        navigate('/dashboard', { replace: true });
    };

    const handleCreateNew = () => {
        const { can, message } = podeCriarPropriedade(profile, allPropriedades.length);
        if (!can) {
            toast.info(message, {
                position: "bottom-center",
                autoClose: 6000,
                hideProgressBar: false,
                closeOnClick: true,
                pauseOnHover: true,
                draggable: true,
                icon: <span>🌱</span>
            });
            return;
        }
        navigate('/onboarding');
    };

    if (isLoadingRole) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-slate-50">
                <Loader2 className="w-10 h-10 text-emerald-600 animate-spin" />
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 px-4 py-10 sm:py-12">
            <div className="max-w-5xl mx-auto">

                {/* Header */}
                <div className="text-center mb-10">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-emerald-50 border border-emerald-200 rounded-full text-xs font-bold uppercase tracking-wider text-emerald-800 mb-4">
                        <Layers size={14} />
                        Central de Propriedades
                    </div>
                    <h1 className="font-outfit text-3xl sm:text-4xl font-bold text-stone-900 tracking-tight mb-2">
                        Qual fazenda vamos gerenciar?
                    </h1>
                    <p className="text-sm sm:text-base text-stone-600 max-w-md mx-auto">
                        Selecione a propriedade para acessar seu dashboard, caderno de campo e mapa.
                    </p>

                    <button
                        onClick={handleCreateNew}
                        className="mt-6 inline-flex min-h-11 items-center gap-2 px-5 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold rounded-lg transition-colors"
                    >
                        <Plus size={18} />
                        Nova Propriedade
                    </button>
                </div>

                {/* Farm Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                    {allPropriedades.map(farm => (
                        <FarmCard
                            key={farm.id}
                            farm={farm}
                            isActive={currentPropriedade?.id === farm.id}
                            onSelect={handleSelect}
                            isLoading={selectingId === farm.id}
                        />
                    ))}
                </div>

                {allPropriedades.length === 0 && (
                    <div className="text-center py-14 px-6 bg-white rounded-2xl border-2 border-dashed border-stone-300">
                        <Home size={40} className="mx-auto text-stone-400 mb-3" />
                        <p className="text-sm text-stone-600 font-medium">Nenhuma propriedade cadastrada ainda.</p>
                    </div>
                )}
            </div>
        </div>
    );
};

export default FarmHubPage;
