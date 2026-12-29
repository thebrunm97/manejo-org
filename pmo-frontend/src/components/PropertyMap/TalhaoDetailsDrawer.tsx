// src/components/PropertyMap/TalhaoDetailsDrawer.tsx

import React, { useState, useEffect } from 'react';
import { X, Trash2, ChevronLeft, Save, AlertCircle, LayoutGrid, Pencil, Loader2, Map, Plus, FileText } from 'lucide-react';
import { toast } from 'react-toastify';
import { avaliarFosforo, avaliarMateriaOrganica, avaliarPh, avaliarV, avisoDeRegiao, converterPh, referenciaDaCultura, ufDoSolo, type MetodoFosforo, type MetodoPh } from '../../utils/referenciaSolo';
import { lerLaudoPdf, type AmostraLaudo } from '../../utils/lerLaudo';
import { cn } from '../../utils/cn';
import { culturaDoTalhao } from '../../utils/desenhoDoTalhao';
import { FormaDoTalhao } from './FormaDoTalhao';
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
    /** Onde fica a propriedade: escolhe a tabela de solo do estado. */
    uf?: string | null;
    pais?: string | null;
    /** NDVI médio medido para este talhão, quando a camada NDVI foi consultada. */
    ndvi?: { ndvi: number | null; status: string };
}

const dadosDoCabecalho = (t: Talhao) => ({
    nome: t.nome || '', cultura: t.cultura === 'Não informada' ? '' : t.cultura || '',
    fillColor: t.fill_color || '#10B981', borderColor: t.border_color || '#059669'
});

