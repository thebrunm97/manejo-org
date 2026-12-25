import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { vi } from 'vitest';
import Secao2 from './Secao2';

// Mock TabelaDinamicaMUI to avoid complexity
vi.mock('./TabelaDinamica.tsx', () => ({
    default: ({ onDataChange, itemName }: { onDataChange: (d: any) => void, itemName: string }) => (
        <div>
            <span>Mock Table {itemName}</span>
            <button onClick={() => onDataChange([{ produto: 'Produto Teste' }])}>
                Atualizar {itemName}
            </button>
        </div>
    )
}));

vi.mock('./GroupedVegetalList', () => ({
    default: ({ onDataChange }: { onDataChange: (d: any) => void }) => (
        <button onClick={() => onDataChange([{ produto: 'Produto Teste' }])}>Atualizar Produto</button>
    )
}));

vi.mock('./BotSuggestionsPanel', () => ({ default: () => null }));

describe('Secao2', () => {
    test('deve atualizar dados de produção vegetal', () => {
        const mockOnSectionChange = vi.fn();
        const data = {};

        render(<Secao2 data={data} onSectionChange={mockOnSectionChange} />);

        expect(screen.getByText('2.1. Produção Primária Vegetal (PPV)')).toBeInTheDocument();

        const btn = screen.getByText('Atualizar Produto');
        fireEvent.click(btn);

        expect(mockOnSectionChange).toHaveBeenCalledWith(expect.objectContaining({
            producao_primaria_vegetal: {
                produtos_primaria_vegetal: [{ produto: 'Produto Teste' }]
            }
        }));
    });

    test('deve atualizar dados de produção animal', () => {
        const mockOnSectionChange = vi.fn();
        const data = {};

        render(<Secao2 data={data} onSectionChange={mockOnSectionChange} />);

        fireEvent.click(screen.getByRole('button', { name: /^2\.2\./ }));
        const btn = screen.getByText('Atualizar Animal');
        fireEvent.click(btn);

        expect(mockOnSectionChange).toHaveBeenCalledWith(expect.objectContaining({
            producao_primaria_animal: {
                animais_primaria_animal: [{ produto: 'Produto Teste' }]
            }
        }));
    });
});
