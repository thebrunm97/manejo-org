// src/components/PropertyMap/TalhaoDetailsDrawer.tsx

import React, { useState, useEffect } from 'react';
import { 
    X, Trash, Trash2, Sprout, Layers, FlaskConical, ChevronLeft, 
    Save, AlertCircle, LayoutGrid, 
    Pencil, Droplets, TreePine, Loader2, Map, Plus, FileText
} from 'lucide-react';
import { toast } from 'react-toastify';
import { avaliarFosforo, avaliarMateriaOrganica, avaliarPh, avaliarV, converterPh, referenciaDaCultura, type MetodoFosforo, type MetodoPh } from '../../utils/referenciaSolo';
import { lerLaudoPdf, type AmostraLaudo } from '../../utils/lerLaudo';
import { cn } from '../../utils/cn';
import { areaDoTalhao, formatArea } from '../../utils/areaDoTalhao';

interface Canteiro {
    id: string | number;
    nome: string;
    largura_metros: number | string;
    comprimento_metros: number | string;
}

interface Talhao {
    id: string | number;
    nome: string;
    cultura?: string;
    area_ha?: number;
    fill_color?: string;
    border_color?: string;
    /** pH em água. */
    ph_agua?: string | number | null;
    /** pH em CaCl2. */
    ph_solo?: string | number | null;
    v_percent?: string | number;
    materia_organica?: string | number;
    fosforo?: string | number;
    fosforo_metodo?: string | null;
    potassio?: string | number;
    teor_argila?: string | number;
    silte?: string | number;
    areia?: string | number;
    canteiros?: Canteiro[];
    tipo?: string;
    geometry?: string | { type: string; coordinates: number[][][] };
}

interface TalhaoDetailsDrawerProps {
    open: boolean;
    onClose: () => void;
    talhao: Talhao | null;
    onDeleteCanteiro: (id: string | number) => void;
    onUpdateCanteiro: (id: string | number, data: any) => void;
    onCreateCanteiros: (data: any) => void;
    onDeleteTalhao?: (id: string | number) => void;
    onUpdateTalhao?: (id: string | number, data: any) => void;
    onEditMap?: () => void;
    /** Plano Pro: preenche a análise lendo o laudo em PDF. */
    podeLerLaudo?: boolean;
    /** As faixas de solo são de outra região. */
    avisoRegiao?: string | null;
    /** NDVI médio medido para este talhão, quando a camada NDVI foi consultada. */
    ndvi?: { ndvi: number | null; status: string };
}

