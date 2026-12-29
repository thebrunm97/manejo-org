// src/components/PmoForm/GroupedVegetalList.tsx
// Refatorado — Zero MUI. Usa Tailwind + lucide-react.

import React, { useCallback, useState } from 'react';
import { ChevronDown, Trash2, PlusCircle, Sprout, MapPin, Download, Info } from 'lucide-react';

import SeletorLocalizacaoSaf from './SeletorLocalizacaoSaf';
import { useVegetalGrouping } from '../../hooks/pmo/useVegetalGrouping';
import VegetalImportDialog from './VegetalImportDialog';
import CampoNumero from './CampoNumero';
import { siglaUnidade } from '../../utils/colheitas';

// ==================================================================
// ||                         INTERFACES                           ||
// ==================================================================

import { VegetalItem } from '../../domain/pmo/pmoTypes';

interface GroupedVegetalListProps {
    data: VegetalItem[];
    onDataChange: (newData: VegetalItem[]) => void;
    readOnly?: boolean;
    pmoId: string | number | undefined;
    propriedadeId?: number;
}

// ==================================================================
// ||                    HELPER FUNCTIONS                          ||
// ==================================================================

const getDisplayLocation = (loc: VegetalItem['talhoes_canteiros']): string => {
    if (!loc) return 'Não informado';
    if (typeof loc === 'string') return loc || 'Não informado';
    if (loc._display) return loc._display;
    if (loc.talhao_nome || loc.canteiro_nome) {
        return `${loc.talhao_nome || '?'} › ${loc.canteiro_nome || '?'}`;
    }
    return 'Não informado';
};

const numero = (valor: number, casas = 2) => valor.toLocaleString('pt-BR', { maximumFractionDigits: casas });

// "0,00 ha" não diz nada para um canteiro: área pequena aparece em m².
const formatarArea = (ha: number) => ha < 0.1 ? `${numero(ha * 10000, 0)} m²` : `${numero(ha)} ha`;

/** O agrupamento guarda o nome em maiúsculas; na tela, "Alface roxa" cabe e lê melhor. */
const nomeNaTela = (nome: string) => nome.charAt(0) + nome.slice(1).toLowerCase();

const UNIDADES = [['kg', 'kg'], ['ton', 'ton'], ['cx', 'cx'], ['unidade', 'unid'], ['maço', 'maço'], ['sc', 'sc']];

// ==================================================================
// ||                    COMPONENT DEFINITION                      ||
// ==================================================================