const TalhaoDetailsDrawer: React.FC<TalhaoDetailsDrawerProps> = ({
    open, onClose, talhao, onDeleteCanteiro, onUpdateCanteiro, onCreateCanteiros, onDeleteTalhao, onUpdateTalhao, onEditMap, podeLerLaudo = false, uf, pais, ndvi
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
            setTalhaoEditData(dadosDoCabecalho(talhao));
        }
    }, [talhao]);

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

    if (!talhao) return null;

    const ufSolo = ufDoSolo(uf, pais);
    const referencia = referenciaDaCultura(talhao.cultura, ufSolo);
    const avisoRegiao = avisoDeRegiao(talhao.cultura, uf, pais);
    const phConvertido = metodoPh && converterPh(formData.ph, metodoPh);
    const estruturas = talhao.canteiros ?? [];
    const ph = talhao.ph_agua || talhao.ph_solo;
    const resumo = [
        { valor: areaNumero, unidade: areaNumero === '—' ? '' : areaUnidade, rotulo: 'Área' },
        { valor: String(estruturas.length), rotulo: estruturas.length === 1 ? 'Estrutura' : 'Estruturas' },
        // Mostra o NDVI quando o mapa mediu; senão o pH. Um NDVI sem pixel válido
        // aparece como travessão, nunca como zero.
        ndvi
            ? { valor: ndvi.ndvi !== null && ndvi.ndvi !== undefined ? ndvi.ndvi.toFixed(2).replace('.', ',') : '—', rotulo: ndvi.status === 'ok' ? 'NDVI médio' : 'Sem imagem' }
            : { valor: String(ph || '—').replace('.', ','), rotulo: !ph ? 'pH do solo' : talhao.ph_agua ? 'pH em água' : 'pH em CaCl₂' },
    ];
    const textura = [
        { label: 'Argila', val: argila, cor: 'bg-amber-900' },
        { label: 'Silte', val: silte, cor: 'bg-amber-600' },
        { label: 'Areia', val: areia, cor: 'bg-amber-300' },
    ];
    const temAnalise = Object.values(formData).some(Boolean);
    const acao = "flex min-h-11 items-center justify-center gap-2 rounded-lg border border-stone-300 px-2 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-100";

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
                    "md:w-[28rem] md:rounded-2xl md:max-h-[94vh] md:border md:border-slate-100",
                    // No celular o card começa logo abaixo do botão de camadas (4,75rem
                    // = os 16px do topo, os 44px do botão e um respiro) e vai até
                    // a margem de baixo. Centralizar deixava um vão grande no topo
                    // e, pior, espremia a altura a ponto de o conteúdo rolar.
                    "relative w-full rounded-2xl",
                    // Resumo: altura pelo conteúdo, o mapa continua visível atrás.
                    // Detalhes: também pelo conteúdo, até a altura disponível; altura
                    // fixa deixava meia tela em branco com poucas estruturas.
                    "h-auto max-h-[calc(100dvh-5.75rem)]",
                    open ? "translate-y-0 md:translate-x-0 opacity-100" : "translate-y-8 md:translate-x-12 opacity-0"
                )}>
                    <div className="relative shrink-0">
                        {/* Mobile Handle Indicator */}
                        <div className="md:hidden w-full flex justify-center pt-2">
                            <div className="w-10 h-1 bg-slate-200 rounded-full" />
                        </div>
                        
                        <div className="flex items-start gap-3 px-4 pt-2 md:px-6 md:pt-6">
                            <FormaDoTalhao geometry={talhao.geometry} cor={talhao.fill_color || '#059669'} className="h-12 w-12 md:h-14 md:w-14" />
                            <div className="min-w-0 flex-1 self-center">
                                {isEditingTalhao ? (
                                    <div className="space-y-2">
                                        <input autoFocus aria-label="Nome do talhão" value={talhaoEditData.nome} onChange={e=>setTalhaoEditData({...talhaoEditData, nome: e.target.value})} className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-base font-semibold outline-none focus:border-emerald-700" />
                                        <input aria-label="Cultura do talhão" placeholder="Cultura (ex.: alface)" value={talhaoEditData.cultura} onChange={e=>setTalhaoEditData({...talhaoEditData, cultura: e.target.value})} className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 text-base outline-none focus:border-emerald-700" />
                                    </div>
                                ) : (
                                    <>
                                        <h3 className="font-outfit text-xl font-bold leading-tight text-stone-900 line-clamp-2 break-words">{talhao.nome || "Talhão"}</h3>
                                        <p className="mt-0.5 text-sm leading-snug text-stone-600 line-clamp-2 break-words">{culturaDoTalhao(talhao.cultura)}</p>
                                    </>
                                )}
                            </div>
                            <button
                                onClick={onClose}
                                className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900"
                                title="Fechar"
                                aria-label="Fechar"
                            >
                                <X size={22} />
                            </button>
                        </div>

                        <div className="flex gap-2 px-4 pt-3 md:px-6 md:pt-4">
                            {!isEditingTalhao ? (
                                <>
                                    <button onClick={() => setIsEditingTalhao(true)} className={cn(acao, "flex-1")}>
                                        <Pencil size={16} /> Editar
                                    </button>
                                    <button onClick={() => onEditMap?.()} aria-label="Editar área no mapa" title="Editar área no mapa" className={cn(acao, "flex-1")}>
                                        <Map size={16} /> Área
                                    </button>
                                    <button onClick={() => setShowDeleteTalhaoConfirm(true)} className={cn(acao, "flex-1 text-red-700 hover:bg-red-50")}>
                                        <Trash2 size={16} /> Excluir
                                    </button>
                                </>
                            ) : (
                                <>
                                    <button onClick={() => { setTalhaoEditData(dadosDoCabecalho(talhao)); setIsEditingTalhao(false); }} disabled={saving} className={cn(acao, "flex-1")}>Cancelar</button>
                                    <button onClick={handleSaveTalhaoHeader} disabled={saving} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50">
                                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Salvar
                                    </button>
                                </>
                            )}
                        </div>
                    </div>

                    {/* Resumo do talhão: os números que o produtor procura primeiro,
                        antes de decidir em qual aba entrar. */}
                    <dl className="mx-4 my-4 grid shrink-0 grid-cols-3 divide-x divide-stone-200 border-y border-stone-200 py-3 md:mx-6">
                        {resumo.map(r => (
                            <div key={r.rotulo} className="flex min-w-0 flex-col-reverse px-3 first:pl-0 last:pr-0">
                                <dt className="text-xs text-stone-600">{r.rotulo}</dt>
                                <dd className="font-outfit text-xl font-bold leading-tight text-stone-900">
                                    {r.valor}{r.unidade && <span className="ml-1 text-sm font-medium text-stone-600">{r.unidade}</span>}
                                </dd>
                            </div>
                        ))}
                    </dl>

                    {/* Ação principal do celular: abre abas e conteúdo. */}
                    {!verDetalhes && (
                        <div className="px-4 pb-4 shrink-0 space-y-2 md:hidden">
                            {/* Sem a área, nada mais no talhão funciona: o caminho fica logo à mão. */}
                            {!talhao.geometry && (
                                <button
                                    onClick={() => onEditMap?.()}
                                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 text-sm font-semibold text-white"
                                >
                                    <Pencil size={16} strokeWidth={2.5} />
                                    Demarcar área no mapa
                                </button>
                            )}
                            <button
                                onClick={() => setVerDetalhes(true)}
                                className={cn(
                                    talhao.geometry ? "bg-emerald-700 text-white" : "border border-stone-300 text-stone-800",
                                    "flex min-h-12 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold"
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

                    <div className={cn("mx-4 shrink-0 border-b border-stone-200 md:mx-6", verDetalhes ? "flex" : "hidden md:flex")}>
                        {['Estruturas', 'Solo'].map((rotulo, i) => (
                            <button key={rotulo} aria-pressed={tabIndex === i} onClick={() => setTabIndex(i)} className={cn(
                                "-mb-px min-h-11 flex-1 border-b-2 text-sm font-semibold transition-colors",
                                tabIndex === i ? "border-emerald-700 text-emerald-800" : "border-transparent text-stone-600 hover:text-stone-900"
                            )}>
                                {rotulo}
                            </button>
                        ))}
                    </div>

                    <div className={cn("flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-4 md:px-6 md:pb-6", verDetalhes ? "block" : "hidden md:block")}>
                        {tabIndex === 0 && (
                            <div>
                                {estruturas.length === 0 ? (
                                    <>
                                        <h4 className="text-base font-semibold text-stone-900">{talhao.geometry ? 'Nenhuma estrutura cadastrada' : 'Falta demarcar a área'}</h4>
                                        <p className="mt-1 text-sm leading-relaxed text-stone-600">
                                            {talhao.geometry
                                                ? 'Cadastre os canteiros ou as linhas deste talhão. Assim, cada plantio e cada colheita ficam ligados ao lugar certo.'
                                                : 'Desenhe o talhão no mapa para medir a área e localizar as estruturas.'}
                                        </p>
                                    </>
                                ) : (
                                    <ul className="divide-y divide-stone-200">
                                        {estruturas.map(c => (
                                            <li key={c.id} className="flex items-center gap-1 py-2 first:pt-0">
                                                <div className="min-w-0 flex-1">
                                                    <h4 className="text-base font-semibold text-stone-900 break-words">{c.nome}</h4>
                                                    {c.largura_metros && c.comprimento_metros && (
                                                        <p className="text-sm text-stone-600">{String(c.largura_metros).replace('.', ',')} × {String(c.comprimento_metros).replace('.', ',')} m</p>
                                                    )}
                                                </div>
                                                <button onClick={() => handleStartEditCanteiro(c)} aria-label={`Editar ${c.nome}`} title="Editar" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900">
                                                    <Pencil size={17} />
                                                </button>
                                                <button onClick={() => onDeleteCanteiro(c.id)} aria-label={`Excluir ${c.nome}`} title="Excluir" className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-600 transition-colors hover:bg-red-50 hover:text-red-700">
                                                    <Trash2 size={17} />
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}

                                {!talhao.geometry && (
                                    <button onClick={() => onEditMap?.()} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 text-sm font-semibold text-white transition-colors hover:bg-emerald-800">
                                        <Map size={16} /> Demarcar área no mapa
                                    </button>
                                )}
                                <button onClick={() => setCreateModalOpen(true)} className={cn(
                                    "flex min-h-12 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors",
                                    talhao.geometry ? "mt-4 bg-emerald-700 text-white hover:bg-emerald-800" : "mt-2 border border-stone-300 text-stone-800 hover:bg-stone-100"
                                )}>
                                    <Plus size={18} /> Nova estrutura
                                </button>
                            </div>
                        )}

                        {tabIndex === 1 && (
                            <div className="space-y-4">
                                <section>
                                    <div className="flex items-baseline justify-between gap-3">
                                        <h4 className="text-base font-semibold text-stone-900">Textura</h4>
                                        <span className="text-sm font-semibold text-stone-800">{total > 0 ? classificacao : 'Não informada'}</span>
                                    </div>
                                    {total > 0 && (
                                        <>
                                            <div className="mt-2 flex h-3 w-full overflow-hidden rounded bg-stone-200">
                                                {textura.map(t => <div key={t.label} className={t.cor} style={{ width: `${Math.min(100, (t.val / baseEsperada) * 100)}%` }} />)}
                                            </div>
                                            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-700">
                                                {textura.map(t => (
                                                    <li key={t.label} className="flex items-center gap-1.5">
                                                        <span className={cn("h-2.5 w-2.5 rounded-sm", t.cor)} /> {t.label} <strong className="font-semibold text-stone-900">{String(t.val).replace('.', ',')}%</strong>
                                                    </li>
                                                ))}
                                            </ul>
                                        </>
                                    )}
                                </section>

                                <ul className="divide-y divide-stone-200 border-y border-stone-200">
                                    {[
                                        { l: 'pH do solo', v: formData.ph, u: metodoPh === 'agua' ? 'em água' : metodoPh === 'cacl2' ? 'CaCl₂' : '', s: avaliarPh(formData.ph, metodoPh, talhao.cultura, ufSolo) },
                                        { l: 'Saturação por bases (V%)', v: formData.v_percent, u: '%', s: avaliarV(formData.v_percent, talhao.cultura, ufSolo) },
                                        { l: 'Matéria orgânica', v: formData.materia_organica, u: '%', s: avaliarMateriaOrganica(formData.materia_organica) },
                                        { l: 'Fósforo', v: formData.fosforo, u: 'mg/dm³', s: avaliarFosforo(formData.fosforo, metodoP, formData.teor_argila, talhao.cultura) }
                                    ].map(m => (
                                        <li key={m.l} className="flex items-center justify-between gap-3 py-2.5">
                                            <div className="min-w-0">
                                                <p className="text-sm font-semibold text-stone-900">{m.l}</p>
                                                {m.s.ideal && <p className="text-xs text-stone-600">Ideal: {m.s.ideal}</p>}
                                            </div>
                                            <div className="shrink-0 text-right">
                                                <p className="font-outfit text-lg font-bold leading-tight text-stone-900">
                                                    {m.v ? m.v.replace('.', ',') : '—'}{m.v && m.u && <span className="ml-1 text-xs font-medium text-stone-600">{m.u}</span>}
                                                </p>
                                                <p className={cn("text-xs font-semibold", m.s.tom === 'bom' ? "text-emerald-800" : m.s.tom === 'neutro' ? "text-stone-600" : "text-amber-800")}>{m.s.texto}</p>
                                            </div>
                                        </li>
                                    ))}
                                </ul>

                                <p className="text-xs leading-relaxed text-stone-600">
                                    {referencia
                                        ? <>Faixas para <strong>{referencia.nome}</strong>. V%: {referencia.fonteV}; pH: {referencia.fontePh}. Fósforo: {metodoP === 'resina' ? 'método resina, Boletim 100 (IAC)' : 'método Mehlich-1, manual de Minas'}. Matéria orgânica: classe geral, igual para todas as culturas.</>
                                        : <>Para comparar com o ideal, toque em Editar e informe a cultura do talhão. {talhao.cultura && 'Ainda não temos referência para todas as culturas.'}</>}
                                </p>
                                {referencia && avisoRegiao && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-950">{avisoRegiao}</p>}

                                <button onClick={() => setIsEditing(true)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 text-sm font-semibold text-white transition-colors hover:bg-emerald-800">
                                    <Pencil size={16} /> {temAnalise ? 'Editar análise de solo' : 'Informar análise de solo'}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {isEditing && (
                <div className="fixed inset-0 z-[3000] flex md:items-center items-end justify-center p-0 md:p-4 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="bg-white w-full max-w-lg md:rounded-2xl rounded-t-3xl px-4 pt-3 pb-4 md:p-6 shadow-2xl overflow-y-auto max-h-[90dvh] md:max-h-[90vh] [&::-webkit-scrollbar]:hidden animate-in slide-in-from-bottom-10 duration-500">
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
                    <div className="bg-white w-full max-w-md md:rounded-2xl rounded-t-3xl px-4 pt-3 pb-4 md:p-6 shadow-2xl animate-in slide-in-from-bottom-10 duration-500">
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
                    <div className="bg-white w-full max-w-sm md:rounded-2xl rounded-t-[40px] p-6 md:p-8 shadow-2xl text-center animate-in slide-in-from-bottom-10 duration-500">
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
                    <div className="bg-white w-full max-w-md md:rounded-2xl rounded-t-3xl px-4 pt-3 pb-4 md:p-6 shadow-2xl animate-in slide-in-from-bottom-10 duration-500">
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
