import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PendenciasOffline } from './PendenciasOffline';
import { fila, limparBanco, porNaFila } from '../test/localDbEmMemoria';

vi.mock('../utils/db', async () => (await import('../test/localDbEmMemoria')).moduloDb);
vi.mock('../services/cadernoService', () => ({ cadernoService: {} }));
vi.mock('../services/pmoService', () => ({ createPmo: vi.fn(), updatePmo: vi.fn() }));
vi.mock('./Common/ResponsiveModal', () => ({
    ResponsiveModal: ({ isOpen, children }: any) => (isOpen ? <div>{children}</div> : null)
}));

const montar = async (onEnviarAgora = vi.fn(async () => {})) => {
    render(<MemoryRouter><PendenciasOffline userId="user-a" onEnviarAgora={onEnviarAgora} /></MemoryRouter>);
    await act(async () => {});
    return onEnviarAgora;
};

describe('PendenciasOffline', () => {
    beforeEach(limparBanco);

    it('não aparece com a fila vazia', async () => {
        await montar();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('mostra o motivo da recusa e volta a tentar quando a pessoa pede', async () => {
        porNaFila({ id: 'r1', type: 'CADERNO_SAVE', status: 'failed', retries: 5, error: 'Propriedade inválida', payload: { id: 'r1', tipo_atividade: 'Plantio', produto: 'Couve' } });
        const enviar = await montar();

        fireEvent.click(screen.getByRole('button', { name: /Não enviado: 1/ }));
        expect(screen.getByText('Plantio: Couve')).toBeInTheDocument();
        expect(screen.getByText(/Propriedade inválida/)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Enviar agora' }));
        await waitFor(() => expect(enviar).toHaveBeenCalled());
        expect(fila()[0]).toMatchObject({ status: 'pending', retries: 0 });
    });

    it('erro interno vira aviso simples, com o texto técnico só no detalhe', async () => {
        porNaFila({ id: 'r1', type: 'PMODATA_SAVE', status: 'failed', retries: 5, error: 'record "v_record" has no field "cultura"', payload: { id: 'r1', nome_identificador: 'Sítio' } });
        await montar();
        fireEvent.click(screen.getByRole('button', { name: /Não enviado: 1/ }));

        expect(screen.getByText(/Houve um erro do nosso lado/)).toBeInTheDocument();
        expect(screen.getByText(/v_record/).closest('details')).not.toHaveAttribute('open');
        // O botão flutuante cobria os botões da janela.
        expect(screen.queryByRole('button', { name: /Não enviado/ })).toBeNull();
    });

    it('só apaga depois de confirmar', async () => {
        porNaFila({ id: 'r1', type: 'PMODATA_SAVE', payload: { id: 'r1', nome_identificador: 'Sítio' } });
        await montar();
        fireEvent.click(screen.getByRole('button', { name: /Esperando envio/ }));

        fireEvent.click(screen.getByRole('button', { name: 'Apagar' }));
        expect(fila()).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: 'Apagar de vez' }));

        await waitFor(() => expect(fila()).toEqual([]));
        await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
    });
});
