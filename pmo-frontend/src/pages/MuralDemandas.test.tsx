import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../supabaseClient';
import MuralDemandas from './MuralDemandas';

vi.mock('../supabaseClient', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const sessao = { profile: { id: 'u1' }, currentPropriedade: { id: 7 } };
vi.mock('../context/AuthContext', () => ({ useAuth: () => sessao }));

/** Uma consulta do supabase: qualquer filtro devolve ela mesma, e o await devolve as linhas. */
const consulta = (linhas: unknown[]) => {
    const q: any = new Proxy({}, {
        get: (_, nome) => (nome === 'then' ? (ok: (r: unknown) => unknown) => Promise.resolve({ data: linhas, error: null }).then(ok) : () => q),
    });
    return q;
};

describe('MuralDemandas', () => {
    let status: string;

    beforeEach(() => {
        status = 'pendente';
        vi.clearAllMocks();
        vi.mocked(supabase.from).mockImplementation(((tabela: string) => consulta({
            organizacao_membros: [{ organizacao_id: 1 }],
            demandas_coletivas: [{ id: 'd1', titulo: 'Escola Central', cultura: 'Alface', quantidade_total: 200, unidade: 'caixas', data_entrega: '2030-01-10', status: 'aberta' }],
            cotas_produtores: [{ demanda_id: 'd1', quantidade_assumida: 20, status }],
        }[tabela] ?? [])) as never);
        vi.mocked(supabase.rpc).mockImplementation((() => {
            status = 'cancelada';
            return Promise.resolve({ data: null, error: null });
        }) as never);
    });

    it('retira a oferta sem resposta depois de confirmar, e deixa ofertar de novo', async () => {
        render(<MuralDemandas />);
        fireEvent.click(await screen.findByRole('button', { name: /Ver Detalhes/ }));
        expect(screen.getByRole('button', { name: 'Corrigir oferta' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Retirar oferta' }));
        expect(supabase.rpc).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Sim, retirar' }));

        await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('retirar_oferta', { p_demanda_id: 'd1', p_propriedade_id: 7 }));
        expect(await screen.findByText(/20 caixas \(cancelada\)/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Ver Detalhes/ }));
        expect(screen.getByRole('button', { name: 'Ofertar de novo' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Retirar oferta' })).toBeNull();
    });

    it('não deixa retirar a oferta aceita', async () => {
        status = 'confirmada';
        render(<MuralDemandas />);
        fireEvent.click(await screen.findByRole('button', { name: /Ver Detalhes/ }));
        expect(screen.getByRole('button', { name: 'Oferta já aceita' })).toBeDisabled();
        expect(screen.queryByRole('button', { name: 'Retirar oferta' })).toBeNull();
    });
});