const TalhaoDetailsDrawer: React.FC<TalhaoDetailsDrawerProps> = ({
    open, onClose, talhao, onDeleteCanteiro, onUpdateCanteiro, onCreateCanteiros, onDeleteTalhao, onUpdateTalhao, onEditMap, podeLerLaudo = false, avisoRegiao, ndvi
}) => {
    const [tabIndex, setTabIndex] = useState(0);
    // No celular o card mostra resumo e ação; abas e conteúdo abrem sob demanda.
    // Enquanto tudo vivia dentro do card, sempre havia um talhão que estourava a
    // altura da tela e o painel voltava a rolar. No desktop não existe: lá o
    // conteúdo é sempre inline.
    const [verDetalhes, setVerDetalhes] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [showDeleteTalhaoConfirm, setShowDeleteTalhaoConfirm] = useState(false);
    const [isEditingTalhao, setIsEditingTalhao] = useState(false);
    const [talhaoEditData, setTalhaoEditData] = useState({
        nome: '', cultura: '', fillColor: '#10B981', borderColor: '#059669'
    });
    const [editingCanteiroId, setEditingCanteiroId] = useState<string | number | null>(null);
    const [canteiroEditData, setCanteiroEditData] = useState({ nome: '', largura: '', comprimento: '' });
    const [formData, setFormData] = useState({
        ph: '', v_percent: '', materia_organica: '', fosforo: '', potassio: '', teor_argila: '', silte: '', areia: ''
    });
    const [metodoPh, setMetodoPh] = useState<MetodoPh | null>(null);
    const [faltaMetodoPh, setFaltaMetodoPh] = useState(false);
    const [metodoP, setMetodoP] = useState<MetodoFosforo | null>(null);
    const [faltaMetodoP, setFaltaMetodoP] = useState(false);
    const [lendoLaudo, setLendoLaudo] = useState(false);
    const [amostras, setAmostras] = useState<AmostraLaudo[]>([]);
    const [amostraUsada, setAmostraUsada] = useState<AmostraLaudo | null>(null);
    const [unitMode] = useState<'percent' | 'g_kg'>('percent');
    const [batchData, setBatchData] = useState({
        type: 'canteiro', baseName: '', width: '', length: '', quantity: 1, isBatch: false, startNumber: 1, depth: '', volume: '', isManualVolume: false
    });

    useEffect(() => {
        setVerDetalhes(false);
    }, [talhao?.id]);

    useEffect(() => {
        if (talhao) {
            setMetodoPh(talhao.ph_agua ? 'agua' : talhao.ph_solo ? 'cacl2' : null);
            setFaltaMetodoPh(false);
            setMetodoP(talhao.fosforo_metodo === 'mehlich' || talhao.fosforo_metodo === 'resina' ? talhao.fosforo_metodo : null);
            setFaltaMetodoP(false);
            setAmostras([]);
            setAmostraUsada(null);
            setFormData({
                ph: String(talhao.ph_agua || talhao.ph_solo || ''), v_percent: String(talhao.v_percent ?? ''), materia_organica: String(talhao.materia_organica ?? ''),
                fosforo: String(talhao.fosforo ?? ''), potassio: String(talhao.potassio ?? ''), teor_argila: String(talhao.teor_argila ?? ''),
                silte: String(talhao.silte ?? ''), areia: String(talhao.areia ?? '')
            });
            setTalhaoEditData({
                nome: talhao.nome || '', cultura: talhao.cultura === 'Não informada' ? '' : talhao.cultura || '',
                fillColor: talhao.fill_color || '#10B981',
                borderColor: talhao.border_color || '#059669'
            });
        }
    }, [talhao]);

    // --- Specialized Empty State Illustration ---
    const EmptyStateIllustration = () => (
        <div className="flex flex-col items-center justify-center py-2 md:py-10 px-4 text-center">
            <div className="relative hidden w-32 h-32 mb-8 md:block">
                {/* Background minimalist elements */}
                <div className="absolute inset-0 bg-emerald-500/5 rounded-full scale-150 blur-3xl animate-pulse" />
                <div className="absolute top-0 left-0 w-full h-full border border-emerald-500/10 rounded-[35%] rotate-12 scale-110" />
                <div className="absolute top-0 left-0 w-full h-full border border-teal-500/5 rounded-[45%] -rotate-12 scale-125" />
                
                {/* Main Icons with layered opacities */}
                <div className="absolute inset-0 flex items-center justify-center">
                    <TreePine className="text-slate-900/10 w-16 h-16 -translate-x-6 translate-y-3" />
                    <Sprout className="text-emerald-600/50 w-22 h-22 -translate-y-4 relative z-10" />
                    <Droplets className="text-blue-400/20 w-12 h-12 translate-x-10 translate-y-8" />
                </div>
            </div>

            {!talhao?.geometry ? (
                <>
                    <h4 className="font-outfit text-xl font-black text-slate-900 mb-2">Falta demarcar a área</h4>
                    <p className="font-sans text-sm text-slate-400 max-w-[260px] leading-relaxed mb-6">
                        O talhão "{talhao?.nome}" ainda não foi desenhado no mapa. Sem a área demarcada, não é possível criar estruturas.
                    </p>
                    <button 
                        onClick={() => onEditMap?.()}
                        className="bg-emerald-600 text-white font-black uppercase tracking-widest text-xs px-6 py-3.5 rounded-2xl shadow-lg shadow-emerald-500/30 hover:bg-emerald-500 active:scale-95 transition-all flex items-center gap-2"
                    >
                        <Pencil size={16} />
                        Demarcar Área no Mapa
                    </button>
                </>
            ) : (
                <>
                    <h4 className="font-outfit text-xl font-black text-slate-900 mb-2">Solo pronto para o plantio</h4>
                    <p className="font-sans text-sm text-slate-400 max-w-[260px] leading-relaxed">
                        Este talhão ainda não possui estruturas definidas. Vamos começar a organizar sua produção?
                    </p>
                </>
            )}
        </div>
    );

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const usarAmostra = (a: AmostraLaudo) => {
        const t = (n?: number) => n === undefined ? '' : String(n).replace('.', ',');
        setFormData({
            ph: t(a.ph), v_percent: t(a.v_percent), materia_organica: t(a.materia_organica), fosforo: t(a.fosforo),
            potassio: t(a.potassio), teor_argila: t(a.teor_argila), silte: t(a.silte), areia: t(a.areia)
        });
        setMetodoPh(a.metodoPh ?? null);
        setMetodoP(a.metodoFosforo ?? null);
        setFaltaMetodoPh(false);
        setFaltaMetodoP(false);
        setAmostraUsada(a);
    };

    const handleLaudo = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const arquivo = e.target.files?.[0];
        e.target.value = '';
        if (!arquivo) return;
        setLendoLaudo(true);
        setAmostraUsada(null);
        try {
            const lidas = await lerLaudoPdf(arquivo);
            setAmostras(lidas);
            if (lidas.length === 1) usarAmostra(lidas[0]);
            if (lidas.length === 0) toast.info('Ainda não conheço o modelo deste laudo. Preencha os números à mão.');
        } catch {
            setAmostras([]);
            toast.error('Não consegui abrir este PDF.');
        } finally {
            setLendoLaudo(false);
        }
    };

    const handleSave = async () => {
        if (!onUpdateTalhao || !talhao) return;
        const ph = parseFloat(formData.ph.replace(',', '.')) || null;
        // As duas escalas dão números diferentes: sem o método, o pH não quer dizer nada.
        if (ph && !metodoPh) {
            setFaltaMetodoPh(true);
            return;
        }
        const fosforo = parseFloat(formData.fosforo.replace(',', '.')) || null;
        if (fosforo && !metodoP) {
            setFaltaMetodoP(true);
            return;
        }
        setSaving(true);
        try {
            const d = {
                ph_agua: metodoPh === 'agua' ? ph : null,
                ph_solo: metodoPh === 'cacl2' ? ph : null,
                v_percent: parseFloat(String(formData.v_percent).replace(',', '.')) || null,
                materia_organica: parseFloat(String(formData.materia_organica).replace(',', '.')) || null,
                fosforo,
                fosforo_metodo: fosforo ? metodoP : null,
                potassio: parseFloat(String(formData.potassio).replace(',', '.')) || null,
                teor_argila: parseFloat(String(formData.teor_argila).replace(',', '.')) || null,
                silte: parseFloat(String(formData.silte).replace(',', '.')) || null,
                areia: parseFloat(String(formData.areia).replace(',', '.')) || null,
            };
            await onUpdateTalhao(talhao.id, d);
            setIsEditing(false);
            toast.success('Dados de solo atualizados!');
        } catch (error) {
            toast.error('Erro ao atualizar dados.');
        } finally {
            setSaving(false);
        }
    };

    const handleSaveTalhaoHeader = async () => {
        if (!onUpdateTalhao || !talhao) return;
        setSaving(true);
        try {
            await onUpdateTalhao(talhao.id, {
                nome: talhaoEditData.nome, cultura: talhaoEditData.cultura,
                fill_color: talhaoEditData.fillColor, border_color: talhaoEditData.borderColor
            });
            setIsEditingTalhao(false);
            toast.success('Talhão atualizado!');
        } catch (error) {
            toast.error('Erro ao atualizar talhão.');
        } finally {
            setSaving(false);
        }
    };

    const handleStartEditCanteiro = (c: any) => {
        setEditingCanteiroId(c.id);
        setCanteiroEditData({ nome: c.nome, largura: String(c.largura_metros || '').replace('.', ','), comprimento: String(c.comprimento_metros || '').replace('.', ',') });
    };

    const handleSaveCanteiroEdit = async () => {
        if (!editingCanteiroId) return;
        setSaving(true);
        try {
            await onUpdateCanteiro(editingCanteiroId, {
                nome: canteiroEditData.nome, 
                largura_metros: parseFloat(canteiroEditData.largura.replace(',', '.')) || null,
                comprimento_metros: parseFloat(canteiroEditData.comprimento.replace(',', '.')) || null
            });
            setEditingCanteiroId(null);
            toast.success('Estrutura atualizada!');
        } catch (error) {
            toast.error('Erro ao atualizar.');
        } finally {
            setSaving(false);
        }
    };

    const handleBatchSave = async () => {
        if (!onCreateCanteiros || !talhao) return;
        setSaving(true);
        try {
            const structs: any[] = [];
            const qty = batchData.isBatch ? batchData.quantity : 1;
            for (let i = 0; i < qty; i++) {
                structs.push({
                    nome: batchData.isBatch ? `${batchData.baseName} ${batchData.startNumber + i}` : batchData.baseName,
                    tipo: batchData.type, largura_metros: parseFloat(batchData.width.replace(',', '.')) || null,
                    comprimento_metros: parseFloat(batchData.length.replace(',', '.')) || null,
                    profundidade_metros: batchData.type === 'tanque' ? parseFloat(batchData.depth.replace(',', '.')) || null : null,
                    volume_m3: batchData.type === 'tanque' ? parseFloat(batchData.volume.replace(',', '.')) || null : null,
                    talhao_id: talhao.id
                });
            }
            await onCreateCanteiros(structs);
            setCreateModalOpen(false);
            toast.success('Estrutura criada!');
        } catch (error) {
            toast.error('Erro ao criar.');
        } finally {
            setSaving(false);
        }
    };

    // Mesma conta do croqui e da etiqueta do mapa: as três telas mostram o mesmo número.
    const [areaNumero, areaUnidade] = formatArea(talhao ? areaDoTalhao(talhao) : 0).split(' ');
    const argila = parseFloat(String(formData.teor_argila).replace(',', '.')) || 0;
    const silte = parseFloat(String(formData.silte).replace(',', '.')) || 0;
    const areia = parseFloat(String(formData.areia).replace(',', '.')) || 0;
    const total = argila + silte + areia;
    const baseEsperada = unitMode === 'percent' ? 100 : 1000;
    let classificacao = 'Sem dado';
    if (total > 0) {
        if (argila > 35) classificacao = 'Argiloso';
        else if (argila > 15 && areia > 45) classificacao = 'Franco-Arenoso';
        else if (argila < 15 && areia > 70) classificacao = 'Arenoso';
        else classificacao = 'Franco';
    }

    const getIcon = (name: string, color?: string) => {
        const lower = name?.toLowerCase() || '';
        const baseColor = color || (talhao?.tipo === 'agua' ? '#3B82F6' : '#10B981');
        if (lower.includes('tanque') || lower.includes('água')) return <Droplets style={{ color: baseColor }} size={18} />;
        if (lower.includes('linha') || lower.includes('saf')) return <TreePine style={{ color: baseColor }} size={18} />;
        return <Sprout style={{ color: baseColor }} size={18} />;
    };

    if (!talhao) return null;

    const referencia = referenciaDaCultura(talhao.cultura);
    const phConvertido = metodoPh && converterPh(formData.ph, metodoPh);

    return (
        <div className="talhao-details-container font-sans text-slate-900">
            {/* No desktop o painel fica à DIREITA. Tentamos a esquerda para acompanhar
                o desenho, mas lá o espaço já é do menu lateral: o painel cobria os
                cards do croqui e os controles de zoom. O lado livre é este — as
                camadas do mapa é que foram para a esquerda. */}
            <div className={cn("fixed inset-x-0 bottom-0 md:inset-y-0 md:right-8 md:left-auto md:max-w-md z-[2000] pointer-events-none transition-all duration-500 flex items-start md:items-center p-3 pt-[4.75rem] md:p-0", open ? "visible" : "invisible")}>
                <div className={cn(
                    // Passo 1 do alinhamento visual: branco sólido em vez de vidro,
                    // cantos de 26px e sombra baixa e difusa — os mesmos valores do
                    // painel de camadas e dos cards do croqui. O vidro com 48px de
                    // raio era a única superfície do app com essa linguagem.
                    "relative bg-white shadow-[0_30px_70px_-28px_rgba(15,23,42,0.6)] flex flex-col overflow-hidden transition-all duration-500 transform pointer-events-auto",
                    "md:w-[28rem] md:rounded-[26px] md:max-h-[94vh] md:border md:border-slate-100",
                    // No celular o card começa logo abaixo do botão de camadas (4,75rem
                    // = os 16px do topo, os 44px do botão e um respiro) e vai até
                    // a margem de baixo. Centralizar deixava um vão grande no topo
                    // e, pior, espremia a altura a ponto de o conteúdo rolar.
                    "relative w-full rounded-[26px]",
                    // Resumo: altura pelo conteúdo, o mapa continua visível atrás.
                    // Detalhes: também pelo conteúdo, até a altura disponível; altura
                    // fixa deixava meia tela em branco com poucas estruturas.
                    "h-auto max-h-[calc(100dvh-5.75rem)]",
                    open ? "translate-y-0 md:translate-x-0 opacity-100" : "translate-y-8 md:translate-x-12 opacity-0"
                )}>
                    {/* Glass Header */}
                    <div className="relative shrink-0">
                        {/* Mobile Handle Indicator */}
                        <div className="md:hidden w-full flex justify-center pt-2">
                            <div className="w-10 h-1 bg-slate-200 rounded-full" />
                        </div>
                        
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-2 pb-3 md:p-6 shrink-0 bg-transparent">
                            <div
                                className="w-10 h-10 md:w-[46px] md:h-[46px] rounded-full flex items-center justify-center shrink-0 shadow-[0_8px_20px_-8px_rgba(5,150,105,0.7)]"
                                style={{ backgroundColor: talhao.fill_color || '#059669' }}
                            >
                                {getIcon(talhao.nome, '#ffffff')}
                            </div>
                            <div className="flex-1 overflow-hidden min-w-0">
                                {isEditingTalhao ? (
                                    <div className="space-y-2">
                                        <input autoFocus aria-label="Nome do talhão" value={talhaoEditData.nome} onChange={e=>setTalhaoEditData({...talhaoEditData, nome: e.target.value})} className="w-full font-outfit text-xl font-black bg-white/50 border-b-2 border-emerald-500 outline-none px-1 py-0.5" />
                                        <input aria-label="Cultura do talhão" placeholder="Cultura (ex.: alface)" value={talhaoEditData.cultura} onChange={e=>setTalhaoEditData({...talhaoEditData, cultura: e.target.value})} className="w-full text-base font-semibold bg-white/50 border-b-2 border-emerald-500 outline-none px-1 py-0.5" />
                                    </div>
                                ) : (
                                    <>
                                        <h3 className="font-outfit text-[19px] font-extrabold text-slate-900 leading-tight line-clamp-2 break-words tracking-tight">{talhao.nome || "Talhão"}</h3>
                                        <p className="font-sans text-[13px] font-semibold text-slate-400 mt-0.5 truncate">
                                            {talhao.cultura || "Sem cultura definida"}
                                        </p>
                                    </>
                                )}
                            </div>
                            <button 
                                onClick={onClose} 
                                className="w-11 h-11 -mr-2 md:mr-0 md:w-9 md:h-9 shrink-0 flex items-center justify-center text-slate-500 hover:text-slate-900 md:order-last transition-all cursor-pointer"
                                title="Fechar"
                                aria-label="Fechar"
                            >
                                <X size={24} strokeWidth={2.5} />
                            </button>
                            {/* No celular as ações descem para uma linha própria, com nome: ao lado
                                do título elas cortavam o nome do talhão. */}
                            <div className="order-last flex basis-full items-center gap-2 md:order-none md:basis-auto md:px-1">
                                {!isEditingTalhao ? (
                                    <>
                                        <button 
                                            onClick={() => {
                                                if (onEditMap) onEditMap();
                                            }} 
                                            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-bold md:h-9 md:w-9 md:flex-none md:rounded-full transition-all cursor-pointer text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                                            title="Editar área no mapa"
                                            aria-label="Editar área no mapa"
                                        >
                                            <Map size={16} strokeWidth={2.5} /> <span className="md:hidden">Área</span>
                                        </button>
                                        <button 
                                            onClick={() => setIsEditingTalhao(true)} 
                                            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-bold md:h-9 md:w-9 md:flex-none md:rounded-full transition-all cursor-pointer text-slate-600 bg-slate-100 hover:text-slate-900 hover:bg-slate-200"
                                            title="Editar"
                                        >
                                            <Pencil size={16} /> <span className="md:hidden">Editar</span>
                                        </button>
                                        <button 
                                            onClick={() => setShowDeleteTalhaoConfirm(true)} 
                                            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-bold md:h-9 md:w-9 md:flex-none md:rounded-full transition-all cursor-pointer text-red-600 bg-red-50 hover:bg-red-100"
                                            title="Excluir"
                                        >
                                            <Trash size={16} /> <span className="md:hidden">Excluir</span>
                                        </button>
                                    </>
                                ) : (
                                    <button 
                                        onClick={handleSaveTalhaoHeader} 
                                        disabled={saving}
                                        className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-bold md:h-9 md:w-9 md:flex-none md:rounded-full transition-all cursor-pointer text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50"
                                        title="Salvar"
                                    >
                                        {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={16} />} <span className="md:hidden">Salvar</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                    
                    {/* Resumo do talhão: os números que o produtor procura primeiro,
                        antes de decidir em qual aba entrar. */}
                    <div className="px-4 md:px-8 mb-3 md:mb-5 shrink-0">
                        <div className="grid grid-cols-3 gap-2">
                            <div className="border border-slate-200 min-w-0 rounded-xl md:rounded-[18px] px-3 py-2.5 md:px-4 md:py-3.5 flex flex-col gap-1">
                                <span className="font-outfit text-[21px] font-extrabold text-slate-900 leading-none tracking-tight">
                                    {areaNumero}<span className="text-xs font-bold text-slate-400 ml-1">{areaUnidade}</span>
                                </span>
                                <span className="text-xs font-semibold text-slate-500 md:text-[10px] md:font-black md:uppercase md:tracking-widest md:text-slate-400">Área</span>
                            </div>
                            <div className="border border-slate-200 min-w-0 rounded-xl md:rounded-[18px] px-3 py-2.5 md:px-4 md:py-3.5 flex flex-col gap-1">
                                <span className="font-outfit text-[21px] font-extrabold text-slate-900 leading-none tracking-tight">
                                    {talhao.canteiros?.length ?? 0}
                                </span>
                                <span className="text-xs font-semibold text-slate-500 md:text-[10px] md:font-black md:uppercase md:tracking-widest md:text-slate-400">Estruturas</span>
                            </div>
                            {/* Mostra o NDVI quando o mapa mediu; senão o pH. O rótulo
                                diz qual é, então não há ambiguidade. Um NDVI sem pixel
                                válido aparece como travessão, nunca como zero. */}
                            {ndvi ? (
                                <div className="border border-slate-200 min-w-0 rounded-xl md:rounded-[18px] px-3 py-2.5 md:px-4 md:py-3.5 flex flex-col gap-1">
                                    <span className="font-outfit text-[21px] font-extrabold text-slate-900 leading-none tracking-tight">
                                        {ndvi.ndvi !== null && ndvi.ndvi !== undefined
                                            ? ndvi.ndvi.toFixed(2).replace('.', ',')
                                            : '—'}
                                    </span>
                                    <span className="text-xs font-semibold text-slate-500 md:text-[10px] md:font-black md:uppercase md:tracking-widest md:text-slate-400">
                                        {ndvi.status === 'ok' ? 'NDVI médio' : 'Sem imagem'}
                                    </span>
                                </div>
                            ) : (
                                <div className="border border-slate-200 min-w-0 rounded-xl md:rounded-[18px] px-3 py-2.5 md:px-4 md:py-3.5 flex flex-col gap-1">
                                    <span className="font-outfit text-[21px] font-extrabold text-slate-900 leading-none tracking-tight">
                                        {String(talhao.ph_agua || talhao.ph_solo || '—').replace('.', ',')}
                                    </span>
                                    <span className="text-xs font-semibold text-slate-500 md:text-[10px] md:font-black md:uppercase md:tracking-widest md:text-slate-400">pH solo</span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Ação principal do celular: abre abas e conteúdo. */}
                    {!verDetalhes && (
                        <div className="px-4 pb-4 shrink-0 space-y-2 md:hidden">
                            {/* Sem a área, nada mais no talhão funciona: o caminho fica logo à mão. */}
                            {!talhao.geometry && (
                                <button
                                    onClick={() => onEditMap?.()}
                                    className="w-full min-h-12 rounded-xl bg-emerald-600 text-white text-sm font-bold flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform"
                                >
                                    <Pencil size={16} strokeWidth={2.5} />
                                    Demarcar área no mapa
                                </button>
                            )}
                            <button
                                onClick={() => setVerDetalhes(true)}
                                className={cn(
                                    talhao.geometry ? "bg-emerald-600 text-white" : "bg-emerald-50 text-emerald-700",
                                    "w-full min-h-12 rounded-xl text-sm font-bold flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform"
                                )}
                            >
                                <LayoutGrid size={16} strokeWidth={2.5} />
                                Ver estruturas e solo
                            </button>
                        </div>
                    )}

                    {/* Voltar ao resumo, no celular. */}
                    {verDetalhes && (
                        <div className="px-4 shrink-0 md:hidden">
                            <button
                                onClick={() => setVerDetalhes(false)}
                                className="flex min-h-11 items-center gap-1 text-sm font-semibold text-slate-600"
                            >
                                <ChevronLeft size={14} strokeWidth={3} />
                                Voltar ao resumo
                            </button>
                        </div>
                    )}

                    {/* Premium Segmented Control Tabs */}
                    <div className={cn("px-4 md:px-8 mb-3 md:mb-6 shrink-0", verDetalhes ? "block" : "hidden md:block")}>
                        <div className="flex bg-slate-100 p-1 rounded-full gap-1">
                            <button onClick={() => setTabIndex(0)} className={cn(
                                "flex-1 min-h-11 md:min-h-0 py-2.5 text-sm font-bold md:text-[10px] md:font-black md:uppercase md:tracking-widest flex items-center justify-center gap-2 rounded-full transition-all",
                                tabIndex === 0 ? "bg-white text-slate-900 shadow-[0_6px_18px_-8px_rgba(15,23,42,0.35)]" : "text-slate-400 hover:text-slate-500"
                            )}>
                                <LayoutGrid size={14} strokeWidth={2.5} /> Estrutura
                            </button>
                            <button onClick={() => setTabIndex(1)} className={cn(
                                "flex-1 min-h-11 md:min-h-0 py-2.5 text-sm font-bold md:text-[10px] md:font-black md:uppercase md:tracking-widest flex items-center justify-center gap-2 rounded-full transition-all",
                                tabIndex === 1 ? "bg-white text-slate-900 shadow-[0_6px_18px_-8px_rgba(15,23,42,0.35)]" : "text-slate-400 hover:text-slate-500"
                            )}>
                                <FlaskConical size={14} strokeWidth={2.5} /> Saúde Solo
                            </button>
                        </div>
                    </div>

                    <div className={cn("flex-1 min-h-0 overflow-y-auto px-4 md:px-8 pb-4 md:pb-8 scrollbar-hidden", verDetalhes ? "block" : "hidden md:block")}>
                        {tabIndex === 0 && (
                            <div className="space-y-2 md:space-y-4 animate-in fade-in duration-300">
                                {talhao.canteiros?.length === 0 ? (
                                    <EmptyStateIllustration />
                                ) : (
                                    talhao.canteiros?.map((c: any) => (
                                        <div key={c.id} className="p-3 md:p-5 bg-white border border-slate-200/60 rounded-xl md:rounded-[18px] flex items-center justify-between gap-2 group transition-all duration-300 hover:border-emerald-200 hover:shadow-[0_12px_24px_-8px_rgba(16,185,129,0.1)] hover:-translate-y-0.5">
                                            <div className="flex min-w-0 items-center gap-3 md:gap-5">
                                                <div className="w-10 h-10 md:w-14 md:h-14 shrink-0 bg-slate-50 rounded-[14px] flex items-center justify-center border border-slate-100 group-hover:bg-emerald-50 group-hover:border-emerald-100/50 transition-colors shadow-sm">
                                                    {getIcon(c.nome)}
                                                </div>
                                                <div className="min-w-0">
                                                    <h4 className="font-outfit text-base font-black text-slate-900 tracking-tight break-words">{c.nome}</h4>
                                                    <div className="flex flex-wrap items-center gap-x-2 mt-0.5">
                                                        <span className="font-sans text-xs text-slate-500 font-semibold whitespace-nowrap">{c.largura_metros}m <span className="text-slate-300">×</span> {c.comprimento_metros}m</span>
                                                        <span className="w-1 h-1 rounded-full bg-slate-200" />
                                                        <span className="font-sans text-xs text-emerald-700 font-semibold">Ativo</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-1.5 transition-all md:scale-95 md:opacity-0 md:group-hover:scale-100 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                                                <button 
                                                    onClick={(e)=>{
                                                        e.stopPropagation();
                                                        handleStartEditCanteiro(c);
                                                    }} 
                                                    aria-label={`Editar ${c.nome}`}
                                                    className="w-11 h-11 md:w-10 md:h-10 flex items-center justify-center text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-white rounded-[14px] shadow-sm transform hover:scale-110 active:scale-95 transition-all border border-transparent hover:border-slate-100"
                                                >
                                                    <Pencil size={16} />
                                                </button>
                                                <button 
                                                    onClick={(e)=>{
                                                        e.stopPropagation();
                                                        onDeleteCanteiro(c.id);
                                                    }} 
                                                    aria-label={`Excluir ${c.nome}`}
                                                    className="w-11 h-11 md:w-10 md:h-10 flex items-center justify-center text-red-600 hover:text-red-500 bg-slate-50 hover:bg-red-50 rounded-[14px] shadow-sm transform hover:scale-110 active:scale-95 transition-all border border-transparent hover:border-slate-100"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}

                                {/* Forest-to-DeepSea CTA Button with Glow and Golden Accents */}
                                <button
                                    onClick={()=>setCreateModalOpen(true)}
                                    className="w-full min-h-12 mt-2 md:mt-6 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl flex items-center justify-center gap-2.5 active:scale-[0.98] transition-all"
                                >
                                    <Plus size={16} strokeWidth={3} />
                                    Nova estrutura
                                </button>
                            </div>
                        )}

                        {tabIndex === 1 && (
                            <div className="space-y-3 md:space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
                                {/* Physical Composition Card - Premium Glass */}
                                <div className="bg-white border border-slate-200/60 rounded-2xl p-4 md:rounded-[26px] md:p-8 shadow-soft relative overflow-hidden group">
                                    <div className="absolute top-0 right-0 p-8 opacity-[0.03] group-hover:opacity-[0.05] transition-opacity">
                                        <Layers size={80} strokeWidth={1} />
                                    </div>
                                    
                                    <div className="flex items-center gap-3 mb-3 md:gap-4 md:mb-8">
                                        <div className="w-12 h-12 bg-emerald-500/10 rounded-[18px] flex items-center justify-center border border-emerald-500/20">
                                            <Layers size={22} className="text-emerald-700" />
                                        </div>
                                        <div>
                                            <p className="font-sans text-[10px] font-black uppercase tracking-widest text-slate-400 mb-0.5">Composição Física</p>
                                            <h4 className="font-outfit text-xl font-black text-slate-900">{classificacao}</h4>
                                        </div>
                                    </div>
                                    
                                    {/* Segmented Bar with Premium Look */}
                                    <div className="h-5 w-full bg-slate-100/80 rounded-full overflow-hidden flex p-1 border border-slate-200/30 mb-3 md:mb-8 items-center shadow-[inset_0_2px_4px_rgba(0,0,0,0.05)]">
                                        <div className="h-full bg-emerald-600 rounded-full transition-all duration-1000 shadow-[0_0_12px_rgba(5,150,105,0.4)]" style={{ width: `${Math.min(100, (argila/baseEsperada)*100)}%` }} />
                                        <div className="h-full bg-amber-400 rounded-full transition-all duration-1000 delay-200 shadow-[0_0_12px_rgba(251,191,36,0.3)] mx-0.5" style={{ width: `${Math.min(100, (silte/baseEsperada)*100)}%` }} />
                                        <div className="h-full bg-sky-400 rounded-full transition-all duration-1000 delay-400 shadow-[0_0_12px_rgba(56,189,248,0.3)]" style={{ width: `${Math.min(100, (areia/baseEsperada)*100)}%` }} />
                                    </div>

                                    <div className="grid grid-cols-3 gap-2">
                                        {[
                                            { label: 'Argila', val: argila, color: 'bg-emerald-500' },
                                            { label: 'Silte', val: silte, color: 'bg-amber-400' },
                                            { label: 'Areia', val: areia, color: 'bg-sky-400' }
                                        ].map(item => (
                                            <div key={item.label} className="text-center bg-slate-50/50 py-2 rounded-xl border border-slate-100/50">
                                                <div className={cn("w-1.5 h-1.5 rounded-full mx-auto mb-1.5 shadow-sm", item.color)} />
                                                <p className="font-sans text-[9px] font-black text-slate-400 uppercase tracking-widest">{item.label}</p>
                                                <p className="font-outfit text-sm font-black text-slate-900">{total > 0 ? `${item.val}%` : '--'}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* CHEMICAL METRICS - BENTO GRID REFACTORED */}
                                <div className="grid grid-cols-2 gap-2 md:gap-4 md:pb-2">
                                    {[
                                        { l: 'pH Solo', v: formData.ph, u: metodoPh === 'agua' ? 'em água' : metodoPh === 'cacl2' ? 'CaCl₂' : '', i: <FlaskConical size={16} />, c: 'emerald', s: avaliarPh(formData.ph, metodoPh, talhao.cultura) },
                                        { l: 'V % Sat.', v: formData.v_percent, u: '%', i: <Droplets size={16} />, c: 'sky', s: avaliarV(formData.v_percent, talhao.cultura) },
                                        { l: 'Mat. Org.', v: formData.materia_organica, u: '%', i: <Layers size={16} />, c: 'amber', s: avaliarMateriaOrganica(formData.materia_organica) },
                                        { l: 'Fósforo', v: formData.fosforo, u: 'mg/dm³', i: <Sprout size={16} />, c: 'emerald', s: avaliarFosforo(formData.fosforo, metodoP, formData.teor_argila, talhao.cultura) }
                                    ].map((m, i) => (
                                        <div key={i} className="group relative bg-white border border-slate-200/60 p-3 rounded-2xl md:p-6 md:rounded-[26px] transition-all duration-300 hover:shadow-[0_20px_40px_-16px_rgba(0,0,0,0.08)] hover:-translate-y-1 overflow-hidden">
                                            <div className="absolute -top-4 -right-4 w-16 h-16 bg-slate-50 rounded-full group-hover:scale-150 transition-transform duration-500 opacity-20" />
                                            
                                            <div className="flex items-center justify-between mb-2 md:mb-5 relative z-10">
                                                <div className={cn(
                                                    "w-10 h-10 rounded-[14px] flex items-center justify-center shadow-sm",
                                                    m.c === 'emerald' ? "bg-emerald-50 text-emerald-600 border border-emerald-100/50" : m.c === 'sky' ? "bg-sky-50 text-sky-600 border border-sky-100/50" : "bg-amber-50 text-amber-600 border border-amber-100/50"
                                                )}>
                                                    {m.i}
                                                </div>
                                                <span className={cn(
                                                    "text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full",
                                                    m.s.tom === 'bom' ? "bg-emerald-500/10 text-emerald-700" : m.s.tom === 'neutro' ? "bg-slate-100 text-slate-600" : "bg-amber-500/10 text-amber-700"
                                                )}>{m.s.texto}</span>
                                            </div>
                                            
                                            <div className="relative z-10">
                                                <h5 className="font-outfit text-xl md:text-[28px] font-extrabold text-slate-900 tracking-tight">
                                                    {m.v ? m.v.replace('.', ',') : '--'}
                                                </h5>
                                                <div className="flex items-center gap-1.5 mt-1">
                                                    <span className="font-sans text-[10px] font-black text-slate-400/80 uppercase tracking-widest">{m.l}</span>
                                                    {m.u && <span className="font-sans text-[10px] font-bold text-slate-500">({m.u})</span>}
                                                </div>
                                                {m.s.ideal && <p className="mt-1 text-xs font-semibold text-slate-600">Ideal: {m.s.ideal}</p>}
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <p className="px-1 text-xs leading-relaxed text-slate-600">
                                    {referencia
                                        ? <>Faixas para <strong>{referencia.nome}</strong>. Fonte: manual de Minas Gerais (5ª Aproximação); pH: {referencia.fontePh}. Fósforo: {metodoP === 'resina' ? 'método resina, Boletim 100 (IAC)' : 'método Mehlich-1, manual de Minas'}. Matéria orgânica: classe geral, igual para todas as culturas.</>
                                        : <>Para comparar com o ideal, toque em Editar e informe a cultura do talhão. {talhao.cultura && 'Ainda não temos referência para todas as culturas.'}</>}
                                </p>
                                {referencia && avisoRegiao && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-950">{avisoRegiao}</p>}

                                <button onClick={()=>setIsEditing(true)} className="w-full min-h-12 bg-slate-50 hover:bg-slate-100 text-slate-900 font-bold text-sm rounded-xl transition-all border border-slate-200 flex items-center justify-center gap-2 group">
                                    <Pencil size={14} className="group-hover:rotate-12 transition-transform" />
                                    Editar Análise Completa
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {isEditing && (
                <div className="fixed inset-0 z-[3000] flex md:items-center items-end justify-center p-0 md:p-4 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="bg-white w-full max-w-lg md:rounded-[26px] rounded-t-3xl px-4 pt-3 pb-4 md:p-6 shadow-2xl overflow-y-auto max-h-[90dvh] md:max-h-[90vh] [&::-webkit-scrollbar]:hidden animate-in slide-in-from-bottom-10 duration-500">
                        {/* Mobile Handle */}
                        <div className="md:hidden w-full flex justify-center pb-3">
                            <div className="w-10 h-1 bg-slate-200 rounded-full" />
                        </div>
                        <h3 className="text-lg font-black text-slate-900 mb-3">Análise de Solo</h3>
                        {podeLerLaudo ? (
                            <div className="mb-3 space-y-2">
                                <label className={cn("flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-600 text-sm font-bold text-emerald-800 focus-within:ring-2 focus-within:ring-emerald-600", lendoLaudo && "pointer-events-none opacity-60")}>
                                    {lendoLaudo ? <Loader2 size={18} className="animate-spin" /> : <FileText size={18} />}
                                    {lendoLaudo ? 'Lendo o laudo...' : 'Preencher com o laudo em PDF'}
                                    <input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={handleLaudo} disabled={lendoLaudo} />
                                </label>
                                {amostras.length > 1 && (
                                    <fieldset>
                                        <legend className="mb-1.5 text-sm font-bold text-slate-700">Qual amostra é deste talhão?</legend>
                                        <div className="max-h-52 space-y-1.5 overflow-y-auto">
                                            {amostras.map(a => (
                                                <button key={a.codigo} type="button" aria-pressed={amostraUsada?.codigo === a.codigo} onClick={() => usarAmostra(a)}
                                                    className={cn("flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm font-semibold", amostraUsada?.codigo === a.codigo ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-slate-200 text-slate-700")}>
                                                    <span className="min-w-0 truncate">{a.nome || 'Amostra'} · {a.codigo}</span>
                                                    {a.profundidade && <span className="shrink-0 text-xs text-slate-600">{a.profundidade} cm</span>}
                                                </button>
                                            ))}
                                        </div>
                                    </fieldset>
                                )}
                                {amostraUsada && (
                                    <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-900">
                                        Preenchi com a amostra <strong>{amostraUsada.codigo}</strong>{amostraUsada.nome && ` (${amostraUsada.nome})`}. Confira com o laudo antes de salvar.
                                        {amostraUsada.teor_argila === undefined && ' A argila não veio neste laudo.'}
                                    </p>
                                )}
                            </div>
                        ) : (
                            <p className="mb-3 text-xs text-slate-600">No plano Pro, o app lê o laudo em PDF e preenche tudo.</p>
                        )}
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1"><label htmlFor="solo-ph" className="text-xs font-bold text-slate-600">pH do solo</label><input id="solo-ph" inputMode="decimal" className="w-full px-3 py-2.5 text-base bg-slate-50 border rounded-xl outline-none focus:border-emerald-500" name="ph" value={formData.ph} onChange={handleChange} /></div>
                                <div className="space-y-1"><label className="text-xs font-bold text-slate-600">V %</label><input className="w-full px-3 py-2.5 text-base bg-slate-50 border rounded-xl outline-none focus:border-emerald-500" name="v_percent" value={formData.v_percent} onChange={handleChange} /></div>
                            </div>
                            <fieldset className="space-y-1.5">
                                <legend className="text-xs font-bold text-slate-600">Como o pH foi medido?</legend>
                                <div className="grid grid-cols-2 gap-3">
                                    {([['agua', 'Em água (H₂O)'], ['cacl2', 'Em CaCl₂']] as const).map(([valor, rotulo]) => (
                                        <button
                                            key={valor}
                                            type="button"
                                            aria-pressed={metodoPh === valor}
                                            onClick={() => { setMetodoPh(valor); setFaltaMetodoPh(false); }}
                                            className={cn(
                                                "min-h-12 rounded-xl border text-sm font-bold transition-colors",
                                                metodoPh === valor ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-700"
                                            )}
                                        >
                                            {rotulo}
                                        </button>
                                    ))}
                                </div>
                                <p role={faltaMetodoPh ? 'alert' : undefined} className={cn("text-xs", faltaMetodoPh ? "font-bold text-red-700" : "text-slate-600")}>
                                    {faltaMetodoPh ? 'Escolha como o pH foi medido para salvar.' : 'Está escrito no laudo, ao lado do pH.'}
                                </p>
                                {metodoPh && phConvertido && (
                                    <p className="text-xs text-slate-600">
                                        Equivale a cerca de <strong>{phConvertido}</strong> {metodoPh === 'agua' ? 'em CaCl₂' : 'em água'}. É uma estimativa: salve o número do laudo.
                                    </p>
                                )}
                            </fieldset>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1"><label htmlFor="solo-materia_organica" className="text-xs font-bold text-slate-600">Mat. orgânica (%)</label><input id="solo-materia_organica" inputMode="decimal" className="w-full px-3 py-2.5 text-base bg-slate-50 border rounded-xl outline-none focus:border-emerald-500" name="materia_organica" value={formData.materia_organica} onChange={handleChange} /></div>
                                <div className="space-y-1"><label htmlFor="solo-fosforo" className="text-xs font-bold text-slate-600">Fósforo (mg/dm³)</label><input id="solo-fosforo" inputMode="decimal" className="w-full px-3 py-2.5 text-base bg-slate-50 border rounded-xl outline-none focus:border-emerald-500" name="fosforo" value={formData.fosforo} onChange={handleChange} /></div>
                            </div>
                            <fieldset className="space-y-1.5">
                                <legend className="text-xs font-bold text-slate-600">Como o fósforo foi medido?</legend>
                                <div className="grid grid-cols-2 gap-3">
                                    {([['mehlich', 'Mehlich'], ['resina', 'Resina']] as const).map(([valor, rotulo]) => (
                                        <button
                                            key={valor}
                                            type="button"
                                            aria-pressed={metodoP === valor}
                                            onClick={() => { setMetodoP(valor); setFaltaMetodoP(false); }}
                                            className={cn(
                                                "min-h-12 rounded-xl border text-sm font-bold transition-colors",
                                                metodoP === valor ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-700"
                                            )}
                                        >
                                            {rotulo}
                                        </button>
                                    ))}
                                </div>
                                <p role={faltaMetodoP ? 'alert' : undefined} className={cn("text-xs", faltaMetodoP ? "font-bold text-red-700" : "text-slate-600")}>
                                    {faltaMetodoP ? 'Escolha como o fósforo foi medido para salvar.' : 'No laudo aparece como P(melh) ou P(res).'}
                                </p>
                            </fieldset>
                            <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3">
                                <div className="space-y-1"><label className="text-xs font-bold text-emerald-700">Argila (%)</label><input className="w-full px-3 py-2.5 text-base bg-emerald-50/50 border border-emerald-100 rounded-xl" name="teor_argila" value={formData.teor_argila} onChange={handleChange} /></div>
                                <div className="space-y-1"><label className="text-xs font-bold text-slate-600">Silte (%)</label><input className="w-full px-3 py-2.5 text-base bg-slate-50 border rounded-xl" name="silte" value={formData.silte} onChange={handleChange} /></div>
                                <div className="space-y-1"><label className="text-xs font-bold text-slate-600">Areia (%)</label><input className="w-full px-3 py-2.5 text-base bg-slate-50 border rounded-xl" name="areia" value={formData.areia} onChange={handleChange} /></div>
                                <div className="space-y-1"><label htmlFor="solo-potassio" className="text-xs font-bold text-slate-600">Potássio (mg/dm³)</label><input id="solo-potassio" inputMode="decimal" className="w-full px-3 py-2.5 text-base bg-slate-50 border rounded-xl" name="potassio" value={formData.potassio} onChange={handleChange} /></div>
                            </div>
                        </div>
                        <div className="mt-4 flex gap-3">
                            <button onClick={()=>setIsEditing(false)} className="flex-1 min-h-12 font-bold text-slate-600">Cancelar</button>
                            <button 
                                onClick={handleSave} 
                                disabled={saving}
                                className="flex-[2] min-h-12 bg-emerald-600 text-white font-black rounded-xl disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                                {saving && <Loader2 size={16} className="animate-spin" />}
                                {saving ? 'Salvando...' : 'Salvar Dados'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {editingCanteiroId && (
                <div className="fixed inset-0 z-[3000] flex md:items-center items-end justify-center p-0 md:p-4 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="bg-white w-full max-w-md md:rounded-[26px] rounded-t-3xl px-4 pt-3 pb-4 md:p-6 shadow-2xl animate-in slide-in-from-bottom-10 duration-500">
                        {/* Mobile Handle */}
                        <div className="md:hidden w-full flex justify-center pb-3">
                            <div className="w-10 h-1 bg-slate-200 rounded-full" />
                        </div>
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-8 h-8 bg-emerald-50 rounded-lg flex items-center justify-center">
                                <Pencil size={16} className="text-emerald-600" />
                            </div>
                            <h3 className="text-lg font-black text-slate-900">Editar Estrutura</h3>
                        </div>
                        <div className="space-y-3">
                            <div className="space-y-1">
                                <label className="text-xs font-bold text-slate-600">Nome da Estrutura</label>
                                <input className="w-full bg-slate-50 border px-3 py-2.5 rounded-xl text-base font-black focus:border-emerald-500 outline-none" value={canteiroEditData.nome} onChange={e=>setCanteiroEditData({...canteiroEditData, nome: e.target.value})} placeholder="Ex: Canteiro 1" />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="text-xs font-bold text-slate-600">Largura (m)</label>
                                    <input inputMode="decimal" className="w-full bg-slate-50 border px-3 py-2.5 rounded-xl text-base text-center font-black focus:border-emerald-500 outline-none" value={canteiroEditData.largura} onChange={e=>setCanteiroEditData({...canteiroEditData, largura: e.target.value})} placeholder="Largura" />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs font-bold text-slate-600">Comprimento (m)</label>
                                    <input inputMode="decimal" className="w-full bg-slate-50 border px-3 py-2.5 rounded-xl text-base text-center font-black focus:border-emerald-500 outline-none" value={canteiroEditData.comprimento} onChange={e=>setCanteiroEditData({...canteiroEditData, comprimento: e.target.value})} placeholder="Comp." />
                                </div>
                            </div>
                        </div>
                        <div className="mt-4 flex gap-3">
                            <button onClick={()=>setEditingCanteiroId(null)} className="flex-1 min-h-12 font-bold text-slate-600">Cancelar</button>
                            <button 
                                onClick={handleSaveCanteiroEdit} 
                                disabled={saving}
                                className="flex-[1.5] min-h-12 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                                {saving && <Loader2 size={16} className="animate-spin" />}
                                {saving ? 'Salvando...' : 'Salvar Alterações'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showDeleteTalhaoConfirm && (
                <div className="fixed inset-0 z-[3000] flex md:items-center items-end justify-center p-0 md:p-4 bg-slate-900/60 backdrop-blur-md animate-in zoom-in duration-300">
                    <div className="bg-white w-full max-w-sm md:rounded-[26px] rounded-t-[40px] p-6 md:p-8 shadow-2xl text-center animate-in slide-in-from-bottom-10 duration-500">
                        {/* Mobile Handle */}
                        <div className="md:hidden w-full flex justify-center pb-6">
                            <div className="w-12 h-1.5 bg-slate-100 rounded-full" />
                        </div>
                        <div className="w-20 h-20 bg-red-50 rounded-[18px] flex items-center justify-center mx-auto mb-6">
                            <AlertCircle size={40} className="text-red-500 underline-offset-4" />
                        </div>
                        <h3 className="text-xl font-black text-slate-900 mb-2">Excluir Talhão?</h3>
                        <p className="text-sm text-slate-500 font-medium mb-8">Esta ação é irreversível e removerá todas as estruturas vinculadas a este talhão ({talhao.nome}).</p>
                        <div className="flex flex-col gap-2">
                            <button onClick={() => {onDeleteTalhao?.(talhao.id); setShowDeleteTalhaoConfirm(false);}} className="w-full py-4 bg-red-500 hover:bg-red-600 text-white font-black rounded-2xl shadow-lg shadow-red-200 transition-all">Sim, Excluir Tudo</button>
                            <button onClick={()=>setShowDeleteTalhaoConfirm(false)} className="w-full py-4 text-slate-400 font-black uppercase tracking-widest text-[10px]">Manter Talhão</button>
                        </div>
                    </div>
                </div>
            )}

            {createModalOpen && (
                <div className="fixed inset-0 z-[3000] flex md:items-center items-end justify-center p-0 md:p-4 bg-slate-900/60 backdrop-blur-md">
                    <div className="bg-white w-full max-w-md md:rounded-[26px] rounded-t-3xl px-4 pt-3 pb-4 md:p-6 shadow-2xl animate-in slide-in-from-bottom-10 duration-500">
                        {/* Mobile Handle */}
                        <div className="md:hidden w-full flex justify-center pb-3">
                            <div className="w-10 h-1 bg-slate-200 rounded-full" />
                        </div>
                        <h3 className="text-lg font-black text-slate-900 mb-3">Nova Estrutura</h3>
                        <div className="space-y-3">
                            <input aria-label="Nome da estrutura" className="w-full bg-slate-50 border px-3 py-2.5 rounded-xl text-base font-black" value={batchData.baseName} onChange={e=>setBatchData({...batchData, baseName: e.target.value})} placeholder="Nome (ex: Canteiro 1)" />
                            <div className="grid grid-cols-2 gap-3">
                                <label className="space-y-1">
                                    <span className="block text-xs font-bold text-slate-600">Largura (m)</span>
                                    <input inputMode="decimal" className="w-full bg-slate-50 border px-3 py-2.5 rounded-xl text-base text-center font-black" value={batchData.width} onChange={e=>setBatchData({...batchData, width: e.target.value})} placeholder="Largura" />
                                </label>
                                <label className="space-y-1">
                                    <span className="block text-xs font-bold text-slate-600">Comprimento (m)</span>
                                    <input inputMode="decimal" className="w-full bg-slate-50 border px-3 py-2.5 rounded-xl text-base text-center font-black" value={batchData.length} onChange={e=>setBatchData({...batchData, length: e.target.value})} placeholder="Comp." />
                                </label>
                            </div>
                        </div>
                        <div className="mt-4 flex gap-3">
                            <button onClick={()=>setCreateModalOpen(false)} className="flex-1 min-h-12 font-bold text-slate-600">Cancelar</button>
                            <button
                                onClick={handleBatchSave}
                                disabled={saving}
                                className="flex-[1.5] min-h-12 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                                {saving && <Loader2 size={16} className="animate-spin" />}
                                {saving ? 'Criando...' : 'Criar Estrutura'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default TalhaoDetailsDrawer;
