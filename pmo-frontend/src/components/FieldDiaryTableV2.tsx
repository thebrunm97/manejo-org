import React from 'react';
import {
    Filter, RefreshCw, Plus, Eye, Pencil, Trash2,
    AlertOctagon, Ban, ListChecks, X, Calendar, MapPin, Mic, QrCode
} from 'lucide-react';

import {
    CadernoCampoRecord,
    ActivityType,
    ManejoSubtype,
    DetalhesManejo,
    DetalhesColheita,
    DetalhesPlantio
} from '../types/CadernoTypes';

// Import shared types
import { FieldDiaryFilters } from '../hooks/useFieldDiary';
import { formatDateBR, formatComplianceMessage } from '../utils/formatters';
import { AlertTriangle } from 'lucide-react'; // Already used
import { useIsMobile } from '../hooks/useIsMobile';
import { SignedAudioPlayer } from './shared/SignedAudioPlayer';
import { siglaUnidade } from '../utils/colheitas';

interface FieldDiaryTableV2Props {
    // Data (Prefiltered & Paginated)
    registros: CadernoCampoRecord[];
    /** Nomes dos ajudantes por conta, para dizer quem registrou. */
    nomesAjudantes?: Record<string, string>;
    totalCount: number;
    loading: boolean;

    // Filters (Passed from Hook)
    filtrosAtivos: FieldDiaryFilters;
    onChangeFiltros: (f: FieldDiaryFilters) => void;

    // Pagination (Passed from Hook)
    page: number;
    rowsPerPage: number;
    onPageChange: (event: unknown, newPage: number) => void;
    onRowsPerPageChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;

    // Actions
    onVisualizar: (reg: CadernoCampoRecord) => void;
    onEditar: (reg: CadernoCampoRecord) => void;
    onExcluir: (reg: CadernoCampoRecord) => void;
    onAtualizar: () => void;
    onNovoRegistro: () => void;
    onGerarRastreabilidade?: (reg: CadernoCampoRecord) => void;
}

