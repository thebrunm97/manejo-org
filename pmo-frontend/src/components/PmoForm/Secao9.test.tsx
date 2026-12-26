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

    test('item sem informação fica à parte e muda de lista quando a pessoa responde', async () => {
        const linhas = { data: [
            { id: 'a', especies: 'Couve', sistema_organico: true },
            { id: 'b', especies: 'Milho', sistema_organico: false },
            { id: 'c', especies: 'Tomate', sistema_organico: null },
        ], error: null };
        // O cabeçalho da seção também consulta o banco; só esta tabela tem linhas.
        vi.mocked(supabase.from).mockImplementation(((tabela: string) => ({
            select: () => ({ eq: tabela === 'pmo_propagacao' ? vi.fn().mockResolvedValue(linhas) : mockEq })
        })) as any);
        const mudou = vi.fn();
        const { rerender } = render(<Secao9 data={{}} onSectionChange={mudou} pmoId="77" />);
        await waitFor(() => expect(mudou).toHaveBeenCalledTimes(1));
        const nomes = (d: any) => ['organicas', 'nao_organicas', 'nao_informadas'].map(k => d[`sementes_mudas_${k}`].map((i: any) => i.especies));
        const carregado = mudou.mock.calls[0][0];
        expect(nomes(carregado)).toEqual([['Couve'], ['Milho'], ['Tomate']]);

        rerender(<Secao9 data={carregado} onSectionChange={mudou} pmoId="77" />);
        await waitFor(() => expect(screen.queryByText(/Carregando dados/i)).not.toBeInTheDocument());
        expect(screen.getByText('Falta informar se é orgânica')).toBeInTheDocument();
        fireEvent.click(screen.getAllByText('Editar')[0]);
        expect(screen.getByLabelText('Sim')).not.toBeChecked();
        expect(screen.getByLabelText('Não')).not.toBeChecked();
        fireEvent.click(screen.getByLabelText('Não'));
        fireEvent.click(screen.getByText('Salvar'));
        await waitFor(() => expect(mudou).toHaveBeenCalledTimes(2));
        expect(nomes(mudou.mock.calls[1][0])).toEqual([['Couve'], ['Milho', 'Tomate'], []]);
        expect(supabase.rpc).toHaveBeenLastCalledWith('update_propagacao_item', { p_id: 'c', p_payload: expect.objectContaining({ sistema_organico: false }) });
    });
});
