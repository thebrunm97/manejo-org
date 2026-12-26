import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { usePmoFormLogic } from '../usePmoFormLogic';
import { createPmo, fetchPmoById, updatePmo } from '../../../services/pmoService';
import { fila, limparBanco, porNaFila } from '../../../test/localDbEmMemoria';

vi.mock('../../../utils/db', async () => (await import('../../../test/localDbEmMemoria')).moduloDb);
vi.mock('../../../services/cadernoService', () => ({ cadernoService: {} }));
vi.mock('../../../services/pmoService', () => ({
    createPmo: vi.fn(),
    updatePmo: vi.fn(),
    fetchPmoById: vi.fn(),
    syncCulturasAnuais: vi.fn(),
    syncManejoInsumos: vi.fn()
}));
vi.mock('../../../context/AuthCoreContext', () => ({ useAuthCore: () => ({ user: { id: 'user-a' } }) }));

const online = (onLine: boolean) => vi.stubGlobal('navigator', { onLine });

const abrir = (rota: string) => renderHook(() => usePmoFormLogic(), {
    wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[rota]}>
            <Routes>
                <Route path="/pmo/novo" element={children} />
                <Route path="/pmo/:pmoId/editar" element={children} />
                <Route path="*" element={children} />
            </Routes>
        </MemoryRouter>
    )
});

describe('usePmoFormLogic sem internet', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        limparBanco();
        online(false);
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('salva o plano novo duas vezes seguidas, num item só, sem sair da tela', async () => {
        const { result } = abrir('/pmo/novo');
        await act(async () => { result.current.setNomeIdentificador('Sítio 2026'); });
        await act(async () => { await result.current.saveDraft(); });

        // Antes o botão ficava preso em "salvando" depois do primeiro.
        expect(result.current.isSaving).toBe(false);

        await act(async () => { result.current.setNomeIdentificador('Sítio 2027'); });
        const segundo = await act(async () => result.current.saveDraft());

        expect(segundo).toEqual({ success: true, isOffline: true });
        expect(fila()).toHaveLength(1);
        expect(fila()[0]).toMatchObject({ userId: 'user-a', payload: { nome_identificador: 'Sítio 2027' } });
        // Antes ele ia buscar "offline_..." no servidor, dava erro e voltava ao início.
        expect(fetchPmoById).not.toHaveBeenCalled();
        expect(result.current.nomeIdentificador).toBe('Sítio 2027');
        expect(result.current.error).toBeNull();
    });

    it('reabre o plano com o que foi salvo no aparelho, não com o do servidor', async () => {
        porNaFila({ id: '6', type: 'PMODATA_SAVE', payload: { id: '6', nome_identificador: 'Editado na roça', form_data: {} } });

        const { result } = abrir('/pmo/6/editar');

        await waitFor(() => expect(result.current.nomeIdentificador).toBe('Editado na roça'));
        expect(fetchPmoById).not.toHaveBeenCalled();
    });

    it('salvar com internet tira da fila a versão antiga do plano', async () => {
        online(true);
        porNaFila({ id: '6', type: 'PMODATA_SAVE', payload: { id: '6', nome_identificador: 'v1', form_data: {} } });
        vi.mocked(updatePmo).mockResolvedValue({ success: true, pmoId: '6' });

        const { result } = abrir('/pmo/6/editar');
        await waitFor(() => expect(result.current.nomeIdentificador).toBe('v1'));
        await act(async () => { result.current.setNomeIdentificador('v2'); });
        await act(async () => { await result.current.saveDraft(); });

        expect(updatePmo).toHaveBeenCalledWith('6', expect.objectContaining({ nome_identificador: 'v2' }));
        expect(fila()).toEqual([]);
    });

    it('a internet cai ao criar: a nova tentativa usa a mesma chave', async () => {
        online(true);
        vi.mocked(createPmo)
            .mockResolvedValueOnce({ success: false, error: 'Failed to fetch' })
            .mockResolvedValueOnce({ success: true, pmoId: '77' });
        vi.mocked(updatePmo).mockResolvedValue({ success: true, pmoId: '77' });
        vi.mocked(fetchPmoById).mockResolvedValue({
            success: true,
            data: { id: '77', nome_identificador: 'Sítio', form_data: {}, status: 'RASCUNHO' } as any
        });

        const { result } = abrir('/pmo/novo');
        await act(async () => { result.current.setNomeIdentificador('Sítio'); });
        await act(async () => { await result.current.saveDraft(); });
        expect(fila()).toHaveLength(1);
        expect(result.current.error).toMatch(/guardado neste aparelho/);

        await act(async () => { await result.current.saveDraft(); });

        const chaves = vi.mocked(createPmo).mock.calls.map(([d]) => d.idempotency_key);
        expect(chaves[0]).toMatch(/^offline_/);
        expect(chaves).toEqual([chaves[0], chaves[0]]);
        expect(fila()).toEqual([]);
    });
});
