import React from 'react';
import { UnitType } from '../../../../types/CadernoTypes';
import { VendasDraft, ValidationErrors } from '../../../../hooks/manual-record';
import ValorTotalInput from '../Forms/ValorTotalInput';
import { ShoppingCart, User, DollarSign, FileText, Package } from 'lucide-react';
import { CURRENCY_SYMBOL } from '../../../../utils/currency';
import { totalDaVenda } from '../../../../utils/totalDaVenda';

interface VendasTabProps {
    draft: VendasDraft;
    updateDraft: (field: string, value: any) => void;
    errors: ValidationErrors;
}

const Erro: React.FC<{ texto?: string }> = ({ texto }) =>
    texto ? <p className="mt-1 text-xs text-red-600 font-medium">{texto}</p> : null;

const VendasTab: React.FC<VendasTabProps> = ({ draft, updateDraft, errors }) => {
    // O total acompanha quantidade x preço; quem só sabe o total digita direto nele.
    const mudarConta = (campo: 'quantidade' | 'valorUnitario', valor: string) => {
        updateDraft(campo, valor);
        const conta = { ...draft, [campo]: valor };
        // Sem preço, trocar a quantidade não mexe no total digitado à mão.
        if (conta.valorUnitario || campo === 'valorUnitario') updateDraft('valor_total', totalDaVenda(conta));
    };

    const mudarTotal = (total: number | undefined) => {
        updateDraft('valor_total', total);
        // O preço por unidade digitado antes não bate mais com o total.
        if (draft.valorUnitario && total !== totalDaVenda(draft)) updateDraft('valorUnitario', '');
    };

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
            {/* Seção 1: Volume */}
            <div className="bg-slate-50 border border-slate-100 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2 mb-2">
                    <div className="p-1.5 bg-green-100 rounded-lg">
                        <Package size={18} className="text-green-700" />
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 uppercase tracking-tight">Volume e Identificação</h4>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                    <div>
                        <label htmlFor="venda-quantidade" className="block text-sm font-semibold text-slate-900 mb-1.5">
                            Quantidade
                        </label>
                        <input
                            id="venda-quantidade"
                            type="number"
                            step="0.01"
                            value={draft.quantidade || ''}
                            onChange={(e) => mudarConta('quantidade', e.target.value)}
                            className="block w-full h-12 rounded-xl border-slate-300 shadow-sm focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/20 sm:text-base px-4 py-2 border font-medium text-slate-700 transition-all"
                            placeholder="0.00"
                        />
                        <Erro texto={errors.quantidade} />
                    </div>
                    <div>
                        <label className="block text-sm font-semibold text-slate-900 mb-1.5">
                            Unidade
                        </label>
                        <select
                            value={draft.unidade || UnitType.KG}
                            onChange={(e) => updateDraft('unidade', e.target.value)}
                            className="block w-full h-12 rounded-xl border-slate-300 shadow-sm focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/20 sm:text-base px-4 py-2 border bg-white font-medium text-slate-700 appearance-none transition-all"
                        >
                            {(Object.values(UnitType) as string[]).map((u) => (
                                <option key={u} value={u}>{u}</option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>

            {/* Seção 2: Destinação e Rastreabilidade */}
            <div className="bg-slate-50 border border-slate-100 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center gap-2 mb-2">
                    <div className="p-1.5 bg-emerald-100 rounded-lg">
                        <ShoppingCart size={18} className="text-emerald-700" />
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 uppercase tracking-tight">Destinação e Rastreabilidade</h4>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label className="block text-sm font-semibold text-slate-900 mb-1.5">
                            Tipo de Destinação
                        </label>
                        <select
                            value={draft.destinacao || 'venda'}
                            onChange={(e) => updateDraft('destinacao', e.target.value)}
                            className="block w-full h-12 rounded-xl border-slate-300 shadow-sm focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/20 sm:text-base px-4 py-2 border bg-white font-medium text-slate-700 appearance-none transition-all"
                        >
                            <option value="venda">Venda (Comercialização)</option>
                            <option value="doacao">Doação</option>
                            <option value="consumo proprio">Consumo Próprio</option>
                            <option value="processamento">Processamento / Agroindústria</option>
                            <option value="perda">Perda / Descarte</option>
                        </select>
                    </div>
                    <div>
                        <label className="block text-sm font-semibold text-slate-900 mb-1.5">
                            Nota Fiscal / Recibo
                        </label>
                        <div className="relative">
                            <FileText size={18} className="absolute left-3.5 top-3.5 text-slate-400" />
                            <input
                                type="text"
                                value={draft.nf || ''}
                                onChange={(e) => updateDraft('nf', e.target.value)}
                                className="block w-full h-12 pl-11 pr-4 rounded-xl border-slate-300 shadow-sm focus:border-emerald-600 focus:ring-4 focus:ring-emerald-500/20 sm:text-base py-2 border font-medium text-slate-700 transition-all placeholder:text-slate-400"
                                placeholder="Nº Documento"
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* Seção 3: Comercial */}
            <div className={`p-4 sm:p-5 rounded-xl border transition-all duration-300 ${
                draft.destinacao === 'venda' 
                    ? 'bg-blue-50 border-blue-100 shadow-sm' 
                    : 'bg-slate-50 border-slate-100 opacity-60 grayscale'
            }`}>
                <div className="flex items-center gap-2 mb-4">
                    <div className={`p-1.5 rounded-lg ${draft.destinacao === 'venda' ? 'bg-blue-100' : 'bg-slate-200'}`}>
                        <DollarSign size={18} className={draft.destinacao === 'venda' ? 'text-blue-700' : 'text-slate-500'} />
                    </div>
                    <h4 className={`text-sm font-bold uppercase tracking-tight ${draft.destinacao === 'venda' ? 'text-blue-900' : 'text-slate-500'}`}>
                        Dados Comerciais {draft.destinacao !== 'venda' && '(Opcional)'}
                    </h4>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label htmlFor="venda-cliente" className={`block text-sm font-semibold mb-1.5 ${draft.destinacao === 'venda' ? 'text-blue-900' : 'text-slate-500'}`}>
                            Comprador / Cliente
                        </label>
                        <div className="relative">
                            <User size={18} className="absolute left-3.5 top-3.5 text-slate-400" />
                            <input
                                id="venda-cliente"
                                type="text"
                                value={draft.cliente || ''}
                                onChange={(e) => updateDraft('cliente', e.target.value)}
                                disabled={draft.destinacao !== 'venda' && draft.destinacao !== 'doacao'}
                                className="block w-full h-12 pl-11 pr-4 rounded-xl border-slate-300 shadow-sm focus:border-blue-600 focus:ring-4 focus:ring-blue-500/20 sm:text-base py-2 border font-medium text-slate-700 transition-all disabled:bg-slate-100/50"
                                placeholder="Nome do comprador"
                            />
                        </div>
                        <Erro texto={errors.cliente} />
                    </div>
                    <div>
                        <label htmlFor="venda-valor-unitario" className={`block text-sm font-semibold mb-1.5 ${draft.destinacao === 'venda' ? 'text-blue-900' : 'text-slate-500'}`}>
                            Preço por unidade ({CURRENCY_SYMBOL})
                        </label>
                        <div className="relative">
                            <DollarSign size={18} className="absolute left-3.5 top-3.5 text-slate-400" />
                            <input
                                id="venda-valor-unitario"
                                type="number"
                                step="0.01"
                                value={draft.valorUnitario || ''}
                                onChange={(e) => mudarConta('valorUnitario', e.target.value)}
                                disabled={draft.destinacao !== 'venda'}
                                className="block w-full h-12 pl-11 pr-4 rounded-xl border-slate-300 shadow-sm focus:border-blue-600 focus:ring-4 focus:ring-blue-500/20 sm:text-base py-2 border font-medium text-slate-700 transition-all disabled:bg-slate-100/50"
                                placeholder="0.00"
                            />
                        </div>
                        <Erro texto={errors.valorUnitario} />
                    </div>
                    <div className="sm:col-span-2">
                        <ValorTotalInput
                            id="venda-valor-total"
                            label="Total da venda"
                            hint="Calculado pela quantidade e o preço. É este valor que entra no financeiro."
                            value={draft.valor_total}
                            onChange={mudarTotal}
                            disabled={draft.destinacao !== 'venda'}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
};

export default VendasTab;
