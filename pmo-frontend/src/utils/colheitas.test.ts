import { expect, test } from 'vitest';
import { resumirColheitas, siglaUnidade } from './colheitas';

test('a unidade vira sigla, do jeito que foi escrita', () => {
    const casos = { caixas: 'cx', Caixa: 'cx', cx: 'cx', UNIDADE: 'unid', quilos: 'kg', litros: 'L', 'maços': 'maço', 'pés': 'pé', sacas: 'sc', bag: 'bag', '': '' };
    Object.entries(casos).forEach(([escrita, sigla]) => expect(siglaUnidade(escrita)).toBe(sigla));
    expect(siglaUnidade(null)).toBe('');
});

test('junta o mesmo produto, mas não soma caixa com quilo', () => {
    const resumo = Object.values(resumirColheitas([
        { produto: 'Tomate', quantidade_valor: 30, quantidade_unidade: 'caixas' },
        { produto: 'TOMATE', quantidade_valor: '20', quantidade_unidade: 'kg' },
        { produto: 'tomate ', quantidade_valor: 10, quantidade_unidade: 'cx' },
    ]));
    expect(resumo).toEqual([
        { produto: 'Tomate', total: 40, unidade: 'cx' },
        { produto: 'TOMATE', total: 20, unidade: 'kg' },
    ]);
});

test('registro sem produto ou sem quantidade não vira cartão', () => {
    expect(resumirColheitas([
        { produto: '', quantidade_valor: 5, quantidade_unidade: 'kg' },
        { produto: 'Tomate', quantidade_valor: 0, quantidade_unidade: 'unidade' },
        { produto: 'Alface', quantidade_valor: null, quantidade_unidade: null },
    ])).toEqual({});
});
