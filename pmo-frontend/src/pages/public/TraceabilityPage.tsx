import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { 
    Sprout, 
    MapPin, 
    Loader2, 
    AlertCircle, 
    Leaf,
    Calendar,
    Quote,
} from 'lucide-react';
import { getTraceDataByCode } from '../../services/traceabilityService';
import { TraceData } from '../../types/TraceabilityTypes';
import { cn } from '../../utils/cn';
import { formatDateBR } from '../../utils/formatters';
import { useIntersectionObserver } from '../../hooks/useIntersectionObserver';

const RevealSection: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => {
    const [ref, isVisible] = useIntersectionObserver(0.1);
    return (
        <div 
            ref={ref as any} 
            className={cn("animate-reveal", isVisible && "active", className)}
        >
            {children}
        </div>
    );
};

// O sistema não confere certificação. A modalidade é a que o produtor informou, e
// a página não pode apresentá-la como selo nem garantia a quem compra.
const MODALIDADES: Record<string, string> = {
    ORGANICO: 'Orgânico',
    TRANSICAO: 'Em transição para orgânico',
    CONVENCIONAL: 'Convencional',
};

const TraceabilityPage: React.FC = () => {
    const { codigoLote } = useParams<{ codigoLote: string }>();
    const [data, setData] = useState<TraceData | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const loadData = async () => {
            if (!codigoLote) return;
            try {
                const traceData = await getTraceDataByCode(codigoLote);
                if (traceData) {
                    setData(traceData);
                } else {
                    setError('Lote não encontrado ou dados indisponíveis.');
                }
            } catch (err) {
                console.error(err);
                setError('Erro ao carregar dados de rastreabilidade.');
            } finally {
                setLoading(false);
            }
        };

        loadData();
    }, [codigoLote]);

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
                <Loader2 className="w-10 h-10 text-emerald-700 animate-spin mb-3" />
                <p className="text-stone-600 text-sm font-medium">Carregando informações do lote...</p>
            </div>
        );
    }

    if (error || !data) {
        return (
            <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
                <div className="max-w-sm w-full bg-white rounded-2xl border border-stone-200 p-8">
                    <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-5 border border-red-200">
                        <AlertCircle size={32} />
                    </div>
                    <h1 className="font-outfit text-2xl font-bold text-stone-900 mb-2">Lote não localizado</h1>
                    <p className="text-sm text-stone-600 mb-6 leading-relaxed">
                        Não conseguimos encontrar a história deste alimento para o código <span className="font-mono font-bold text-stone-900">{codigoLote}</span>.
                    </p>
                    <button 
                        onClick={() => window.location.reload()}
                        className="w-full min-h-11 px-6 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-sm font-semibold transition-colors"
                    >
                        Tentar Novamente
                    </button>
                </div>
            </div>
        );
    }

    const { lote, propriedade, historico_manejo } = data;
    const modalidade = MODALIDADES[propriedade.modalidade_predominante] ?? 'Não informado';

    return (
        <div className="min-h-screen bg-slate-50 font-sans text-stone-900 overflow-x-hidden">
            {/* 1. Cabeçalho */}
            <header className="border-b border-stone-200 bg-white py-12 px-4 sm:px-8">
                <RevealSection className="max-w-3xl mx-auto text-center">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1 mb-4 border border-emerald-200 bg-emerald-50 rounded-full text-xs font-bold uppercase tracking-wider text-emerald-800">
                        Origem Registrada
                    </div>
                    
                    <h1 className="font-outfit text-4xl sm:text-5xl font-bold text-stone-900 tracking-tight mb-3">
                        {lote.cultura}
                    </h1>
                    
                    <div className="flex items-center justify-center gap-2 text-stone-600 text-sm font-medium">
                        <Calendar size={16} className="text-emerald-700" />
                        <span>Colheita: {formatDateBR(lote.data_colheita, { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                    </div>
                </RevealSection>
            </header>

            {/* 2. Detalhes do lote e propriedade */}
            <main className="max-w-4xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-10">
                <RevealSection className="grid md:grid-cols-12 gap-5 items-stretch">
                    {/* Identificador do Lote */}
                    <div className="md:col-span-5 bg-white p-6 rounded-2xl border border-stone-200 flex flex-col">
                        <div className="w-12 h-12 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl flex items-center justify-center mb-5">
                            <Sprout size={24} />
                        </div>
                        <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-1">Identificador Único</p>
                        <h2 className="font-outfit text-2xl font-bold text-stone-900 mb-5 break-words">{lote.codigo_lote}</h2>
                        
                        <div className="mt-auto pt-4 border-t border-stone-200 flex justify-between items-center text-sm">
                            <span className="font-medium text-stone-500">Variedade</span>
                            <span className="font-semibold text-stone-900">{lote.cultura}</span>
                        </div>
                    </div>

                    {/* Propriedade */}
                    <div className="md:col-span-7 bg-white p-6 rounded-2xl border border-stone-200 flex flex-col justify-between">
                        <div>
                            <div className="flex items-start gap-3 mb-4">
                                <div className="p-2.5 rounded-xl bg-stone-100 text-emerald-700 shrink-0">
                                    <MapPin size={20} />
                                </div>
                                <div>
                                    <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-0.5">Local de Produção</p>
                                    <h3 className="font-outfit text-2xl font-bold text-stone-900 leading-tight">
                                        {propriedade.cidade}{propriedade.cidade && propriedade.uf ? ', ' : ''}{propriedade.uf}
                                        {!propriedade.cidade && !propriedade.uf && 'Localização não informada'}
                                    </h3>
                                </div>
                            </div>
                            <p className="text-sm leading-relaxed text-stone-600 border-l-2 border-emerald-700/30 pl-4 py-1">
                                "Aqui, cada semente é cuidada com o respeito que a natureza exige."
                            </p>
                        </div>
                        
                        <div className="mt-5 bg-stone-50 p-4 rounded-xl border border-stone-200">
                            <p className="text-[11px] font-bold text-stone-500 uppercase tracking-wider mb-0.5">Manejo informado pelo produtor</p>
                            <p className="text-sm font-bold text-stone-900">{modalidade}</p>
                        </div>
                    </div>
                </RevealSection>

                {/* 3. História do Cultivo */}
                <section>
                    <RevealSection className="mb-6">
                        <p className="text-xs font-bold text-emerald-700 uppercase tracking-wider mb-1">Histórico</p>
                        <h2 className="font-outfit text-2xl sm:text-3xl font-bold text-stone-900">História do Cultivo</h2>
                    </RevealSection>

                    <div className="space-y-3">
                        {historico_manejo && historico_manejo.map((item, index) => (
                            <RevealSection key={index} className="grid grid-cols-1 sm:grid-cols-[130px_1fr] gap-1 sm:gap-5 items-start">
                                <time className="text-xs font-semibold text-stone-500 sm:pt-4">
                                    {formatDateBR(item.data, { day: '2-digit', month: '2-digit', year: 'numeric' })}
                                </time>
                                <div className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
                                    <h3 className="font-outfit text-lg font-bold text-stone-900">{item.atividade}</h3>
                                    <p className="mt-1 text-sm text-stone-600">{item.produto}</p>
                                </div>
                            </RevealSection>
                        ))}
                    </div>
                </section>

                {/* 4. Rodapé informativo */}
                <RevealSection className="p-6 sm:p-8 bg-white border border-stone-200 rounded-2xl text-center">
                    <div className="w-12 h-12 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-2xl flex items-center justify-center mx-auto mb-4">
                        <Leaf size={24} />
                    </div>
                    <h2 className="font-outfit text-xl font-bold text-stone-900 mb-2">Do Campo até Você</h2>
                    <p className="text-sm text-stone-600 leading-relaxed max-w-xl mx-auto mb-4">
                        <Quote className="inline-block w-4 h-4 text-stone-400 mr-1 -mt-0.5" aria-hidden />
                        As informações desta página foram registradas pelo produtor no Manejo<span className="font-bold text-emerald-700">ORG</span>. Elas mostram a história do cultivo e não substituem o certificado orgânico.
                    </p>
                    <p className="text-xs font-semibold text-stone-500">
                        Manejo<span className="text-emerald-700">ORG</span>
                    </p>
                </RevealSection>
            </main>
        </div>
    );
};

export default TraceabilityPage;