// --- Chip color helper ---
const getStatusClasses = (tipo: string): { bg: string; text: string; border: string } => {
    const map: Record<string, { bg: string; text: string; border: string }> = {
        'Insumo': { bg: 'bg-amber-100', text: 'text-amber-800', border: 'border-amber-300' },
        'Manejo': { bg: 'bg-blue-100', text: 'text-blue-800', border: 'border-blue-300' },
        'Plantio': { bg: 'bg-green-100', text: 'text-green-800', border: 'border-green-300' },
        'Colheita': { bg: 'bg-orange-100', text: 'text-orange-800', border: 'border-orange-300' },
        'CANCELADO': { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-300' },
    };
    return map[tipo] || { bg: 'bg-gray-100', text: 'text-gray-700', border: 'border-gray-300' };
};

// --- Mobile card border color ---
const getMobileBorderColor = (tipo: string): string => {
    const map: Record<string, string> = {
        'Plantio': '#2e7d32',
        'Manejo': '#0288d1',
        'Colheita': '#ed6c02',
        'CANCELADO': '#ef5350',
    };
    return map[tipo] || '#bdbdbd';
};

const acaoDoCartao = 'flex flex-1 items-center justify-center gap-1.5 min-h-[48px] px-1 text-sm font-semibold transition-colors';

const opcoesDeAtividade = (
    <>
        <option value="Todos">Todas as atividades</option>
        <option value={ActivityType.PLANTIO}>Plantio</option>
        <option value={ActivityType.MANEJO}>Manejo</option>
        <option value={ActivityType.COLHEITA}>Colheita</option>
        <option value={ActivityType.INSUMO}>Insumo</option>
        <option value={ActivityType.OUTRO}>Outro</option>
        <option value={ActivityType.CANCELADO}>Cancelado</option>
    </>
);

const FieldDiaryTableV2: React.FC<FieldDiaryTableV2Props> = ({
    registros,
    nomesAjudantes = {},
    totalCount,
    loading,
    filtrosAtivos,
    onChangeFiltros,
    page,
    rowsPerPage,
    onPageChange,
    onRowsPerPageChange,
    onVisualizar,
    onEditar,
    onExcluir,
    onAtualizar,
    onNovoRegistro,
    onGerarRastreabilidade
}) => {
    // --- UI STATE ONLY (Filter Popover) ---
    const telaPequena = useIsMobile(768); // `md` do Tailwind
    const [filterAnchorEl, setFilterAnchorEl] = React.useState<null | HTMLElement>(null);
    const [activeFilterColumn, setActiveFilterColumn] = React.useState<string | null>(null);
    // For positioning the popover
    const [popoverPos, setPopoverPos] = React.useState<{ top: number; left: number }>({ top: 0, left: 0 });

    const handleOpenFilter = (event: React.MouseEvent<HTMLElement>, column: string) => {
        const rect = event.currentTarget.getBoundingClientRect();
        setPopoverPos({ top: rect.bottom + 4, left: rect.left });
        setFilterAnchorEl(event.currentTarget);
        setActiveFilterColumn(column);
    };

    const handleCloseFilter = () => {
        setFilterAnchorEl(null);
        setActiveFilterColumn(null);
    };

    const handleFilterChange = (field: keyof FieldDiaryFilters, value: any) => {
        onChangeFiltros({
            ...filtrosAtivos,
            [field]: value
        });
    };

    // --- HELPER RENDERS (Pure Functions) ---
    const getRegistroLocalResumo = (reg: CadernoCampoRecord): string => {
        if (reg.atividades && reg.atividades.length > 0) {
            const locaisUnicos = new Set<string>();
            for (const item of reg.atividades) {
                if (item.local?.talhao) {
                    const local = item.local.canteiro
                        ? `${item.local.talhao}, Canteiro ${item.local.canteiro}`
                        : item.local.talhao;
                    locaisUnicos.add(local);
                }
            }
            const locaisArr = Array.from(locaisUnicos);
            if (locaisArr.length === 0) return reg.talhao_canteiro || 'Local não informado';
            if (locaisArr.length === 1) return locaisArr[0];
            return `${locaisArr[0]} +${locaisArr.length - 1}`;
        }
        return reg.talhao_canteiro || 'Local não informado';
    };

    // No celular, o bloco de detalhes só aparece quando há o que mostrar.
    const temDetalhes = (row: CadernoCampoRecord): boolean => {
        const d: Record<string, unknown> = { ...row.detalhes_tecnicos };
        switch (row.tipo_atividade) {
            case ActivityType.COLHEITA: return Boolean(d.lote || d.classificacao);
            case ActivityType.PLANTIO: return true;
            case ActivityType.MANEJO: return Boolean(d.subtipo || d.atividade || d.tipo_manejo || row.observacao_original);
            default: return Boolean(row.observacao_original?.trim());
        }
    };

    const quantidade = (row: CadernoCampoRecord): string => {
        const valor = Number(row.quantidade_valor) || 0;
        return valor > 0 ? `${valor.toLocaleString('pt-BR')} ${siglaUnidade(row.quantidade_unidade)}`.trim() : '';
    };

    const renderDetails = (row: CadernoCampoRecord) => {
        const details = row.detalhes_tecnicos || {};
        const tipo = row.tipo_atividade;
        const complianceMsg = formatComplianceMessage(row.observacao_original);

        // 1. Compliance Alert (Prioridade Visual via Tooltip)
        if (complianceMsg) {
            return (
                <div className="relative flex items-center group cursor-pointer ml-1 inline-flex">
                    <AlertTriangle className="w-5 h-5 text-amber-500 hover:text-amber-600 transition-colors" />
                    <div className="absolute bottom-full right-0 sm:left-1/2 sm:-translate-x-1/2 mb-2 hidden group-hover:block group-active:block w-64 p-3 text-xs sm:text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg shadow-xl z-50 pointer-events-none">
                        <div className="absolute top-full right-2 sm:left-1/2 sm:-translate-x-1/2 -mt-[1px] border-4 border-transparent border-t-amber-200"></div>
                        <p className="font-bold mb-1 uppercase tracking-tight text-[10px] opacity-70">Alerta de Compliance</p>
                        {complianceMsg}
                    </div>
                </div>
            );
        }

        if (tipo === ActivityType.MANEJO || tipo === 'Manejo') {
            const d = details as DetalhesManejo;
            if (d.subtipo === ManejoSubtype.HIGIENIZACAO) {
                return (
                    <span>
                        {d.item_higienizado && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border border-blue-300 text-blue-800 bg-blue-50 mr-1 my-0.5">
                                🧹 {d.item_higienizado}
                            </span>
                        )}
                        {d.produto_utilizado && <span className="text-xs text-gray-500">com {d.produto_utilizado}</span>}
                    </span>
                );
            }
            if (d.subtipo === ManejoSubtype.APLICACAO_INSUMO) {
                const dose = d.dosagem ? `${d.dosagem}${d.unidade_dosagem || ''}` : '';
                return (
                    <span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border border-amber-300 text-amber-800 bg-amber-50 mr-1 my-0.5">
                            💊 {d.insumo || d.nome_insumo || 'Insumo'}
                        </span>
                        {dose && <span className="text-xs">{dose}</span>}
                    </span>
                );
            }
            const ativ = d.atividade || d.tipo_manejo || row.observacao_original;
            return <span className="text-sm text-gray-900">{ativ}</span>;
        }

        if (tipo === ActivityType.COLHEITA || tipo === 'Colheita') {
            const d = details as DetalhesColheita;
            return (
                <span>
                    {d.lote && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium mr-1 my-0.5" style={{ backgroundColor: '#fef3c7', color: '#d97706' }}>📦 {d.lote}</span>}
                    {d.classificacao && <span className="text-xs font-bold" style={{ color: '#b45309' }}>{d.classificacao}</span>}
                </span>
            );
        }

        if (tipo === ActivityType.PLANTIO || tipo === 'Plantio') {
            const d = details as DetalhesPlantio;
            return (
                <span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border border-green-300 text-green-800 bg-green-50 mr-1 my-0.5">
                        🌱 {d.metodo_propagacao || 'Plantio'}
                    </span>
                </span>
            );
        }

        return (
            <span title={row.observacao_original || ''}>
                <p className="text-sm max-w-[300px] whitespace-normal break-words">
                    {row.observacao_original || '-'}
                </p>
            </span>
        );
    };

    const renderQuemRegistrou = (reg: CadernoCampoRecord) => {
        const nome = reg.registrado_por && nomesAjudantes[reg.registrado_por];
        return nome ? <span className="block text-xs font-normal text-gray-500">Registrado por {nome}</span> : null;
    };

    const getAlertIcon = (reg: CadernoCampoRecord) => {
        const obs = reg.observacao_original || '';
        const isCompliance = formatComplianceMessage(obs);
        if (isCompliance) return null;

        if (obs.includes('⛔') || obs.includes('RECUSADO')) {
            return <span title="Registro Recusado / Bloqueado"><Ban className="w-4 h-4 text-red-500 mr-1 inline align-middle" /></span>;
        }
        if (obs.includes('⚠️') || obs.includes('[SISTEMA') || obs.includes('ALERTA')) {
            return <span title="Alerta do Sistema"><AlertOctagon className="w-4 h-4 text-amber-500 mr-1 inline align-middle" /></span>;
        }
        return null;
    };

    // --- Filter Popover (native dropdown positioned absolutely) ---
    const renderFilterPopover = () => {
        if (!activeFilterColumn || !filterAnchorEl) return null;

        return (
            <>
                {/* Backdrop */}
                <div className="fixed inset-0 z-40" onClick={handleCloseFilter} />

                {/* Popover Panel */}
                <div
                    className="fixed z-50 bg-white rounded-lg shadow-xl border border-gray-200 min-w-[200px]"
                    style={{ top: popoverPos.top, left: popoverPos.left }}
                >
                    {activeFilterColumn === 'data' && (
                        <div className="p-3 flex flex-col gap-2 min-w-[250px]">
                            <p className="text-sm font-bold text-gray-800">Filtrar por Período</p>
                            <div className="flex flex-col gap-1">
                                <label className="text-xs font-medium text-gray-600">Data Início</label>
                                <input
                                    type="date"
                                    className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-main/30 focus:border-primary-main outline-none"
                                    value={filtrosAtivos.dataInicio}
                                    onChange={(e) => handleFilterChange('dataInicio', e.target.value)}
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-xs font-medium text-gray-600">Data Fim</label>
                                <input
                                    type="date"
                                    className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-main/30 focus:border-primary-main outline-none"
                                    value={filtrosAtivos.dataFim}
                                    onChange={(e) => handleFilterChange('dataFim', e.target.value)}
                                />
                            </div>
                            <div className="flex justify-between gap-1">
                                <button
                                    type="button"
                                    className="px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
                                    onClick={() => { handleFilterChange('dataInicio', ''); handleFilterChange('dataFim', ''); }}
                                >
                                    Limpar
                                </button>
                                <button
                                    type="button"
                                    className="px-3 py-1.5 text-xs font-medium text-white bg-primary-main rounded-md hover:bg-primary-dark"
                                    onClick={handleCloseFilter}
                                >
                                    OK
                                </button>
                            </div>
                        </div>
                    )}

                    {activeFilterColumn === 'atividade' && (
                        <div className="p-3 flex flex-col gap-2 min-w-[200px]">
                            <p className="text-sm font-bold text-gray-800">Filtrar por Atividade</p>
                            <select
                                className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-main/30 focus:border-primary-main outline-none bg-white"
                                value={filtrosAtivos.tipo_atividade}
                                onChange={(e) => handleFilterChange('tipo_atividade', e.target.value)}
                            >
                                {opcoesDeAtividade}
                            </select>
                            <div className="flex justify-between gap-1">
                                <button
                                    type="button"
                                    className="px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50"
                                    onClick={() => handleFilterChange('tipo_atividade', 'Todos')}
                                >
                                    Limpar
                                </button>
                                <button
                                    type="button"
                                    className="px-3 py-1.5 text-xs font-medium text-white bg-primary-main rounded-md hover:bg-primary-dark"
                                    onClick={handleCloseFilter}
                                >
                                    OK
                                </button>
                            </div>
                        </div>
                    )}

                    {activeFilterColumn === 'produto' && (
                        <div className="p-3 flex flex-col gap-2 min-w-[250px]">
                            <p className="text-sm font-bold text-gray-800">Filtrar por Produto</p>
                            <div className="relative">
                                <input
                                    type="text"
                                    autoFocus
                                    placeholder="Contém..."
                                    className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-main/30 focus:border-primary-main outline-none pr-8"
                                    value={filtrosAtivos.produto}
                                    onChange={(e) => handleFilterChange('produto', e.target.value)}
                                />
                                {filtrosAtivos.produto && (
                                    <button
                                        type="button"
                                        className="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-gray-400 rounded-full hover:bg-gray-100"
                                        onClick={() => handleFilterChange('produto', '')}
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
                                )}
                            </div>
                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    className="px-3 py-1.5 text-xs font-medium text-white bg-primary-main rounded-md hover:bg-primary-dark"
                                    onClick={handleCloseFilter}
                                >
                                    OK
                                </button>
                            </div>
                        </div>
                    )}

                    {activeFilterColumn === 'local' && (
                        <div className="p-3 flex flex-col gap-2 min-w-[250px]">
                            <p className="text-sm font-bold text-gray-800">Filtrar por Local</p>
                            <div className="relative">
                                <input
                                    type="text"
                                    autoFocus
                                    placeholder="Contém..."
                                    className="w-full px-2 py-1.5 text-sm border border-gray-300 rounded-md focus:ring-2 focus:ring-primary-main/30 focus:border-primary-main outline-none pr-8"
                                    value={filtrosAtivos.local}
                                    onChange={(e) => handleFilterChange('local', e.target.value)}
                                />
                                {filtrosAtivos.local && (
                                    <button
                                        type="button"
                                        className="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-gray-400 rounded-full hover:bg-gray-100"
                                        onClick={() => handleFilterChange('local', '')}
                                    >
                                        <X className="w-3 h-3" />
                                    </button>
                                )}
                            </div>
                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    className="px-3 py-1.5 text-xs font-medium text-white bg-primary-main rounded-md hover:bg-primary-dark"
                                    onClick={handleCloseFilter}
                                >
                                    OK
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </>
        );
    };

    // --- Pagination helpers ---
    const totalPages = Math.ceil(totalCount / rowsPerPage);
    const from = page * rowsPerPage + 1;
    const to = Math.min((page + 1) * rowsPerPage, totalCount);

    return (
        <div className="w-full max-w-full min-w-0 overflow-hidden flex flex-col gap-4 mb-10">
            {/* 1. HEADER & ACTIONS */}
            <div className="p-4 bg-white rounded-2xl border border-gray-200 shadow-sm flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h1 className="flex gap-2 font-bold text-xl text-slate-900 items-center">
                        <ListChecks className="w-6 h-6 text-primary-main" aria-hidden /> Diário de Campo
                    </h1>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            className="flex-1 sm:flex-none order-2 sm:order-1 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
                            onClick={onAtualizar}
                        >
                            <RefreshCw className="w-4 h-4" aria-hidden /> Atualizar
                        </button>
                        <button
                            type="button"
                            data-guia="caderno-novo"
                            className="flex-1 sm:flex-none order-1 sm:order-2 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 text-sm font-bold text-white bg-green-700 rounded-lg hover:bg-green-800"
                            onClick={onNovoRegistro}
                        >
                            <Plus className="w-4 h-4" aria-hidden /> Novo registro
                        </button>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {/* No computador o filtro fica no título da coluna; no celular não há colunas. */}
                    {telaPequena && (
                        <select
                            aria-label="Filtrar por atividade"
                            data-guia="caderno-filtro"
                            className="flex-1 min-w-[150px] min-h-[44px] px-3 text-sm border border-gray-300 rounded-lg"
                            value={filtrosAtivos.tipo_atividade}
                            onChange={(e) => handleFilterChange('tipo_atividade', e.target.value)}
                        >
                            {opcoesDeAtividade}
                        </select>
                    )}
                    <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
                        <input
                            type="checkbox"
                            checked={filtrosAtivos.incluirCancelados}
                            onChange={(e) => handleFilterChange('incluirCancelados', e.target.checked)}
                            className="w-5 h-5 rounded border-gray-300 accent-green-700"
                        />
                        <span className="text-sm text-gray-700">Ver cancelados</span>
                    </label>
                </div>
            </div>

            {/* 3. CONTENT AREA */}
            {loading ? (
                <div className="flex justify-center p-5">
                    <div className="w-8 h-8 border-4 border-green-200 border-t-green-600 rounded-full animate-spin"></div>
                </div>
            ) : registros.length === 0 ? (
                <div data-guia="caderno-vazio" className="p-4 text-center bg-white rounded-lg border border-gray-200 shadow-sm">
                    <p className="text-gray-500">Nenhum registro encontrado para os filtros selecionados.</p>
                </div>
            ) : (
                <>
                    {/* --- DESKTOP TABLE --- */}
                    {!telaPequena && <div className="w-full max-w-full overflow-x-auto border border-gray-200 rounded-lg shadow-sm bg-white min-w-0">
                        <table className="min-w-[800px] w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50">
                                <tr data-guia="caderno-colunas">
                                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-[10%]">
                                        <button type="button" className="flex items-center gap-0.5 hover:text-primary-main transition-colors" onClick={(e) => handleOpenFilter(e, 'data')}>
                                            Data <Filter className={`w-3.5 h-3.5 ${(filtrosAtivos.dataInicio || filtrosAtivos.dataFim) ? 'text-primary-main opacity-100' : 'opacity-30'}`} />
                                        </button>
                                    </th>
                                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-[12%]">
                                        <button type="button" className="flex items-center gap-0.5 hover:text-primary-main transition-colors" onClick={(e) => handleOpenFilter(e, 'atividade')}>
                                            Atividade <Filter className={`w-3.5 h-3.5 ${filtrosAtivos.tipo_atividade !== 'Todos' ? 'text-primary-main opacity-100' : 'opacity-30'}`} />
                                        </button>
                                    </th>
                                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-[22%]">
                                        <button type="button" className="flex items-center gap-0.5 hover:text-primary-main transition-colors" onClick={(e) => handleOpenFilter(e, 'produto')}>
                                            Produto / Cultura <Filter className={`w-3.5 h-3.5 ${filtrosAtivos.produto ? 'text-primary-main opacity-100' : 'opacity-30'}`} />
                                        </button>
                                    </th>
                                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-[26%] whitespace-normal break-words">
                                        <button type="button" className="flex items-center gap-0.5 hover:text-primary-main transition-colors" onClick={(e) => handleOpenFilter(e, 'local')}>
                                            Localização <Filter className={`w-3.5 h-3.5 ${filtrosAtivos.local ? 'text-primary-main opacity-100' : 'opacity-30'}`} />
                                        </button>
                                    </th>
                                    <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase tracking-wider w-[20%] whitespace-normal break-words">Resumo</th>
                                    <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase tracking-wider w-[12%]">
                                        <span className="flex items-center gap-0.5"><Mic className="w-3.5 h-3.5" /> Áudio</span>
                                    </th>
                                    <th className="px-4 py-3 text-center text-xs font-bold text-gray-500 uppercase tracking-wider w-[8%]">Ações</th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                                {registros.map((reg) => {
                                    const isCancelled = reg.tipo_atividade === ActivityType.CANCELADO;
                                    const sc = getStatusClasses(reg.tipo_atividade);
                                    return (
                                        <tr key={reg.id} className={`hover:bg-gray-50 transition-colors ${isCancelled ? 'bg-red-50/50' : ''}`} style={{ opacity: isCancelled ? 0.6 : 1 }}>
                                            <td className="px-4 py-3 text-sm text-gray-900">{formatDateBR(reg.data_registro)}</td>
                                            <td className="px-4 py-3">
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${isCancelled ? `border ${sc.border} ${sc.text} bg-transparent` : `${sc.bg} ${sc.text}`
                                                    }`}>
                                                    {reg.tipo_atividade}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-sm font-medium text-gray-900">{reg.produto}{renderQuemRegistrou(reg)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-900 whitespace-normal break-words">{getRegistroLocalResumo(reg)}</td>
                                            <td className="px-4 py-3 text-sm text-gray-900 whitespace-normal break-words overflow-visible">
                                                <div className="flex items-center">{getAlertIcon(reg)}{renderDetails(reg)}</div>
                                            </td>
                                            <td className="px-4 py-3">
                                                {reg.audio_url ? (
                                                    <SignedAudioPlayer source={reg.audio_url} style={{ height: '32px', maxWidth: '180px', width: '100%' }} />
                                                ) : (
                                                    <span className="text-sm text-gray-300">—</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <div data-guia={isCancelled ? undefined : 'caderno-acoes'} className="flex flex-row items-center justify-center gap-1">
                                                    <button
                                                        type="button"
                                                        title="Ver Detalhes"
                                                        className="inline-flex items-center justify-center p-1.5 text-gray-500 bg-gray-50 border border-gray-200 rounded-md hover:bg-gray-100 hover:text-gray-700 transition-colors"
                                                        onClick={() => onVisualizar(reg)}
                                                    >
                                                        <Eye className="w-4 h-4" />
                                                    </button>
                                                    {!isCancelled && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                title="Editar"
                                                                className="inline-flex items-center justify-center p-1.5 text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md hover:bg-indigo-100 transition-colors"
                                                                onClick={() => onEditar(reg)}
                                                            >
                                                                <Pencil className="w-4 h-4" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                title="Excluir/Cancelar"
                                                                className="inline-flex items-center justify-center p-1.5 text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 transition-colors"
                                                                onClick={() => onExcluir(reg)}
                                                            >
                                                                <Trash2 className="w-4 h-4" />
                                                            </button>
                                                            {(reg.tipo_atividade === ActivityType.COLHEITA || reg.tipo_atividade === 'Colheita') && onGerarRastreabilidade && (
                                                                <button
                                                                    type="button"
                                                                    title="Gerar Rastreabilidade"
                                                                    data-guia="caderno-selo"
                                                                    className="inline-flex items-center justify-center p-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors"
                                                                    onClick={() => onGerarRastreabilidade(reg)}
                                                                >
                                                                    <QrCode className="w-4 h-4" />
                                                                </button>
                                                            )}
                                                        </>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>}

                    {/* --- MOBILE CARDS --- */}
                    {telaPequena && <div className="flex flex-col gap-3">
                        {registros.map((reg) => {
                            const isCancelled = reg.tipo_atividade === ActivityType.CANCELADO;
                            const borderColor = getMobileBorderColor(reg.tipo_atividade);
                            const sc = getStatusClasses(reg.tipo_atividade);
                            const hasAlert = (reg.observacao_original || '').includes('⛔') || (reg.observacao_original || '').includes('⚠️') || (reg.observacao_original || '').includes('[SISTEMA');
                            const alertIcon = getAlertIcon(reg);

                            return (
                                <article
                                    key={reg.id}
                                    className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden text-slate-900"
                                    style={{ borderLeft: `5px solid ${borderColor}`, opacity: isCancelled ? 0.7 : 1 }}
                                >
                                    <div className="p-4 flex flex-col gap-2">
                                        <div className="flex justify-between items-center gap-2">
                                            <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${sc.bg} ${sc.text}`}>
                                                {isCancelled ? 'Cancelado' : reg.tipo_atividade}
                                            </span>
                                            <span className="text-sm text-gray-600 flex items-center gap-1.5 whitespace-nowrap">
                                                <Calendar className="w-4 h-4" aria-hidden /> {formatDateBR(reg.data_registro)}
                                            </span>
                                        </div>

                                        <div>
                                            <h2 className="text-lg font-bold leading-tight break-words">
                                                {reg.produto?.trim() || 'Produto não informado'}
                                                {quantidade(reg) && <span className="font-semibold text-gray-700"> · {quantidade(reg)}</span>}
                                            </h2>
                                            <p className="mt-1 text-sm text-gray-700 flex items-start gap-1.5">
                                                <MapPin className="w-4 h-4 mt-0.5 text-gray-500" aria-label="Local" />
                                                <span className="min-w-0 break-words">{getRegistroLocalResumo(reg)}</span>
                                            </p>
                                            {renderQuemRegistrou(reg)}
                                        </div>

                                        {formatComplianceMessage(reg.observacao_original) ? (
                                            <details className="rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-900">
                                                <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 font-bold">
                                                    <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden />
                                                    Ver alerta
                                                </summary>
                                                <div className="px-3 pb-3">{formatComplianceMessage(reg.observacao_original)}</div>
                                            </details>
                                        ) : hasAlert ? (
                                            <div className="flex items-center gap-1 bg-orange-50 border border-orange-200 rounded-lg p-2 text-sm text-orange-900 font-medium">
                                                {alertIcon} Registro automático
                                            </div>
                                        ) : temDetalhes(reg) && (
                                            <div className="text-sm text-gray-700">{renderDetails(reg)}</div>
                                        )}
                                    </div>

                                    <div data-guia={isCancelled ? undefined : 'caderno-acoes'} className="flex w-full border-t border-gray-200 divide-x divide-gray-200">
                                        <button type="button" className={`${acaoDoCartao} text-gray-700 hover:bg-gray-50`} onClick={() => onVisualizar(reg)}>
                                            <Eye className="w-4 h-4" aria-hidden /> Ver
                                        </button>
                                        {!isCancelled && (
                                            <>
                                                <button type="button" className={`${acaoDoCartao} text-indigo-700 hover:bg-indigo-50`} onClick={() => onEditar(reg)}>
                                                    <Pencil className="w-4 h-4" aria-hidden /> Editar
                                                </button>
                                                {(reg.tipo_atividade === ActivityType.COLHEITA || reg.tipo_atividade === 'Colheita') && onGerarRastreabilidade && (
                                                    <button type="button" data-guia="caderno-selo" className={`${acaoDoCartao} text-emerald-700 hover:bg-emerald-50`} onClick={() => onGerarRastreabilidade(reg)}>
                                                        <QrCode className="w-4 h-4" aria-hidden /> Selo
                                                    </button>
                                                )}
                                                <button type="button" className={`${acaoDoCartao} text-red-700 hover:bg-red-50`} onClick={() => onExcluir(reg)}>
                                                    <Trash2 className="w-4 h-4" aria-hidden /> Excluir
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </article>
                            );
                        })}
                    </div>}

                    {/* SHARED PAGINATION CONTROLS (native) */}
                    <div className="w-full max-w-full min-w-0 overflow-x-auto">
                        <div className="flex items-center justify-between px-2 py-2 text-sm text-gray-600">
                            <div className="flex items-center gap-2">
                                <span>Linhas:</span>
                                <select
                                    className="px-2 py-1 border border-gray-300 rounded-md text-sm bg-white focus:ring-2 focus:ring-primary-main/30 focus:border-primary-main outline-none"
                                    value={rowsPerPage}
                                    onChange={(e) => onRowsPerPageChange(e as any)}
                                >
                                    {[5, 10, 25, 50].map(n => <option key={n} value={n}>{n}</option>)}
                                </select>
                            </div>
                            <span>
                                {totalCount > 0 ? `${from}-${to} de ${totalCount}` : '0 registros'}
                            </span>
                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    disabled={page === 0}
                                    className="min-w-[44px] min-h-[44px] border border-gray-300 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                                    onClick={() => onPageChange(null, page - 1)}
                                >
                                    ←
                                </button>
                                <button
                                    type="button"
                                    disabled={page >= totalPages - 1}
                                    className="min-w-[44px] min-h-[44px] border border-gray-300 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                                    onClick={() => onPageChange(null, page + 1)}
                                >
                                    →
                                </button>
                            </div>
                        </div>
                    </div>
                </>
            )}

            {!loading && totalCount > 0 && (
                <p className="text-xs text-gray-500 text-right mr-2">
                    Total Geral: {totalCount}
                </p>
            )}

            {renderFilterPopover()}
        </div>
    );
};

export default FieldDiaryTableV2;
