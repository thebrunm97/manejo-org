import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useCadernoOfflineLogic } from '../useCadernoOfflineLogic';
import { cadernoService } from '../../../services/cadernoService';
import { localDb } from '../../../utils/db';

// Mock dependencies
vi.mock('../../../services/cadernoService', () => ({
    cadernoService: {
        addRegistro: vi.fn(),
        updateRegistro: vi.fn()
    }
}));

vi.mock('../../../utils/db', () => ({
    localDb: {
        set: vi.fn(),
        getAll: vi.fn(),
        delete: vi.fn(),
        get: vi.fn()
    },
    SYNC_QUEUE_STORE: 'offline-sync-queue'
}));

vi.mock('../../../services/pmoService', () => ({ createPmo: vi.fn(), updatePmo: vi.fn() }));
vi.mock('../../../context/AuthCoreContext', () => ({ useAuthCore: () => ({ user: { id: 'user-a' } }) }));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('useCadernoOfflineLogic', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubGlobal('navigator', { onLine: true });
    });

    it('should save online when browser is online (new record)', async () => {
        vi.mocked(cadernoService.addRegistro).mockResolvedValue({ success: true } as any);

        const { result } = renderHook(() => useCadernoOfflineLogic());

        const payload = { tipo: 'PLANTIO', produto: 'Soja', data_registro: '2026-01-01', pmo_id: 1, tipo_atividade: 'Plantio' } as any;

        const saveResult = await act(async () => {
            return await result.current.saveRecord(payload);
        });

        expect(saveResult.success).toBe(true);
        expect(saveResult.isOffline).toBe(false);
        // O id nasce no aparelho: é o que impede o registro em dobro num reenvio.
        expect(cadernoService.addRegistro).toHaveBeenCalledWith(expect.objectContaining({ id: expect.stringMatching(UUID) }));
    });

    it('should update online when browser is online (existing record)', async () => {
        vi.mocked(cadernoService.updateRegistro).mockResolvedValue({ success: true } as any);

        const { result } = renderHook(() => useCadernoOfflineLogic());

        const payload = { id: 'real-123', tipo: 'PLANTIO', produto: 'Milho', data_registro: '2026-01-01', pmo_id: 1, tipo_atividade: 'Plantio' } as any;

        const saveResult = await act(async () => {
            return await result.current.saveRecord(payload);
        });

        expect(saveResult.success).toBe(true);
        expect(cadernoService.updateRegistro).toHaveBeenCalledWith('real-123', payload);
    });

    it('should save offline when browser is offline', async () => {
        vi.stubGlobal('navigator', { onLine: false });

        const { result } = renderHook(() => useCadernoOfflineLogic());

        const payload = { tipo: 'COLHEITA', produto: 'Cenoura', data_registro: '2026-01-01', pmo_id: 1, tipo_atividade: 'Colheita' } as any;

        const saveResult = await act(async () => {
            return await result.current.saveRecord(payload);
        });

        expect(saveResult.success).toBe(true);
        expect(saveResult.isOffline).toBe(true);
        expect(localDb.set).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'CADERNO_SAVE',
                userId: 'user-a',
                payload: expect.objectContaining({ produto: 'Cenoura' })
            }),
            'offline-sync-queue'
        );
    });

    it('should fallback to offline save when online save fails with network error', async () => {
        vi.mocked(cadernoService.addRegistro).mockRejectedValue(new Error('Failed to fetch'));

        const { result } = renderHook(() => useCadernoOfflineLogic());

        const payload = { tipo: 'MANEJO', produto: 'Tomate', data_registro: '2026-01-01', pmo_id: 1, tipo_atividade: 'Manejo' } as any;

        const saveResult = await act(async () => {
            return await result.current.saveRecord(payload);
        });

        expect(saveResult.success).toBe(true);
        expect(saveResult.isOffline).toBe(true);
        expect(localDb.set).toHaveBeenCalled();
    });

    it('should return error when online save fails with non-network error', async () => {
        vi.mocked(cadernoService.addRegistro).mockRejectedValue(new Error('Validation error: Invalid field'));

        const { result } = renderHook(() => useCadernoOfflineLogic());

        const payload = { tipo: 'PLANTIO', produto: 'Invalid', data_registro: '2026-01-01', pmo_id: 1, tipo_atividade: 'Plantio' } as any;

        const saveResult = await act(async () => {
            return await result.current.saveRecord(payload);
        });

        expect(saveResult.success).toBe(false);
        expect(saveResult.error).toContain('Validation error');
        expect(localDb.set).not.toHaveBeenCalled();
    });

    it('a internet cai no meio: a fila guarda o MESMO id já enviado', async () => {
        vi.mocked(cadernoService.addRegistro).mockRejectedValue(new Error('Load failed'));
        const { result } = renderHook(() => useCadernoOfflineLogic());

        await act(async () => { await result.current.saveRecord({ produto: 'Tomate' } as any); });

        const enviado = vi.mocked(cadernoService.addRegistro).mock.calls[0][0].id;
        const guardado = vi.mocked(localDb.set).mock.calls[0][0];
        expect(guardado.id).toBe(`offline_${enviado}`);
        expect(guardado.payload.id).toBe(guardado.id);
    });

    it('servidor fora do ar (502) também guarda no aparelho', async () => {
        vi.mocked(cadernoService.addRegistro).mockRejectedValue({ message: 'falha ao contatar o banco', status: 502 });
        const { result } = renderHook(() => useCadernoOfflineLogic());

        const r = await act(async () => result.current.saveRecord({ produto: 'Tomate' } as any));

        expect(r).toEqual({ success: true, isOffline: true });
    });

    it('edição salva direto tira da fila a versão antiga do mesmo registro', async () => {
        vi.mocked(localDb.get).mockResolvedValueOnce({ id: 'real-123' } as any);
        const { result } = renderHook(() => useCadernoOfflineLogic());

        await act(async () => { await result.current.saveRecord({ id: 'real-123', produto: 'Milho' } as any); });

        expect(localDb.delete).toHaveBeenCalledWith('real-123', 'offline-sync-queue');
    });
});
