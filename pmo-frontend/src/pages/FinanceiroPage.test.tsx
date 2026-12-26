import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import FinanceiroPage from './FinanceiroPage';
import { montarLinhas } from '../domain/financeiro/lucro';

const dados = vi.hoisted(() => ({ linhas: [] as unknown[] }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ currentPropriedade: { id: 1, nome: 'Sítio' } }) }));
vi.mock('../hooks/financeiro/useLancamentosDoAno', () => ({ useLancamentosDoAno: () => ({ linhas: dados.linhas, loading: false, error: null, refetch: refazer }) }));
vi.mock('../hooks/financeiro/useTransacoes', () => ({ useTransacoes: () => ({ transacoes, loading: false, isOnline: true, refetch: refazer }) }));
vi.mock('../components/Financeiro/TransacaoDialog', () => ({ default: () => null }));
vi.mock('../components/Financeiro/TransacoesTable', () => ({ default: ({ transacoes: t }: { transacoes: { id: string }[] }) => <p data-testid="tabela">{t.map(x => x.id).join(',')}</p> }));
const refazer = () => {};
const transacoes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

const tx = (id: string, tipo: string, valor: number, talhao: number | null, atividade: string, produto: string) => ({
    id, tipo, valor_total: valor, data_competencia: '2026-05-02',
    transacao_alocacoes: [{ talhao_id: talhao, valor_alocado: valor, talhoes: talhao ? { nome: `Talhão ${talhao}` } : null,
        caderno_campo: { tipo_atividade: atividade, produto, talhao_canteiro: null, canteiro_ids: null } }],
});

describe('FinanceiroPage', () => {
    it('filtrar muda cartões e lista, avisa o que ficou fora, e limpar volta', () => {
        dados.linhas = montarLinhas([tx('a', 'RECEITA', 100, 1, 'Venda', 'Alface'), tx('b', 'RECEITA', 50, 2, 'Venda', 'Banana'), tx('c', 'DESPESA', 30, 1, 'Manejo', 'Esterco')], []);
        render(<FinanceiroPage />);
        const lucro = () => screen.getByText('Lucro Líquido').parentElement!.textContent;
        expect(lucro()).toContain('120,00');

        fireEvent.change(screen.getByLabelText('Cultura'), { target: { value: 'alface' } });
        expect(lucro()).toContain('100,00');
        expect(screen.getByTestId('tabela').textContent).toBe('a');
        expect(screen.getByText(/Há R\$ 30,00 em gastos/)).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
        expect(lucro()).toContain('120,00');

        fireEvent.click(within(screen.getByRole('group', { name: 'Lucro por' })).getByRole('button', { name: 'Tipo de produção' }));
        fireEvent.click(screen.getByRole('button', { name: /^Frutos/ }));
        expect(lucro()).toContain('50,00');
        expect(screen.getByTestId('tabela').textContent).toBe('b');
    });
});
