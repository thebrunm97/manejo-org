import { describe, it, expect } from 'vitest';
import { agruparPor, filtrarLinhas, gastosSemInformacao, montarLinhas, opcoesDe, porMes, resumir, SEM_INFORMACAO, TransacaoDoBanco } from './lucro';
import { tipoDeProducao } from './tipoDeProducao';

const canteiros = [{ id: 'c1', nome: 'Canteiro 1', talhao_id: 1 }, { id: 'c2', nome: 'Canteiro 2', talhao_id: 1 }, { id: 'x1', nome: 'Canteiro 1', talhao_id: 2 }];
const tx = (id: string, tipo: string, valor: number, alocs: [number | null, number, any?][], data = '2026-03-31'): TransacaoDoBanco => ({
    id, tipo, valor_total: String(valor), data_competencia: data,
    transacao_alocacoes: alocs.map(([talhao_id, v, c]) => ({
        talhao_id, valor_alocado: String(v), talhoes: talhao_id ? { nome: `Talhão ${talhao_id}` } : null,
        caderno_campo: c ? { talhao_canteiro: null, canteiro_ids: null, ...c } : null,
    })),
});
const linhas = montarLinhas([
    tx('v1', 'RECEITA', 100, [[1, 100, { tipo_atividade: 'Venda', produto: 'ALFACE', canteiro_ids: ['c1', 'c2'] }]]),
    tx('v2', 'RECEITA', 60, [[2, 60, { tipo_atividade: 'Venda', produto: 'Alface', canteiro_ids: ['x1'] }]], '2026-01-01'),
    tx('v3', 'RECEITA', 30, [[null, 30, { tipo_atividade: 'Venda', produto: 'Ovos' }]]),
    tx('m1', 'DESPESA', 40, [[1, 40, { tipo_atividade: 'Manejo', produto: 'Bokashi', canteiro_ids: ['c1'] }]]),
    tx('g1', 'DESPESA', 25, []),
], canteiros);

describe('lucro', () => {
    it('soma tudo, com e sem talhão, e separa por mês', () => {
        expect(resumir(linhas)).toMatchObject({ totalReceitas: 190, totalDespesas: 65, lucroLiquido: 125 });
        const meses = porMes(linhas);
        expect(meses[0]).toMatchObject({ mes: 'Jan', receitas: 60 });
        expect(meses[2]).toMatchObject({ mes: 'Mar', receitas: 130, despesas: 65 });
    });

    it.each(['talhao', 'canteiro', 'cultura', 'tipo'] as const)('a soma por %s é igual ao total', dimensao => {
        expect(agruparPor(linhas, dimensao).reduce((s, g) => s + g.lucro, 0)).toBeCloseTo(125);
    });

    it('junta a mesma cultura escrita de outro jeito; insumo não é cultura', () => {
        const g = agruparPor(linhas, 'cultura');
        expect(g.map(x => [x.nome, x.lucro])).toEqual([['Alface', 160], ['Ovos', 30], [null, -65]]);
    });

    it('divide entre os canteiros e não mistura o Canteiro 1 de dois talhões', () => {
        expect(agruparPor(linhas, 'canteiro').map(x => [x.nome, x.lucro])).toEqual([
            ['Canteiro 1 (Talhão 2)', 60], ['Canteiro 2 (Talhão 1)', 50], ['Canteiro 1 (Talhão 1)', 10], [null, 5]]);
    });

    it('os filtros se combinam, e as opções acompanham', () => {
        expect(resumir(filtrarLinhas(linhas, { cultura: 'alface', talhao: '1' })).lucroLiquido).toBe(100);
        expect(filtrarLinhas(linhas, { talhao: SEM_INFORMACAO }).map(l => l.transacaoId)).toEqual(['v3', 'g1']);
        expect(opcoesDe(linhas, { talhao: '2' }, 'canteiro')).toEqual({ itens: [{ chave: 'x1', nome: 'Canteiro 1 (Talhão 2)' }], temSem: false });
        expect(opcoesDe(linhas, { talhao: '2' }, 'talhao').itens).toHaveLength(2);
    });

    it('avisa os gastos que podem ser do filtro e não dizem', () => {
        expect(gastosSemInformacao(linhas, {})).toBe(0);
        expect(gastosSemInformacao(linhas, { cultura: 'alface' })).toBe(65);
        expect(gastosSemInformacao(linhas, { cultura: 'alface', talhao: '2' })).toBe(25); // o adubo é do talhão 1
        expect(gastosSemInformacao(linhas, { talhao: SEM_INFORMACAO })).toBe(0);
    });

    it('entrelinha sem cadastro usa o nome do registro; divisão incompleta não some', () => {
        const l = montarLinhas([tx('e', 'RECEITA', 50, [[1, 30, { tipo_atividade: 'Venda', produto: 'Milho', talhao_canteiro: 'Talhão 1, entrelinha 2' }]])], canteiros);
        expect(agruparPor(l, 'canteiro').map(x => [x.nome, x.lucro])).toEqual([['Entrelinha 2 (Talhão 1)', 30], [null, 20]]);
    });
});

describe('tipoDeProducao', () => {
    it.each([
        ['ALFACE CRESPA', 'Hortaliças'], ['Tomates', 'Hortaliças'], ['Couve-flor', 'Hortaliças'], ['feijão vagem', 'Hortaliças'], ['Limões', 'Frutos'],
        ['Ananás', 'Frutos'], ['FEIJÃO', 'Grãos, raízes e café'], ['Batata-doce', 'Grãos, raízes e café'], ['Lenha de eucalipto', 'Madeira'],
        ['Ovos caipira', 'Avicultura'], ['Tilápia', 'Piscicultura'], ['Mudas', 'Mudas e flores'], ['Artesanato', 'Outros'],
    ])('%s -> %s', (produto, tipo) => expect(tipoDeProducao(produto)).toBe(tipo));

    it('registro de aves é avicultura, seja qual for o nome', () => expect(tipoDeProducao('Lote 3', 'Avicultura')).toBe('Avicultura'));
});