const GroupedVegetalList: React.FC<GroupedVegetalListProps> = ({
    data,
    onDataChange,
    readOnly = false,
    pmoId,
    propriedadeId
}) => {
    const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);

    const {
        groupedData,
        expandedGroup,
        isAddDialogOpen,
        newCultureName,
        setNewCultureName,
        handleAccordionChange,
        handleItemChange,
        handleRemoveItem,
        handleAddLocalToGroup,
        handleOpenAddDialog,
        handleCloseAddDialog,
        handleConfirmAddCulture
    } = useVegetalGrouping(data, onDataChange);

    const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleConfirmAddCulture();
        }
    }, [handleConfirmAddCulture]);

    const handleImportSuccess = useCallback((importedItems: VegetalItem[]) => {
        if (importedItems.length > 0) {
            onDataChange([...data, ...importedItems]);
        }
    }, [data, onDataChange]);

    const campoCls = "min-h-11 border border-gray-300 rounded-md bg-white px-3 text-base text-gray-900 md:text-sm focus:ring-1 focus:ring-green-500 focus:border-green-500";
    const inputCls = `${campoCls} w-full min-w-0`;
    const rotuloCls = "mb-1 block text-sm font-medium text-gray-700";

    // --- RENDER ITEM ---
    const renderItemRow = (item: VegetalItem, index: number, total: number) => {
        const id = `cultura-${item.id ?? index}`;
        const sigla = siglaUnidade(item.producao_unidade) || 'kg';
        // Unidade gravada pelo bot ou pela importação que não está na lista
        // (sem isto o campo mostrava "kg" no lugar dela).
        const conhecida = UNIDADES.find(([, rotulo]) => rotulo === sigla);
        return (
            <div key={id} className="grid gap-3 rounded-lg border border-gray-200 bg-white p-3 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
                <div className="min-w-0">
                    <span className={rotuloCls}>
                        <MapPin size={14} className="mr-1 inline text-gray-500" />
                        {total > 1 ? `Local ${index + 1}` : 'Local'}
                    </span>
                    {readOnly ? (
                        <p className="text-sm text-gray-800">{getDisplayLocation(item.talhoes_canteiros)}</p>
                    ) : (
                        <SeletorLocalizacaoSaf
                            value={item.talhoes_canteiros ?? ''}
                            onChange={(val: any) => handleItemChange(item.id, 'talhoes_canteiros', val)}
                        />
                    )}
                </div>

                <div className="min-w-0">
                    <label htmlFor={`${id}-area`} className={rotuloCls}>Área plantada</label>
                    <div className="flex gap-2">
                        <CampoNumero
                            id={`${id}-area`}
                            valor={item.area_plantada}
                            onChange={valor => handleItemChange(item.id, 'area_plantada', valor)}
                            disabled={readOnly}
                            className={inputCls}
                        />
                        <select
                            aria-label="Unidade da área"
                            value={item.area_plantada_unidade ?? 'ha'}
                            onChange={(e) => handleItemChange(item.id, 'area_plantada_unidade', e.target.value)}
                            disabled={readOnly}
                            className={`${campoCls} w-24 shrink-0`}
                        >
                            <option value="ha">ha</option>
                            <option value="m²">m²</option>
                        </select>
                    </div>
                </div>

                <div className="min-w-0">
                    <label htmlFor={`${id}-producao`} className={rotuloCls}>Produção por ano</label>
                    <div className="flex gap-2">
                        <CampoNumero
                            id={`${id}-producao`}
                            valor={item.producao_esperada_ano}
                            onChange={valor => handleItemChange(item.id, 'producao_esperada_ano', valor)}
                            disabled={readOnly}
                            className={inputCls}
                        />
                        <select
                            aria-label="Unidade da produção"
                            value={conhecida ? conhecida[0] : item.producao_unidade}
                            onChange={(e) => handleItemChange(item.id, 'producao_unidade', e.target.value)}
                            disabled={readOnly}
                            className={`${campoCls} w-24 shrink-0`}
                        >
                            {!conhecida && <option value={item.producao_unidade}>{sigla}</option>}
                            {UNIDADES.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                        </select>
                    </div>
                </div>

                {!readOnly && (
                    <button
                        type="button"
                        aria-label="Remover este local"
                        onClick={() => handleRemoveItem(item.id)}
                        className="flex min-h-11 items-center gap-2 justify-self-start rounded-md px-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
                    >
                        <Trash2 size={18} />
                        <span className="md:hidden">Remover</span>
                    </button>
                )}
            </div>
        );
    };

    // --- RENDER PRINCIPAL ---
    return (
        <div className="flex flex-col gap-3">
            {groupedData.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                    <Sprout size={48} className="mx-auto mb-2 opacity-50" />
                    <p className="font-medium">Nenhuma cultura cadastrada ainda.</p>
                    <p className="text-sm text-gray-400 mt-1">Clique em &quot;Adicionar Nova Cultura&quot; para começar.</p>
                </div>
            ) : (
                groupedData.map((group) => {
                    const isExpanded = expandedGroup === group.nome;
                    return (
                        <div key={group.nome} className={`rounded-lg border transition-colors ${isExpanded ? 'border-green-500' : 'border-gray-200'}`}>
                            {/* Accordion Summary */}
                            <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => handleAccordionChange(group.nome)({} as any, !isExpanded)}
                                className={`flex min-h-14 w-full items-center gap-3 p-3 text-left transition-colors ${isExpanded ? 'bg-green-50 rounded-t-lg' : 'bg-white hover:bg-gray-50 rounded-lg'}`}
                            >
                                <Sprout size={20} className="text-green-600" />
                                <span className="min-w-0 flex-1">
                                    <span className="block break-words font-bold text-gray-900">{nomeNaTela(group.nome)}</span>
                                    <span className="block text-sm text-gray-600">
                                        {[
                                            ...group.producao.map(({ total, unidade }) => `${numero(total)} ${unidade} por ano`),
                                            group.totalAreaHa > 0 && formatarArea(group.totalAreaHa),
                                            `${group.items.length} ${group.items.length === 1 ? 'local' : 'locais'}`
                                        ].filter(Boolean).join(' · ')}
                                    </span>
                                </span>
                                <ChevronDown size={20} className={`text-gray-500 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                            </button>

                            {/* Accordion Details */}
                            {isExpanded && (
                                <div className="p-2 sm:p-3 bg-gray-50 border-t border-gray-200 rounded-b-lg">
                                    <div className="flex flex-col gap-2">
                                        {group.items.map((item, i) => renderItemRow(item, i, group.items.length))}
                                        {!readOnly && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => handleAddLocalToGroup(group.nome)}
                                                    className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-dashed border-green-400 px-3 text-sm font-medium text-green-700 transition-colors hover:bg-green-100"
                                                >
                                                    <PlusCircle size={16} />
                                                    Adicionar outro local
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })
            )}

            {/* Global Buttons */}
            {!readOnly && (
                <>
                    <VegetalImportDialog
                        open={isImportDialogOpen}
                        onClose={() => setIsImportDialogOpen(false)}
                        onImport={handleImportSuccess}
                        currentItems={data}
                        pmoId={pmoId}
                        propriedadeId={propriedadeId}
                    />

                    <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:gap-3">
                        <button
                            type="button"
                            onClick={handleOpenAddDialog}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-12 px-4 text-sm font-semibold text-green-700 border-2 border-dashed border-green-400 rounded-lg hover:bg-green-50 transition-colors"
                        >
                            <Sprout size={18} />
                            Adicionar Nova Cultura
                        </button>

                        <button
                            type="button"
                            onClick={() => setIsImportDialogOpen(true)}
                            className="inline-flex min-h-12 items-center justify-center gap-1.5 px-4 text-sm font-semibold text-white bg-green-600 hover:bg-green-700 rounded-lg transition-colors"
                        >
                            <Download size={18} />
                            Importar do Caderno
                        </button>
                    </div>
                </>
            )}

            {/* Add Culture Dialog */}
            {isAddDialogOpen && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/50" onClick={handleCloseAddDialog}>
                    <div className="bg-white rounded-lg shadow-xl max-w-sm w-full mx-4 p-6" onClick={(e) => e.stopPropagation()}>
                        <h3 className="text-lg font-semibold text-gray-900 mb-1">Nova Cultura</h3>
                        <p className="text-sm text-gray-500 mb-3">
                            Digite o nome do que você vai plantar (ex: Tomate, Alface).
                        </p>
                        <div className="flex items-start gap-2 p-3 bg-blue-50 border border-blue-200 rounded-lg mb-3">
                            <Info size={16} className="text-blue-600 shrink-0 mt-0.5" />
                            <p className="text-sm text-blue-800">
                                Dica: Se você digitar uma cultura que já existe na lista, nós vamos agrupar o novo local junto com ela automaticamente!
                            </p>
                        </div>
                        <input
                            autoFocus
                            type="text"
                            placeholder="Ex: Tomate, Alface, Cenoura..."
                            value={newCultureName}
                            onChange={(e) => setNewCultureName(e.target.value)}
                            onKeyDown={handleKeyDown}
                            className={inputCls}
                        />
                        <p className="text-xs text-gray-400 mt-1 mb-4">Digite o nome e pressione Enter ou clique em Adicionar</p>
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={handleCloseAddDialog} className="min-h-11 px-4 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg">Cancelar</button>
                            <button
                                type="button"
                                onClick={handleConfirmAddCulture}
                                disabled={!newCultureName.trim()}
                                className="min-h-11 px-4 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                            >
                                Adicionar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default GroupedVegetalList;
