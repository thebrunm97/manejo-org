import React, { useMemo, useState } from 'react';
import { 
    TrendingUp, 
    TrendingDown, 
    DollarSign, 
    Percent, 
    Calendar,
    ArrowUpRight,
    ArrowDownRight,
    ChevronDown,
    LayoutDashboard
} from 'lucide-react';
import { 
    BarChart, 
    Bar, 
    XAxis, 
    YAxis, 
    CartesianGrid, 
    Tooltip, 
    Legend, 
    ResponsiveContainer
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { useLancamentosDoAno } from '../hooks/financeiro/useLancamentosDoAno';
import { DIMENSOES, filtrarLinhas, FiltrosDeLucro, porMes, resumir } from '../domain/financeiro/lucro';
import { FiltrosLucro, ListaLucro } from '../components/Financeiro/LucroDetalhado';
import { useTransacoes } from '../hooks/financeiro/useTransacoes';
import TransacoesTable from '../components/Financeiro/TransacoesTable';
import TransacaoDialog from '../components/Financeiro/TransacaoDialog';
import { ProductTour } from '../components/Common/ProductTour';
import { CURRENCY_SYMBOL, dinheiro } from '../utils/currency';

const FinanceiroPage: React.FC = () => {
    const { currentPropriedade } = useAuth();
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
    const [isTransacaoModalOpen, setIsTransacaoModalOpen] = useState(false);
    
    const [filtros, setFiltros] = useState<FiltrosDeLucro>({});

    const { linhas, loading, error, refetch: refetchStats } = useLancamentosDoAno(currentPropriedade?.id, selectedYear);
    const filtradas = useMemo(() => filtrarLinhas(linhas, filtros), [linhas, filtros]);
    const summary = useMemo(() => resumir(filtradas), [filtradas]);
    const dataDRE = useMemo(() => porMes(filtradas), [filtradas]);
    const temFiltro = DIMENSOES.some(d => filtros[d]);

    // Um talhão de outra propriedade, ou sem lançamento no ano, deixaria a tela zerada.
    React.useEffect(() => { setFiltros({}); }, [currentPropriedade?.id, selectedYear]);

    const {
        transacoes,
        loading: loadingTransacoes,
        isOnline,
        refetch: refetchTransacoes
    } = useTransacoes(currentPropriedade?.id);

    // Conexão BI: Garante que os dados dos gráficos e DRE atualizem em sincronia com useTransacoes (Real-time / Auto-refresh)
    React.useEffect(() => {
        refetchStats();
    }, [transacoes, refetchStats]);

    // Os lançamentos se atualizam sozinhos; a recarga não pode fechar o tutorial no meio.
    const [carregou, setCarregou] = useState(false);
    React.useEffect(() => {
        if (!loading && !loadingTransacoes) setCarregou(true);
    }, [loading, loadingTransacoes]);

    // Com filtro, a lista de baixo mostra só o que entrou na conta.
    const transacoesVisiveis = useMemo(() => {
        if (!temFiltro) return transacoes;
        const ids = new Set(filtradas.map(l => l.transacaoId));
        return transacoes.filter(t => ids.has(t.id));
    }, [temFiltro, filtradas, transacoes]);

    const anoAtual = new Date().getFullYear();
    const years = Array.from({ length: anoAtual - 2023 }, (_, i) => anoAtual - i);

    if (error && linhas.length === 0) {
        return (
            <div className="p-6 text-center">
                <div className="bg-red-50 text-red-600 p-4 rounded-lg inline-block">
                    Erro ao carregar dados financeiros: {error}
                </div>
            </div>
        );
    }

    return (
        <div className="p-4 md:p-8 space-y-8 bg-slate-50 min-h-screen pb-20">
            <ProductTour tela="financeiro" ready={carregou} />
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="font-outfit text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight">Dashboard Financeiro (DRE)</h1>
                    <p className="text-stone-600 text-sm">Demonstrativo de Resultados da Fazenda: {currentPropriedade?.nome}</p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <button
                        data-guia="financeiro-nova"
                        onClick={() => setIsTransacaoModalOpen(true)}
                        className="flex min-h-11 items-center gap-2 px-4 bg-emerald-700 text-white text-sm font-semibold rounded-lg hover:bg-emerald-800 transition-colors flex-1 md:flex-none justify-center"
                    >
                        <DollarSign size={16} />
                        Nova Transação
                    </button>

                    <div className="relative inline-block">
                        <div data-guia="financeiro-ano" className="flex min-h-11 items-center gap-2 bg-white border border-stone-300 rounded-lg px-3">
                            <Calendar size={17} className="text-stone-500" />
                            <select 
                                value={selectedYear}
                                onChange={(e) => setSelectedYear(Number(e.target.value))}
                                className="bg-transparent border-none text-sm font-semibold text-stone-800 outline-none cursor-pointer pr-5 focus:ring-0"
                            >
                                {years.map(y => <option key={y} value={y}>{y}</option>)}
                            </select>
                            <ChevronDown size={14} className="text-stone-500 absolute right-3 pointer-events-none" />
                        </div>
                    </div>
                </div>
            </div>

            {/* Loading Overlay */}
            {loading && (
                <div className="fixed inset-0 bg-white/50 backdrop-blur-[1px] z-50 flex items-center justify-center">
                    <div className="flex flex-col items-center gap-2">
                        <div className="w-10 h-10 border-4 border-emerald-200 border-t-emerald-600 rounded-full animate-spin"></div>
                        <span className="text-sm font-medium text-slate-600">Atualizando dados...</span>
                    </div>
                </div>
            )}

            <FiltrosLucro linhas={linhas} filtros={filtros} onFiltros={setFiltros} />

            {/* Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <SummaryCard 
                    title="Receita Total" 
                    value={summary.totalReceitas} 
                    icon={<TrendingUp className="text-emerald-600" />}
                    colorClass="text-emerald-600"
                    trend="positivo"
                />
                <SummaryCard 
                    title="Despesa Total" 
                    value={summary.totalDespesas} 
                    icon={<TrendingDown className="text-rose-600" />}
                    colorClass="text-rose-600"
                    trend="negativo"
                />
                <SummaryCard 
                    title="Lucro Líquido" 
                    value={summary.lucroLiquido} 
                    icon={<DollarSign className={summary.lucroLiquido >= 0 ? "text-emerald-600" : "text-rose-600"} />}
                    colorClass={summary.lucroLiquido >= 0 ? "text-emerald-600" : "text-rose-600"}
                    trend={summary.lucroLiquido >= 0 ? "positivo" : "negativo"}
                />
                <SummaryCard 
                    title="Margem Líquida" 
                    value={summary.margemLiquida} 
                    isPercent
                    icon={<Percent className="text-indigo-600" />}
                    colorClass="text-indigo-600"
                    trend="neutro"
                />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Bar Chart - DRE Mensal */}
                <div className="lg:col-span-2 min-w-0 bg-white p-4 sm:p-6 rounded-2xl border border-stone-200">
                    <div className="flex items-center justify-between mb-6">
                        <h3 className="font-outfit text-base font-bold text-stone-900 flex items-center gap-2">
                            <LayoutDashboard size={18} className="text-emerald-700" />
                            Evolução Mensal ({CURRENCY_SYMBOL})
                        </h3>
                    </div>
                    <div className="h-[350px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={dataDRE} margin={{ top: 10, right: 0, left: 0, bottom: 20 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                <XAxis 
                                    dataKey="mes" 
                                    axisLine={false} 
                                    tickLine={false} 
                                    tick={{ fill: '#64748b', fontSize: 12 }} 
                                />
                                <YAxis 
                                    axisLine={false} 
                                    tickLine={false} 
                                    tick={{ fill: '#64748b', fontSize: 12 }}
                                    width={52}
                                    tickFormatter={(val: number) => Math.abs(val) >= 1000 ? `${(val / 1000).toLocaleString('pt-BR')} mil` : val.toLocaleString('pt-BR')}
                                />
                                <Tooltip 
                                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                                    formatter={(value: any) => dinheiro(Number(value))}
                                />
                                <Legend wrapperStyle={{ paddingTop: '20px' }} />
                                <Bar 
                                    name="Receitas" 
                                    dataKey="receitas" 
                                    fill="#22c55e" 
                                    radius={[4, 4, 0, 0]} 
                                    maxBarSize={24}
                                />
                                <Bar 
                                    name="Despesas" 
                                    dataKey="despesas" 
                                    fill="#ef4444" 
                                    radius={[4, 4, 0, 0]} 
                                    maxBarSize={24}
                                />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <ListaLucro linhas={linhas} filtros={filtros} onFiltros={setFiltros} />
            </div>

            {/* Tabela de Transações (Feed) */}
            <div className="mt-8">
                <TransacoesTable transacoes={transacoesVisiveis} loading={loadingTransacoes} isOnline={isOnline} />
            </div>

            {/* Modal de Nova Transação */}
            <TransacaoDialog
                open={isTransacaoModalOpen}
                onClose={() => setIsTransacaoModalOpen(false)}
                onSuccess={() => refetchTransacoes()}
            />
        </div>
    );
};

interface SummaryCardProps {
    title: string;
    value: number;
    icon: React.ReactNode;
    colorClass: string;
    trend: 'positivo' | 'negativo' | 'neutro';
    isPercent?: boolean;
}

const SummaryCard: React.FC<SummaryCardProps> = ({ title, value, icon, colorClass, trend, isPercent }) => {
    return (
        <div data-guia="financeiro-resumo" className="min-w-0 bg-white p-4 sm:p-5 rounded-2xl border border-stone-200 transition-colors hover:border-stone-400">
            <div className="flex items-center justify-between mb-4">
                <div className="p-2.5 bg-stone-100 rounded-xl">
                    {icon}
                </div>
                <div className={`p-1 rounded-full ${
                    trend === 'positivo' ? 'bg-emerald-50 text-emerald-700' : 
                    trend === 'negativo' ? 'bg-rose-50 text-rose-700' : 'bg-stone-100 text-stone-500'
                }`}>
                    {trend === 'positivo' ? <ArrowUpRight size={16} /> : 
                     trend === 'negativo' ? <ArrowDownRight size={16} /> : <div className="w-4 h-4" />}
                </div>
            </div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-stone-600 mb-1">{title}</h4>
            <p className={`font-outfit text-lg sm:text-xl break-words font-bold tracking-tight ${colorClass}`}>
                {isPercent ? `${value}%` : dinheiro(value)}
            </p>
        </div>
    );
};

export default FinanceiroPage;
