import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../../supabaseClient';
import { DemandaColetiva } from '../../domain/coletivo/coletivoTypes';
import OfertasDemandaModal from './OfertasDemandaModal';

vi.mock('../../supabaseClient', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const demanda = { id: 'd1', titulo: 'Escola Central', cultura: 'Alface', quantidade_total: 200, unidade: 'caixas' } as DemandaColetiva;

describe('OfertasDemandaModal', () => {
    let status: string;

    beforeEach(() => {
        status = 'pendente';
        vi.mocked(supabase.rpc).mockImplementation(((nome: string) => {
            if (nome === 'responder_oferta') {
                status = 'confirmada';
                return Promise.resolve({ data: status, error: null });
            }
            return Promise.resolve({
                data: [{ id: 'o1', produtor: 'Ana', propriedade: 'Sítio Sol', quantidade: 20, status, observacao: null, created_at: '' }],
                error: null,
            });
        }) as never);
    });

    it('aceita a oferta, atualiza a lista e avisa a tela da demanda', async () => {
        const onChange = vi.fn();
        render(<OfertasDemandaModal demanda={demanda} onClose={vi.fn()} onChange={onChange} />);

        expect(await screen.findByText('Aguardando resposta')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Aceitar/ }));

        expect(await screen.findByText('Aceita')).toBeInTheDocument();
        expect(supabase.rpc).toHaveBeenCalledWith('responder_oferta', { p_cota_id: 'o1', p_aceitar: true });
        await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
        expect(screen.queryByRole('button', { name: /Aceitar/ })).toBeNull();
        expect(screen.getByRole('button', { name: /Recusar/ })).toBeInTheDocument();
    });
});
