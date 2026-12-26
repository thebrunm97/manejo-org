import { DREMensal, DRESummary } from './financeiroTypes';
import { semAcento, tipoDeProducao } from './tipoDeProducao';

/**
 * As contas da tela do financeiro. Cada lançamento vira uma ou mais linhas (por
 * talhão e canteiro), e cartões, gráfico e lista saem das mesmas linhas: assim
 * nunca mostram totais diferentes entre si.
 */

export type Dimensao = 'talhao' | 'canteiro' | 'cultura' | 'tipo';
export const DIMENSOES: Dimensao[] = ['talhao', 'canteiro', 'cultura', 'tipo'];

interface Etiqueta { chave: string; nome: string }

export interface LinhaFinanceira extends Record<Dimensao, Etiqueta | null> {
    transacaoId: string;
    mes: number; // 0 a 11
    receita: number;
    despesa: number;
}

/** Vazio = todos. SEM_INFORMACAO = só o que não tem aquele dado. */
export type FiltrosDeLucro = Partial<Record<Dimensao, string>>;
export const SEM_INFORMACAO = '-';

export interface TransacaoDoBanco {
    id: string;
    tipo: string;
    valor_total: number | string;
    data_competencia: string;
    transacao_alocacoes: {
        talhao_id: number | null;
        valor_alocado: number | string;
        talhoes: { nome: string } | null;
        caderno_campo: { tipo_atividade: string | null; produto: string | null; talhao_canteiro: string | null; canteiro_ids: string[] | null } | null;
    }[] | null;
}
export interface CanteiroDoBanco { id: string; nome: string; talhao_id: number | null }

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
// Em manejo e compra, "produto" é o insumo, e não a cultura.
const ATIVIDADES_COM_CULTURA = new Set(['venda', 'colheita', 'plantio', 'propagacao', 'avicultura']);

function culturaDe(atividade: string | null | undefined, produto: string | null | undefined): Etiqueta | null {
    const nome = (produto ?? '').replace(/[-\s]+/g, ' ').trim();
    if (!nome || !ATIVIDADES_COM_CULTURA.has(semAcento(atividade ?? ''))) return null;
    return { chave: semAcento(nome), nome: nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase() };
}

/** Entrelinha ainda não tem cadastro: vale o nome que o produtor deu no registro. */
function entrelinhasDe(texto: string | null | undefined, talhaoId: number | null): Etiqueta[] {
    const nomes = (texto ?? '').match(/entrelinhas?\s*[\wÀ-ÿ]*/gi) ?? [];
    return [...new Map(nomes.map(n => n.trim()).map(n =>
        [semAcento(n), { chave: `e:${talhaoId ?? ''}:${semAcento(n)}`, nome: n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() }])).values()];
}

export function montarLinhas(transacoes: TransacaoDoBanco[], canteiros: CanteiroDoBanco[]): LinhaFinanceira[] {
    const canteiroPorId = new Map(canteiros.map(c => [c.id, c]));
    const linhas: LinhaFinanceira[] = [];

    for (const t of transacoes) {
        const receita = t.tipo === 'RECEITA';
        const base = { transacaoId: t.id, mes: Number(t.data_competencia.slice(5, 7)) - 1 };
        const total = Number(t.valor_total) || 0;
        let alocado = 0;

        for (const a of t.transacao_alocacoes ?? []) {
            const valor = Number(a.valor_alocado) || 0;
            alocado += valor;
            const c = a.caderno_campo;
            const talhao = a.talhao_id != null ? { chave: String(a.talhao_id), nome: a.talhoes?.nome ?? 'Talhão removido' } : null;
            const cultura = culturaDe(c?.tipo_atividade, c?.produto);
            const tipo = cultura && tipoDeProducao(cultura.nome, c?.tipo_atividade);

            const doTalhao = (c?.canteiro_ids ?? []).map(id => canteiroPorId.get(id))
                .filter((x): x is CanteiroDoBanco => !!x && (a.talhao_id == null || x.talhao_id === a.talhao_id));
            const lugares: (Etiqueta | null)[] = doTalhao.length
                ? doTalhao.map(x => ({ chave: x.id, nome: x.nome }))
                : entrelinhasDe(c?.talhao_canteiro, a.talhao_id);
            if (lugares.length === 0) lugares.push(null);

            // Vários canteiros no mesmo registro dividem o valor em partes iguais.
            for (const lugar of lugares) {
                const parte = valor / lugares.length;
                linhas.push({
                    ...base, receita: receita ? parte : 0, despesa: receita ? 0 : parte, talhao, cultura,
                    canteiro: lugar && { chave: lugar.chave, nome: talhao ? `${lugar.nome} (${talhao.nome})` : lugar.nome },
                    tipo: tipo ? { chave: tipo, nome: tipo } : null,
                });
            }
        }

        // Lançamento sem divisão, ou dividido só em parte: o resto é geral.
        const resto = total - alocado;
        if (Math.abs(resto) >= 0.005) {
            linhas.push({ ...base, receita: receita ? resto : 0, despesa: receita ? 0 : resto, talhao: null, canteiro: null, cultura: null, tipo: null });
        }
    }
    return linhas;
}

