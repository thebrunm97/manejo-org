import React, { useEffect, useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    RefreshCcw,
    DollarSign,
    Users,
    Database,
    AlertCircle,
    Eye,
    Loader2,
    CheckCircle2,
    XCircle,
    BookOpen,
    Timer,
    Search,
    Shield,
} from 'lucide-react';
import { supabase } from '../../supabaseClient';
import LogDetailsDialog, { LogData } from '../../components/admin/LogDetailsDialog';
import BotStatusCard from '../../components/admin/BotStatusCard';
import KnowledgeBaseTab from '../../components/admin/KnowledgeBaseTab';
import QueueDashboardTab from '../../components/admin/QueueDashboardTab';
import GuardrailsDashboardTab from '../../components/admin/GuardrailsDashboardTab';
import { BotStatus, fetchBotStatus } from '../../services/botStatusService';
import { cn } from '../../utils/cn';

// --- Types ---
interface DashboardStats {
    active_users_24h: number;
    total_cost_current_month: number;
    total_tokens_current_month: number;
    errors_today: number;
}

// KPI Card Component
const KpiCard = ({ title, value, icon, colorClass, subvalue }: any) => {
    const digitsCount = typeof value === 'string' || typeof value === 'number'
        ? String(value).replace(/[^0-9.,]/g, '').length
        : 0;

    let fontSizeClass = 'text-2xl md:text-4xl';
    if (digitsCount >= 9) {
        fontSizeClass = 'text-lg md:text-xl';
    } else if (digitsCount >= 6) {
        fontSizeClass = 'text-xl md:text-2xl';
    }

    return (
        <div className="bg-white rounded-2xl p-4 md:p-5 border border-stone-200 flex flex-col justify-between h-full min-w-0 hover:border-stone-400 transition-colors w-full">
            <div className="flex justify-between items-start mb-4">
                <span className="min-w-0 text-xs font-semibold text-stone-600 md:uppercase md:tracking-wider font-sans">
                    {title}
                </span>
                <div className={cn("hidden sm:block p-2.5 rounded-xl flex-shrink-0", colorClass)}>
                    {React.cloneElement(icon, { size: 18 })}
                </div>
            </div>
            <div className="overflow-hidden w-full truncate">
                <div 
                    className={cn(
                        "font-outfit font-bold text-stone-900 tracking-tight tabular-nums truncate w-full",
                        fontSizeClass
                    )}
                    title={String(value)}
                >
                    {value}
                </div>
                {subvalue && (
                    <div className="text-[11px] font-medium text-stone-500 mt-1.5 truncate w-full" title={String(subvalue)}>
                        {subvalue}
                    </div>
                )}
            </div>
        </div>
    );
};

// Mobile Log Card Component
const MobileLogCard = ({ log, onOpen }: { log: any, onOpen: (l: any) => void }) => (
    <div className="bg-white p-4 rounded-2xl border border-stone-200 mb-3 space-y-3 hover:border-stone-400 transition-colors">
        <div className="flex justify-between items-start">
            <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-emerald-700">
                    {log.acao.includes('IA') ? <Database size={18} /> : <DollarSign size={18} />}
                </div>
                <div>
                    <div className="font-outfit text-sm font-bold text-stone-900">{log.acao}</div>
                    <div className="text-[11px] font-medium text-stone-500">
                        {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(log.created_at))}
                    </div>
                </div>
            </div>
            <button 
                onClick={() => onOpen(log)}
                aria-label="Ver detalhes do log"
                className="flex h-11 w-11 shrink-0 items-center justify-center text-stone-700 bg-stone-100 rounded-lg hover:bg-emerald-700 hover:text-white transition-colors focus-visible:ring-2 focus-visible:ring-emerald-700 outline-none"
            >
                <Eye size={18} />
            </button>
        </div>
        
        <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="bg-stone-50 p-3 rounded-xl border border-stone-200/70">
                <span className="block text-[10px] text-stone-500 uppercase font-semibold tracking-wider mb-1">Modelo</span>
                <span className="text-xs font-bold text-stone-900 break-words">{log.modelo_ia || 'N/A'}</span>
            </div>
            <div className="bg-stone-50 p-3 rounded-xl border border-stone-200/70">
                <span className="block text-[10px] text-stone-500 uppercase font-semibold tracking-wider mb-1">Custo Est.</span>
                <span className="text-xs font-bold text-emerald-800 tabular-nums">${Number(log.custo_estimado).toFixed(4)}</span>
            </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-stone-200">
            <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">Tokens</span>
                <span className="text-sm font-bold text-stone-900 tabular-nums">{log.total_tokens?.toLocaleString()}</span>
            </div>
            <div className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold uppercase tracking-wider",
                log.status === 'success' ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-red-50 text-red-700 border border-red-200"
            )}>
                {log.status === 'success' ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                {log.status}
            </div>
        </div>
    </div>
);

