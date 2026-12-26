import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, test, expect, vi } from 'vitest';
import Secao9 from './Secao9';
import { supabase } from '../../supabaseClient';

// Mock PropagacaoCard to simplify list view
vi.mock('./cards/PropagacaoCard', () => ({
    default: ({ item, onEdit }: { item: any, onEdit: () => void }) => (
        <div data-testid="propagacao-card">
            <span>{item.especies}</span>
            <button onClick={onEdit}>Editar</button>
        </div>
    )
}));

// As sugestões do bot também consultam o banco; aqui só interessa a seção.
vi.mock('./BotSuggestionsPanel', () => ({ default: () => null }));

const mockEq = vi.fn().mockResolvedValue({ data: [], error: null });
const mockSelect = vi.fn(() => ({
    eq: mockEq
}));

vi.mock('../../supabaseClient', () => ({
    supabase: {
        from: vi.fn(() => ({
            select: mockSelect
        })),
        rpc: vi.fn().mockResolvedValue({ data: { id: 'new-row-id' }, error: null })
    }
}));

describe('Secao9', () => {
    test('deve abrir modal e adicionar novo item', async () => {
        const mockOnSectionChange = vi.fn();
        const data = { sementes_mudas_organicas: [] };

        render(<Secao9 data={data} onSectionChange={mockOnSectionChange} pmoId="77" />);

        // Esperar o carregamento inicial terminar
        await waitFor(() => {
            expect(screen.queryByText(/Carregando dados/i)).not.toBeInTheDocument();
        });

        // Open Modal
        const btnAdd = screen.getByText('Adicionar');
        fireEvent.click(btnAdd);

        await waitFor(() => {
            expect(screen.getByText('Editar Item')).toBeInTheDocument();
        });

        // Fill Form
        // We need to target inputs inside the Dialog.
        // The dialog uses TextFields.

        // Especies (Required)
        const especieInput = screen.getByPlaceholderText('Ex: Alface Crespa');
        fireEvent.change(especieInput, { target: { value: 'Alface Americana' } });

        // Save
        const btnSave = screen.getByText('Salvar');
        fireEvent.click(btnSave);

        await waitFor(() => {
            expect(mockOnSectionChange).toHaveBeenCalledTimes(1);
        });

        const calledData = mockOnSectionChange.mock.calls[mockOnSectionChange.mock.calls.length - 1][0];
        expect(calledData.sementes_mudas_organicas).toHaveLength(1);
        expect(calledData.sementes_mudas_organicas[0].especies).toBe('Alface Americana');
    });

    test('deve editar item existente', async () => {
        const mockOnSectionChange = vi.fn();
        const data = {
            sementes_mudas_organicas: [
                { _id: '1', especies: 'Tomate', tipo: 'semente' }
            ]
        };

        render(<Secao9 data={data} onSectionChange={mockOnSectionChange} pmoId="77" />);

        // Esperar o carregamento inicial terminar
        await waitFor(() => {
            expect(screen.queryByText(/Carregando dados/i)).not.toBeInTheDocument();
        });

        // Find Edit button on mocked card
        const btnEdit = screen.getByText('Editar');
        fireEvent.click(btnEdit);

        await waitFor(() => {
            expect(screen.getByText('Editar Item')).toBeInTheDocument();
        });

        const especieInput = screen.getByPlaceholderText('Ex: Alface Crespa');
        fireEvent.change(especieInput, { target: { value: 'Tomate Cereja' } });

        const btnSave = screen.getByText('Salvar');
        fireEvent.click(btnSave);

        await waitFor(() => {
            expect(mockOnSectionChange).toHaveBeenCalledTimes(1);
        });

        const calledData = mockOnSectionChange.mock.calls[mockOnSectionChange.mock.calls.length - 1][0];
        // The logic in component replaces the item by ID
        expect(calledData.sementes_mudas_organicas[0].especies).toBe('Tomate Cereja');
    });

    test('usa o plano aberto na tela, não o plano ativo do perfil', async () => {
        vi.clearAllMocks();
        mockEq.mockResolvedValueOnce({ data: [{ id: 'r1', especies: 'Couve', sistema_organico: true }], error: null });
        const mudou = vi.fn();
        render(<Secao9 data={{ sementes_mudas_organicas: [{ _id: 'local', especies: 'Alho' }] }} onSectionChange={mudou} pmoId="77" />);

        await waitFor(() => expect(mudou).toHaveBeenCalledTimes(1));
        expect(mockEq).toHaveBeenCalledWith('pmo_id', '77');
        // O item que só existe no plano não é apagado pelo que veio da tabela.
        expect(mudou.mock.calls[0][0].sementes_mudas_organicas.map((i: any) => i.especies)).toEqual(['Couve', 'Alho']);
    });

    test.each([null, 'offline_abc'])('plano fora do servidor (%s): guarda no próprio plano', async (pmoId) => {
        vi.clearAllMocks();
        const mudou = vi.fn();
        render(<Secao9 data={{}} onSectionChange={mudou} pmoId={pmoId} />);

        fireEvent.click(screen.getByText('Adicionar'));
        fireEvent.change(screen.getByPlaceholderText('Ex: Alface Crespa'), { target: { value: 'Alho' } });
        fireEvent.click(screen.getByText('Salvar'));

        await waitFor(() => expect(mudou).toHaveBeenCalledTimes(1));
        expect(mudou.mock.calls[0][0].sementes_mudas_organicas[0].especies).toBe('Alho');
        expect(supabase.from).not.toHaveBeenCalled();
        expect(supabase.rpc).not.toHaveBeenCalled();
    });
});