const passa = (linha: LinhaFinanceira, filtros: FiltrosDeLucro, menos?: Dimensao) =>
    DIMENSOES.every(d => d === menos || !filtros[d] || (linha[d]?.chave ?? SEM_INFORMACAO) === filtros[d]);

export const filtrarLinhas = (linhas: LinhaFinanceira[], filtros: FiltrosDeLucro) => linhas.filter(l => passa(l, filtros));

const ordem = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

/** O que dá para escolher em cada filtro, já respeitando os outros. */
export function opcoesDe(linhas: LinhaFinanceira[], filtros: FiltrosDeLucro, dimensao: Dimensao) {
    const nomes = new Map<string, string>();
    let temSem = false;
    for (const l of linhas) {
        if (!passa(l, filtros, dimensao)) continue;
        const e = l[dimensao];
        if (e) nomes.set(e.chave, e.nome); else temSem = true;
    }
    return { itens: [...nomes].map(([chave, nome]) => ({ chave, nome })).sort((a, b) => ordem.compare(a.nome, b.nome)), temSem };
}

export interface GrupoDeLucro { chave: string; nome: string | null; receitas: number; despesas: number; lucro: number }

/** Maior lucro primeiro; o que não tem a informação fica sempre no fim. */
export function agruparPor(linhas: LinhaFinanceira[], dimensao: Dimensao): GrupoDeLucro[] {
    const grupos = new Map<string, GrupoDeLucro>();
    for (const l of linhas) {
        const chave = l[dimensao]?.chave ?? SEM_INFORMACAO;
        const g = grupos.get(chave) ?? { chave, nome: l[dimensao]?.nome ?? null, receitas: 0, despesas: 0, lucro: 0 };
        g.receitas += l.receita;
        g.despesas += l.despesa;
        g.lucro = g.receitas - g.despesas;
        grupos.set(chave, g);
    }
    return [...grupos.values()].sort((a, b) => Number(a.nome === null) - Number(b.nome === null) || b.lucro - a.lucro);
}

export const porMes = (linhas: LinhaFinanceira[]): DREMensal[] => MESES.map((mes, i) => {
    const r = resumir(linhas.filter(l => l.mes === i));
    return { mes, receitas: r.totalReceitas, despesas: r.totalDespesas, lucro: r.lucroLiquido };
});

export function resumir(linhas: LinhaFinanceira[]): DRESummary {
    const totalReceitas = linhas.reduce((s, l) => s + l.receita, 0);
    const totalDespesas = linhas.reduce((s, l) => s + l.despesa, 0);
    const lucroLiquido = totalReceitas - totalDespesas;
    return { totalReceitas, totalDespesas, lucroLiquido, margemLiquida: totalReceitas > 0 ? Math.round((lucroLiquido / totalReceitas) * 100) : 0 };
}

/**
 * Gastos que podem ser do que foi filtrado, mas não dizem (um adubo sem cultura,
 * por exemplo). Sem este aviso, o lucro filtrado pareceria maior do que é.
 */
export function gastosSemInformacao(linhas: LinhaFinanceira[], filtros: FiltrosDeLucro): number {
    const ativos = DIMENSOES.filter(d => filtros[d] && filtros[d] !== SEM_INFORMACAO);
    if (ativos.length === 0) return 0;
    return linhas
        .filter(l => ativos.some(d => l[d] === null) && DIMENSOES.every(d => !filtros[d] || (l[d]?.chave ?? SEM_INFORMACAO) === filtros[d] || (l[d] === null && ativos.includes(d))))
        .reduce((s, l) => s + l.despesa, 0);
}
