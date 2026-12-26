import React from 'react';
import { Info, X } from 'lucide-react';
import { agruparPor, Dimensao, DIMENSOES, FiltrosDeLucro, filtrarLinhas, gastosSemInformacao, LinhaFinanceira, opcoesDe, SEM_INFORMACAO } from '../../domain/financeiro/lucro';
import { dinheiro } from '../../utils/currency';

const NOMES: Record<Dimensao, { rotulo: string; todos: string; sem: string }> = {
    talhao: { rotulo: 'Talhão', todos: 'Todos', sem: 'Geral, sem talhão' },
    canteiro: { rotulo: 'Canteiro', todos: 'Todos', sem: 'Sem canteiro' },
    cultura: { rotulo: 'Cultura', todos: 'Todas', sem: 'Sem cultura' },
    tipo: { rotulo: 'Tipo de produção', todos: 'Todos', sem: 'Sem tipo' },
};

interface Props {
    linhas: LinhaFinanceira[];
    filtros: FiltrosDeLucro;
    onFiltros: (filtros: FiltrosDeLucro) => void;
}

export const FiltrosLucro: React.FC<Props> = ({ linhas, filtros, onFiltros }) => {
    const fora = gastosSemInformacao(linhas, filtros);
    const mudar = (d: Dimensao, valor: string) => {
        const novos = { ...filtros, [d]: valor || undefined };
        // O canteiro escolhido pode não existir no novo talhão, e assim por diante.
        for (const outra of DIMENSOES) {
            if (outra !== d && novos[outra] && filtrarLinhas(linhas, novos).length === 0) novos[outra] = undefined;
        }
        onFiltros(novos);
    };

    return (
        <section aria-label="Filtros" className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div data-guia="financeiro-filtros" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {DIMENSOES.map(d => {
                    const { itens, temSem } = opcoesDe(linhas, filtros, d);
                    return (
                        <label key={d} className="min-w-0 text-sm font-medium text-slate-700">
                            {NOMES[d].rotulo}
                            <select
                                value={filtros[d] ?? ''}
                                onChange={e => mudar(d, e.target.value)}
                                className={`mt-1 block w-full h-12 rounded-xl border px-3 text-base bg-white text-slate-900 ${filtros[d] ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-slate-300'}`}
                            >
                                <option value="">{NOMES[d].todos}</option>
                                {itens.map(o => <option key={o.chave} value={o.chave}>{o.nome}</option>)}
                                {temSem && <option value={SEM_INFORMACAO}>{NOMES[d].sem}</option>}
                            </select>
                        </label>
                    );
                })}
            </div>
            {DIMENSOES.some(d => filtros[d]) && (
                <button type="button" onClick={() => onFiltros({})} className="inline-flex min-h-11 items-center gap-2 px-3 -ml-3 rounded-lg text-sm font-semibold text-emerald-700 hover:bg-emerald-50">
                    <X size={16} /> Limpar filtros
                </button>
            )}
            {fora > 0 && (
                <p className="flex gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
                    <Info size={18} className="shrink-0 mt-0.5" />
                    <span>Há {dinheiro(fora)} em gastos que não dizem a que se referem. Eles ficaram fora desta conta, então o lucro real pode ser menor.</span>
                </p>
            )}
        </section>
    );
};

export const ListaLucro: React.FC<Props> = ({ linhas, filtros, onFiltros }) => {
    const [dimensao, setDimensao] = React.useState<Dimensao>('talhao');
    const grupos = agruparPor(filtrarLinhas(linhas, filtros), dimensao);
    const maior = Math.max(...grupos.map(g => Math.abs(g.lucro)), 0.01);

    return (
        <section className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-sm">
            <h3 className="font-bold text-slate-800 mb-3">Lucro por</h3>
            <div data-guia="financeiro-lucro" className="grid grid-cols-2 gap-1 p-1 mb-4 bg-slate-100 rounded-xl" role="group" aria-label="Lucro por">
                {DIMENSOES.map(d => (
                    <button key={d} type="button" aria-pressed={dimensao === d} onClick={() => setDimensao(d)}
                        className={`min-h-11 px-2 rounded-lg text-sm font-semibold ${dimensao === d ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'}`}>
                        {NOMES[d].rotulo}
                    </button>
                ))}
            </div>
            {grupos.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-600">Nenhum lançamento pago neste período.</p>
            ) : (
                <ul className="space-y-1 max-h-[480px] overflow-y-auto">
                    {grupos.map(g => (
                        <li key={g.chave}>
                            <button type="button" onClick={() => onFiltros({ ...filtros, [dimensao]: g.chave })}
                                className="w-full min-h-11 text-left p-2 rounded-lg hover:bg-slate-50">
                                <span className="flex items-baseline justify-between gap-3">
                                    <span className={`min-w-0 break-words text-sm font-medium ${g.nome ? 'text-slate-800' : 'text-slate-600 italic'}`}>{g.nome ?? NOMES[dimensao].sem}</span>
                                    <span className={`shrink-0 text-sm font-bold ${g.lucro >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{dinheiro(g.lucro)}</span>
                                </span>
                                <span className="block h-1.5 my-1.5 rounded-full bg-slate-100">
                                    <span className={`block h-full rounded-full ${g.lucro >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${(Math.abs(g.lucro) / maior) * 100}%` }} />
                                </span>
                                <span className="block text-xs text-slate-600">Entrou {dinheiro(g.receitas)} · Saiu {dinheiro(g.despesas)}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
};
