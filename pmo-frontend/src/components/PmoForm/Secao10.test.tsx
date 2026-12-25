import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { vi } from 'vitest';
import Secao10 from './Secao10';

// Mock SectionContainer
vi.mock('../Common/SectionContainer', () => ({
    default: ({ children, onAdd, addButtonLabel }: { children: React.ReactNode, onAdd: () => void, addButtonLabel: string }) => (
        <div>
            <button onClick={onAdd}>{addButtonLabel}</button>
            <div>{children}</div>
        </div>
    )
}));

describe('Secao10', () => {
    test('deve abrir modal e adicionar novo manejo', async () => {
        const mockOnSectionChange = vi.fn();
        const data = { lista_fitossanidade: [] };

        render(<Secao10 data={data} onSectionChange={mockOnSectionChange} />);

        const btnAdd = screen.getByText(/Adicionar Manejo/i);
        fireEvent.click(btnAdd);

        expect(screen.getByRole('heading', { name: 'Novo Manejo' })).toBeInTheDocument();

        // Fill Required Field
        const produtoInput = screen.getByLabelText(/Produto ou Manejo/i);
        fireEvent.change(produtoInput, { target: { value: 'Calda Sulfocálcica' } });
        expect(screen.getByRole('heading', { name: 'Novo Manejo' })).toBeInTheDocument();

        // Save
        const btnSave = screen.getByText('Salvar');
        fireEvent.click(btnSave);

        expect(mockOnSectionChange).toHaveBeenCalled();
        const calledData = mockOnSectionChange.mock.calls[0][0];
        expect(calledData.lista_fitossanidade).toHaveLength(1);
        expect(calledData.lista_fitossanidade[0].produto_ou_manejo).toBe('Calda Sulfocálcica');
    });

    test('deve editar manejo existente', () => {
        const mockOnSectionChange = vi.fn();
        const data = {
            lista_fitossanidade: [{ _id: '1', produto_ou_manejo: 'Neem', alvo_principal: 'Pulgão' }]
        };

        render(<Secao10 data={data} onSectionChange={mockOnSectionChange} />);

        fireEvent.click(screen.getByRole('button', { name: 'Editar Neem' }));

        expect(screen.getByRole('heading', { name: 'Editar Manejo' })).toBeInTheDocument();

        const produtoInput = screen.getByLabelText(/Produto ou Manejo/i);
        fireEvent.change(produtoInput, { target: { value: 'Neem Oil' } });

        const btnSave = screen.getByText('Salvar');
        fireEvent.click(btnSave);

        const calledData = mockOnSectionChange.mock.calls[0][0];
        expect(calledData.lista_fitossanidade[0].produto_ou_manejo).toBe('Neem Oil');
    });
});
