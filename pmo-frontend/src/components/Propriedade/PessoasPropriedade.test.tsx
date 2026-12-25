import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../../supabaseClient';
import { nomesPorConta, PessoaPropriedade } from '../../services/ajudantesService';
import PessoasPropriedade from './PessoasPropriedade';

vi.mock('../../supabaseClient', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const base = { telefone_final: '0002', desde: '2026-12-20T12:00:00Z', ate: null };
const jose: PessoaPropriedade = { ...base, id: 'm1', user_id: 'u1', nome: 'José Lima', situacao: 'ativo' };
const rui: PessoaPropriedade = { ...base, id: 'm2', user_id: 'u2', nome: 'Rui', situacao: 'saiu' };
const ana: PessoaPropriedade = { ...base, id: 'c1', user_id: null, nome: 'Ana', situacao: 'convidado', ate: '2026-12-27T12:00:00Z' };

describe('PessoasPropriedade', () => {
    let pessoas: PessoaPropriedade[];

    beforeEach(() => {
        pessoas = [jose, rui, ana];
        vi.mocked(supabase.rpc).mockReset();
        vi.mocked(supabase.rpc).mockImplementation(((nome: string, args: Record<string, string>) => {
            if (nome === 'pessoas_da_propriedade') return Promise.resolve({ data: pessoas, error: null });
            pessoas = pessoas.filter(p => p.id !== (args.p_membro ?? args.p_convite));
            return Promise.resolve({ data: { status: 'removido' }, error: null });
        }) as never);
    });

    it('mostra quem ajuda e quem foi convidado, sem quem já saiu', async () => {
        render(<PessoasPropriedade propriedadeId={7} />);
        expect(await screen.findByText('José Lima')).toBeInTheDocument();
        expect(screen.getByText(/Convite sem resposta/)).toBeInTheDocument();
        expect(screen.queryByText('Rui')).toBeNull();
    });

    it('só remove depois de confirmar', async () => {
        render(<PessoasPropriedade propriedadeId={7} />);
        fireEvent.click(await screen.findByRole('button', { name: 'Remover José Lima' }));
        expect(supabase.rpc).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('button', { name: 'Sim, remover' }));
        await waitFor(() => expect(screen.queryByText('José Lima')).toBeNull());
        expect(supabase.rpc).toHaveBeenCalledWith('remover_ajudante_app', { p_membro: 'm1' });
    });

    it('cancela o convite pela função do convite', async () => {
        render(<PessoasPropriedade propriedadeId={7} />);
        fireEvent.click(await screen.findByRole('button', { name: 'Cancelar convite de Ana' }));
        fireEvent.click(screen.getByRole('button', { name: 'Sim, cancelar' }));
        expect(await screen.findByText('José Lima')).toBeInTheDocument();
        await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('cancelar_convite_app', { p_convite: 'c1' }));
    });

    it('avisa quando a lista não carrega', async () => {
        vi.mocked(supabase.rpc).mockResolvedValue({ data: null, error: { message: 'x' } } as never);
        render(<PessoasPropriedade propriedadeId={7} />);
        expect(await screen.findByText(/Não foi possível carregar/)).toBeInTheDocument();
    });

    it('guarda o nome de quem já saiu para o caderno', () => {
        expect(nomesPorConta([jose, rui, ana])).toEqual({ u1: 'José Lima', u2: 'Rui' });
    });
});
