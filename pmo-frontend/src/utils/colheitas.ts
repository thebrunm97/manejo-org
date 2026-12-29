import type { HarvestSummary } from '../services/dashboardService';

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

// Como o bot, o app e a pessoa escrevem cada unidade, e a sigla que cabe no cartão.
const SIGLAS: Record<string, string[]> = {
    kg: ['kg', 'kgs', 'kilo', 'kilos', 'quilo', 'quilos', 'quilograma', 'quilogramas'],
    g: ['g', 'gr', 'grama', 'gramas'],
    ton: ['t', 'ton', 'tonelada', 'toneladas'],
    L: ['l', 'lt', 'litro', 'litros'],
    mL: ['ml', 'mililitro', 'mililitros'],
    unid: ['un', 'und', 'unid', 'unidade', 'unidades'],
    cx: ['cx', 'cxs', 'caixa', 'caixas'],
    sc: ['sc', 'saco', 'sacos', 'saca', 'sacas'],
    'maço': ['maco', 'macos'],
    'pé': ['pe', 'pes'],
    muda: ['muda', 'mudas'],
};

const SIGLA_DE = new Map(Object.entries(SIGLAS).flatMap(([sigla, nomes]) => nomes.map(n => [n, sigla] as const)));

export const siglaUnidade = (unidade?: string | null): string => {
    const limpa = (unidade || '').trim();
    return SIGLA_DE.get(semAcento(limpa)) ?? limpa;
};

type Colheita = { produto?: string | null; quantidade_valor?: number | string | null; quantidade_unidade?: string | null };

/**
 * Soma as colheitas por produto e unidade. Caixa não se soma com quilo, e
 * "TOMATE" e "Tomate" são o mesmo produto. Registro sem produto ou sem
 * quantidade não tem o que somar: fica só na lista de atividades.
 */
export const resumirColheitas = (colheitas: Colheita[]): HarvestSummary => {
    const resumo: HarvestSummary = {};
    for (const c of colheitas) {
        const produto = (c.produto || '').trim();
        const quantidade = Number(c.quantidade_valor) || 0;
        if (!produto || quantidade <= 0) continue;
        const unidade = siglaUnidade(c.quantidade_unidade);
        const chave = `${semAcento(produto)}|${unidade}`;
        resumo[chave] ??= { produto, total: 0, unidade };
        resumo[chave].total += quantidade;
    }
    return resumo;
};
