import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PmoParaImpressao from './PmoParaImpressao';

const eq = vi.hoisted(() => vi.fn());
vi.mock('../../supabaseClient', () => ({ supabase: { from: () => ({ select: () => ({ eq }) }) } }));

const plano = {
    secao_9_propagacao_vegetal: {
        sementes_mudas_organicas: [{ id: 'velha', especies: 'Já na tabela' }, { _id: 'x', especies: 'Só no plano' }],
    },
};

describe('PmoParaImpressao', () => {
    beforeEach(() => { eq.mockReset(); });

    it('traz as sementes do WhatsApp, sem repetir, e separa as sem certificação informada', async () => {
        eq.mockResolvedValue({ data: [
            { id: '1', especies: 'Alface do bot', sistema_organico: true },
            { id: '2', especies: 'Milho sem resposta', sistema_organico: null },
        ], error: null });
        render(<PmoParaImpressao dadosPmo={plano} pmoId={7} nomePlano="Plano 2026" onClose={vi.fn()} />);
        expect(await screen.findByText('Alface do bot')).toBeInTheDocument();
        expect(eq).toHaveBeenCalledWith('pmo_id', 7);
        expect(screen.getByText('Só no plano')).toBeInTheDocument();
        expect(screen.queryByText('Já na tabela')).toBeNull();
        expect(screen.getByText('Milho sem resposta').closest('table')?.previousElementSibling).toHaveTextContent(/sem informação de certificação/);
        expect(screen.getByText('Plano 2026')).toBeInTheDocument();
        // Fora do layout do app, senão o papel sai cortado.
        expect(screen.getByRole('dialog').parentElement).toBe(document.body);
    });

    it('sem internet: imprime o que está no plano e avisa', async () => {
        eq.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
        render(<PmoParaImpressao dadosPmo={plano} pmoId={7} onClose={vi.fn()} />);
        expect(await screen.findByRole('alert')).toHaveTextContent(/seção 9 pode estar incompleta/);
        expect(screen.getByText('Já na tabela')).toBeInTheDocument();
    });

    it('plano ainda só no aparelho não consulta o servidor', () => {
        render(<PmoParaImpressao dadosPmo={plano} pmoId="offline_1" onClose={vi.fn()} />);
        expect(eq).not.toHaveBeenCalled();
        expect(screen.getAllByText('Seção não preenchida.').length).toBe(17);
    });
});