const AdminDashboard = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const currentTab = searchParams.get('tab') || 'overview';
    
    // Tab mapping
    const tabMap: Record<string, number> = {
        'overview': 0,
        'finance': 1,
        'training': 2,
        'knowledge': 3,
        'queue': 4,
        'security': 5,
    };
    
    const tabValue = tabMap[currentTab] ?? 0;

    const [loading, setLoading] = useState(false);
    const [stats, setStats] = useState<DashboardStats | null>(null);
    const [auditLogs, setAuditLogs] = useState<any[]>([]);
    const [trainingLogs, setTrainingLogs] = useState<any[]>([]);
    const [botStatus, setBotStatus] = useState<BotStatus | null>(null);
    const [searchTerm, setSearchTerm] = useState('');

    // Modal State
    const [selectedLog, setSelectedLog] = useState<LogData | null>(null);
    const [modalOpen, setModalOpen] = useState(false);

    const fetchData = async () => {
        setLoading(true);
        try {
            const statsPromise = supabase.rpc('get_dashboard_stats');
            const logsPromise = supabase
                .from('logs_consumo')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(100);
            const trainingPromise = supabase
                .from('logs_treinamento')
                .select('id, created_at, texto_usuario, json_corrigido, json_extraido, user_id')
                .order('created_at', { ascending: false })
                .limit(50);
            const botStatusPromise = fetchBotStatus();

            const [statsRes, logsRes, trainRes, botStatusRes] = await Promise.allSettled([
                statsPromise,
                logsPromise,
                trainingPromise,
                botStatusPromise,
            ]);

            if (statsRes.status === 'fulfilled') {
                if (statsRes.value.error) console.error('Error fetching stats:', statsRes.value.error);
                else setStats(statsRes.value.data as any);
            }

            if (logsRes.status === 'fulfilled') {
                if (logsRes.value.error) console.error('Error logs:', logsRes.value.error);
                else setAuditLogs(logsRes.value.data || []);
            }

            if (trainRes.status === 'fulfilled') {
                if (trainRes.value.error) console.error('Error training:', trainRes.value.error);
                else setTrainingLogs(trainRes.value.data || []);
            }

            if (botStatusRes.status === 'fulfilled') {
                setBotStatus(botStatusRes.value);
            }

        } catch (err) {
            console.error('Unexpected error:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const handleOpenModal = (log: any) => {
        setSelectedLog(log);
        setModalOpen(true);
    };

    const handleTabChange = (slug: string) => {
        setSearchParams({ tab: slug });
        setSearchTerm('');
    };

    const tabs = [
        { label: 'Visão Geral', slug: 'overview', icon: <Database size={18} /> },
        { label: 'Financeiro', slug: 'finance', icon: <DollarSign size={18} /> },
        { label: 'Treinamento', slug: 'training', icon: <Users size={18} /> },
        { label: 'Conhecimento', slug: 'knowledge', icon: <BookOpen size={18} /> },
        { label: 'Fila', slug: 'queue', icon: <Timer size={18} /> },
        { label: 'Segurança', slug: 'security', icon: <Shield size={18} /> },
    ];

    // Filtered Data
    const filteredAuditLogs = useMemo(() => {
        if (!searchTerm) return auditLogs;
        const lowTerm = searchTerm.toLowerCase();
        return auditLogs.filter(log => 
            log.acao?.toLowerCase().includes(lowTerm) || 
            log.modelo_ia?.toLowerCase().includes(lowTerm) ||
            log.status?.toLowerCase().includes(lowTerm)
        );
    }, [auditLogs, searchTerm]);

    const filteredTrainingLogs = useMemo(() => {
        if (!searchTerm) return trainingLogs;
        const lowTerm = searchTerm.toLowerCase();
        return trainingLogs.filter(log => 
            log.texto_usuario?.toLowerCase().includes(lowTerm) ||
            JSON.stringify(log.json_corrigido || log.json_extraido)?.toLowerCase().includes(lowTerm)
        );
    }, [trainingLogs, searchTerm]);

    return (
        <div className="-m-3 p-3 md:m-0 md:p-6 bg-slate-50 min-h-screen font-sans">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-stretch md:items-end gap-4 mb-6 md:mb-8">
                <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 mb-1">
                        Administração
                    </p>
                    <h1 className="font-outfit text-2xl md:text-3xl font-bold text-stone-900 tracking-tight">
                        Painel de Controle
                    </h1>
                    <p className="hidden md:block text-stone-600 mt-1 max-w-lg text-sm">
                        Gestão de consumo, custos, base de conhecimento e monitoramento do assistente.
                    </p>
                </div>
                <button
                    onClick={fetchData}
                    disabled={loading}
                    aria-label="Sincronizar dados do dashboard"
                    className="flex min-h-11 items-center justify-center gap-2 px-5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-emerald-700 outline-none"
                >
                    {loading ? <Loader2 size={17} className="animate-spin" /> : <RefreshCcw size={17} />}
                    <span>{loading ? 'Sincronizando…' : 'Sincronizar Dados'}</span>
                </button>
            </div>

            {/* Tabs */}
            {/* No celular, quadro de 3 colunas: todas à vista, sem arrastar para o lado. */}
            <div className="mb-6 md:flex md:overflow-x-auto no-scrollbar">
                <nav className="bg-white p-1.5 rounded-2xl border border-stone-200 grid grid-cols-3 gap-1 md:flex md:items-center md:min-w-fit" aria-label="Abas do dashboard">
                    {tabs.map((tab) => (
                        <button
                            key={tab.slug}
                            onClick={() => handleTabChange(tab.slug)}
                            aria-current={currentTab === tab.slug ? 'page' : undefined}
                            className={cn(
                                "flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 px-2 py-2 rounded-xl text-xs font-semibold transition-colors outline-none md:min-h-11 md:flex-row md:gap-2 md:px-4 md:text-sm md:whitespace-nowrap focus-visible:ring-2 focus-visible:ring-emerald-700",
                                currentTab === tab.slug
                                    ? "bg-emerald-700 text-white"
                                    : "text-stone-700 hover:text-stone-900 hover:bg-stone-100"
                            )}
                        >
                            {React.cloneElement(tab.icon as React.ReactElement<any>, { 
                                size: 16,
                                className: currentTab === tab.slug ? "text-white" : "text-stone-500"
                            })}
                            <span>{tab.label}</span>
                        </button>
                    ))}
                </nav>
            </div>

            {/* Search Bar (Conditional for Data Tabs) */}
            {(tabValue === 1 || tabValue === 2) && (
                <div className="mb-5">
                    <div className="relative max-w-md group">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 group-focus-within:text-emerald-700 transition-colors" size={17} />
                        <input
                            type="text"
                            placeholder="Buscar…"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full min-h-11 pl-10 pr-4 py-2.5 bg-white border border-stone-300 rounded-full text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors"
                        />
                    </div>
                </div>
            )}

            {/* TAB 1: OVERVIEW (KPIs) */}
            {tabValue === 0 && (
                <div key="overview" className="space-y-6">
                    {/* Bot Status Card */}
                    <BotStatusCard
                        botStatus={botStatus}
                        onStatusUpdate={setBotStatus}
                    />

                    {/* KPI Grid */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
                        <KpiCard
                            title="Usuários Ativos"
                            value={stats?.active_users_24h ?? '-'}
                            icon={<Users />}
                            colorClass="bg-emerald-50 text-emerald-700"
                            subvalue="Atividade Real-time"
                        />
                        <KpiCard
                            title="Consumo Estimado"
                            value={`$${Number(stats?.total_cost_current_month || 0).toFixed(2)}`}
                            icon={<DollarSign />}
                            colorClass="bg-rose-50 text-rose-700"
                            subvalue="Faturamento Competência"
                        />
                        <KpiCard
                            title="Volume de Tokens"
                            value={stats?.total_tokens_current_month?.toLocaleString() ?? '-'}
                            icon={<Database />}
                            colorClass="bg-stone-100 text-stone-700"
                            subvalue="Processamento IA"
                        />
                        <KpiCard
                            title="Erros Incidentes"
                            value={stats?.errors_today ?? '-'}
                            icon={<AlertCircle />}
                            colorClass="bg-amber-50 text-amber-700"
                            subvalue="Falhas de Orquestração"
                        />
                    </div>
                </div>
            )}

            {/* TAB 2: AUDIT LOGS */}
            {tabValue === 1 && (
                <div key="finance">
                    {/* Desktop Table View */}
                    <div className="hidden md:block bg-white rounded-2xl border border-stone-200 overflow-hidden">
                        <div className="w-full overflow-x-auto">
                            <table className="w-full text-left border-collapse font-sans">
                                <thead>
                                    <tr className="bg-stone-50 border-b border-stone-200">
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Ref</th>
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Timestamp</th>
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Ação Agente</th>
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Modelo IA</th>
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Tokens</th>
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Custo ($)</th>
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Veredito</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-200">
                                    {filteredAuditLogs.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="px-6 py-16 text-center text-stone-500 text-sm">
                                                {searchTerm ? 'Nenhum registro encontrado para esta busca.' : 'Aguardando registros de auditoria financeira…'}
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredAuditLogs.map((log) => (
                                            <tr key={log.id} className="hover:bg-stone-50 transition-colors">
                                                <td className="px-6 py-4">
                                                    <button
                                                        onClick={() => handleOpenModal(log)}
                                                        aria-label="Ver detalhes do log"
                                                        className="flex h-10 w-10 items-center justify-center text-stone-700 bg-stone-100 rounded-lg hover:bg-emerald-700 hover:text-white transition-colors focus-visible:ring-2 focus-visible:ring-emerald-700 outline-none"
                                                    >
                                                        <Eye size={17} />
                                                    </button>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="text-sm font-semibold text-stone-900">
                                                        {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(log.created_at))}
                                                    </div>
                                                    <div className="text-xs text-stone-500 mt-0.5">
                                                        {new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short' }).format(new Date(log.created_at))}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className="text-xs font-semibold text-stone-800 bg-stone-100 px-2.5 py-1 rounded-lg border border-stone-200">
                                                        {log.acao}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4 text-xs font-medium text-stone-600">
                                                    {log.modelo_ia}
                                                </td>
                                                <td className="px-6 py-4 text-sm font-semibold text-stone-900 tabular-nums">
                                                    {log.total_tokens?.toLocaleString()}
                                                </td>
                                                <td className="px-6 py-4 text-sm font-semibold text-emerald-800 tabular-nums">
                                                    ${Number(log.custo_estimado).toFixed(4)}
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className={cn(
                                                        "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider",
                                                        log.status === 'success' ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-red-50 text-red-700 border border-red-200"
                                                    )}>
                                                        {log.status === 'success' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                                                        {log.status}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Mobile Card View */}
                    <div className="md:hidden space-y-3">
                        {filteredAuditLogs.length === 0 ? (
                            <div className="rounded-2xl border-2 border-dashed border-stone-300 bg-white text-center py-12 text-stone-500 text-sm">Nenhum registro encontrado.</div>
                        ) : (
                            filteredAuditLogs.map(log => (
                                <MobileLogCard key={log.id} log={log} onOpen={handleOpenModal} />
                            ))
                        )}
                    </div>
                </div>
            )}


            {/* TAB 3: TRAINING LOGS */}
            {tabValue === 2 && (
                <div key="training">
                    {/* Celular: um cartão por mensagem; toque para abrir. */}
                    <ul className="space-y-3 md:hidden">
                        {filteredTrainingLogs.length === 0 && (
                            <li className="rounded-2xl border-2 border-dashed border-stone-300 bg-white py-12 text-center text-sm text-stone-500">
                                {searchTerm ? 'Nenhuma mensagem encontrada.' : 'Ainda não há mensagens.'}
                            </li>
                        )}
                        {filteredTrainingLogs.map((log) => (
                            <li key={log.id}>
                                <button
                                    type="button"
                                    onClick={() => handleOpenModal(log)}
                                    className="w-full rounded-2xl border border-stone-200 bg-white p-4 text-left hover:border-stone-400 transition-colors"
                                >
                                    <span className="flex items-center justify-between gap-2 text-xs text-stone-500">
                                        {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(log.created_at))}
                                        {log.json_corrigido && (
                                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">Corrigido</span>
                                        )}
                                    </span>
                                    <span className="mt-1.5 line-clamp-3 text-sm font-medium text-stone-900 [overflow-wrap:anywhere]">{log.texto_usuario}</span>
                                    <span className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                                        <Eye size={14} aria-hidden="true" /> Ver o que a IA entendeu
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>

                    <div className="hidden md:block bg-white rounded-2xl border border-stone-200 overflow-hidden">
                        <div className="w-full overflow-x-auto">
                            <table className="w-full min-w-[800px] text-left border-collapse">
                                <thead>
                                    <tr className="bg-stone-50 border-b border-stone-200">
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Ref</th>
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Data</th>
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Sinal de Entrada (Prompt)</th>
                                        <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-stone-600">Orquestração IA</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-200">
                                    {filteredTrainingLogs.length === 0 ? (
                                        <tr>
                                            <td colSpan={4} className="px-6 py-16 text-center text-stone-500 text-sm">
                                                {searchTerm ? 'Nenhum ciclo de treinamento corresponde à busca.' : 'Aguardando ciclos de treinamento…'}
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredTrainingLogs.map((log) => (
                                            <tr key={log.id} className="hover:bg-stone-50 transition-colors">
                                                <td className="px-6 py-4">
                                                    <button
                                                        onClick={() => handleOpenModal(log)}
                                                        aria-label="Ver detalhes do treinamento"
                                                        className="flex h-10 w-10 items-center justify-center text-stone-700 bg-stone-100 rounded-lg hover:bg-emerald-700 hover:text-white transition-colors focus-visible:ring-2 focus-visible:ring-emerald-700 outline-none"
                                                    >
                                                        <Eye size={17} />
                                                    </button>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="text-sm font-semibold text-stone-900">
                                                        {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(log.created_at))}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4 max-w-md">
                                                    <p className="text-sm text-stone-700 line-clamp-2 leading-relaxed">
                                                        “{log.texto_usuario}”
                                                    </p>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="flex flex-col gap-1.5">
                                                        {log.json_corrigido && (
                                                            <div className="inline-flex">
                                                                <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 text-[10px] font-semibold rounded-full border border-emerald-200 uppercase tracking-wider">
                                                                    Dataset Corrigido
                                                                </span>
                                                            </div>
                                                        )}
                                                        <div className="bg-stone-50 p-2.5 rounded-lg border border-stone-200">
                                                            <code className="block text-[11px] font-mono text-stone-600 truncate max-w-xs">
                                                                {JSON.stringify(log.json_corrigido || log.json_extraido)}
                                                            </code>
                                                        </div>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}


            {/* TAB 4: KNOWLEDGE BASE */}
            {tabValue === 3 && (
                <div key="knowledge" className="animate-in fade-in zoom-in-95 duration-500">
                   <KnowledgeBaseTab />
                </div>
            )}

            {/* TAB 5: QUEUE DASHBOARD */}
            {tabValue === 4 && (
                <div key="queue" className="animate-in fade-in zoom-in-95 duration-500">
                    <QueueDashboardTab />
                </div>
            )}

            {/* TAB 6: GUARDRAILS SECURITY DASHBOARD */}
            {tabValue === 5 && (
                <div key="security" className="animate-in fade-in zoom-in-95 duration-500">
                    <GuardrailsDashboardTab />
                </div>
            )}

            {/* Modal */}
            <LogDetailsDialog
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                log={selectedLog}
            />
        </div>
    );
};

export default AdminDashboard;
