import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { vi } from 'vitest';
import Secao13 from './Secao13';

// Mock TabelaDinamicaMUI for simplicity
vi.mock('./TabelaDinamica.tsx', () => ({
    default: () => <div>Mock Tabela Dinamica</div>
}));

// CheckboxGroupMUI is used heavily, let's mock it
vi.mock('./CheckboxGroup', () => ({
    default: ({ onSelectionChange, selectedString }: { onSelectionChange: (v: any) => void, selectedString: any }) => (
        <button onClick={() => onSelectionChange('Opcao Teste')}>Update Checkbox {selectedString}</button>
    )
}));

vi.mock('../../hooks/useIsMobile', () => ({ useIsMobile: () => true }));

describe('Secao13', () => {
    test('deve atualizar técnicas de melhoria de pastos', () => {
        const mockOnSectionChange = vi.fn();
        const data = { canteiros: {} } as any;

        render(<Secao13 data={data} onSectionChange={mockOnSectionChange} />);

        // Find the specific checkbox group mock (first one) or by context
        // We can just generic search
        const buttons = screen.getAllByText(/Update Checkbox/i);
        fireEvent.click(buttons[0]); // 13.1

        expect(mockOnSectionChange).toHaveBeenCalledWith(expect.objectContaining({
            tecnicas_melhoria_pastos: 'Opcao Teste'
        }));
    });

    test('deve adicionar item na nutrição animal', () => {
        const mockOnSectionChange = vi.fn();
        const data = { nutricao_animal: [] } as any;

        render(<Secao13 data={data} onSectionChange={mockOnSectionChange} />);

        fireEvent.click(screen.getByRole('button', { name: /^13\.5\./ }));
        const btnAdd = screen.getByText(/Adicionar Nutrição/i);
        fireEvent.click(btnAdd);

        expect(mockOnSectionChange).toHaveBeenCalled();
        const calledData = mockOnSectionChange.mock.calls[0][0];
        expect(calledData.nutricao_animal).toHaveLength(1);
    });

    test('abrir uma parte da seção não envia o formulário do plano', () => {
        const enviar = vi.fn((e: any) => e.preventDefault());
        render(<form onSubmit={enviar}><Secao13 data={{ nutricao_animal: [{ animal: 'Vaca' }], plano_anual_alimentacao_animal: [] } as any} onSectionChange={vi.fn()} /></form>);

        for (const parte of [/^13\.2\./, /^13\.5\./, /^13\.6\./, /^13\.9\./]) {
            fireEvent.click(screen.getByRole('button', { name: parte }));
        }
        fireEvent.click(screen.getByRole('button', { name: /Adicionar Nutrição/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Remover Vaca' }));
        expect(enviar).not.toHaveBeenCalled();
    });
});
