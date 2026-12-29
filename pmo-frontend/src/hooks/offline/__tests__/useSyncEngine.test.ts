import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { toast } from 'react-toastify';
import { MAX_RECUSAS, useSyncEngine } from '../useSyncEngine';
import { cadernoService } from '../../../services/cadernoService';
import { createPmo, salvarAlteracoes, updatePmo } from '../../../services/pmoService';
import { motivoLegivel } from '../../../utils/filaOffline';
import { CODIGO_CONFLITO, MSG_CONFLITO } from '../../../utils/planoPorSecao';
import { antigos, fila, limparBanco, porNaFila, porNoAntigo } from '../../../test/localDbEmMemoria';

vi.mock('../../../utils/db', async () => (await import('../../../test/localDbEmMemoria')).moduloDb);
vi.mock('../../../services/cadernoService', () => ({
    cadernoService: { addRegistro: vi.fn(), updateRegistro: vi.fn() }
}));
vi.mock('../../../services/pmoService', () => ({ createPmo: vi.fn(), updatePmo: vi.fn(), salvarAlteracoes: vi.fn() }));
vi.mock('react-toastify', () => ({
    toast: { info: vi.fn(() => 'toast-id'), success: vi.fn(), warn: vi.fn(), dismiss: vi.fn(), error: vi.fn() }
}));

const EU = 'user-a';
const UUID = '11111111-1111-4111-8111-111111111111';
const UUID2 = '22222222-2222-4222-8222-222222222222';
const erro = (message: string, extra = {}) => Object.assign(new Error(message), extra);
const online = (onLine: boolean) => vi.stubGlobal('navigator', { onLine });

const sincronizar = async (userId: string | undefined = EU) => {
    const hook = renderHook(() => useSyncEngine(userId));
    await waitFor(() => expect(hook.result.current.isSyncing).toBe(false));
    await act(async () => { await hook.result.current.syncPendingRecords(true); });
    return hook;
};

describe('useSyncEngine', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(toast.info).mockReturnValue('toast-id');
        vi.spyOn(console, 'error').mockImplementation(() => {});
        limparBanco();
        online(true);
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('não envia nada sem internet nem sem usuário', async () => {
        porNaFila({ id: `offline_${UUID}`, type: 'CADERNO_SAVE', payload: { id: `offline_${UUID}` } });

        online(false);
        await sincronizar();
        online(true);
        renderHook(() => useSyncEngine(undefined));
        await act(async () => {});

        expect(cadernoService.addRegistro).not.toHaveBeenCalled();
        expect(fila()).toHaveLength(1);
    });

    it('registro novo vai com o UUID do próprio id local e sai da fila', async () => {
        porNaFila({ id: `offline_${UUID}`, type: 'CADERNO_SAVE', payload: { id: `offline_${UUID}`, produto: 'Couve', updated_at: 'x' } });

        await sincronizar();

        expect(cadernoService.addRegistro).toHaveBeenCalledTimes(1);
        expect(cadernoService.addRegistro).toHaveBeenCalledWith({ id: UUID, produto: 'Couve' });
        expect(fila()).toEqual([]);
        expect(toast.success).toHaveBeenCalledWith('1 registro sincronizado!');
    });

    it('resposta perdida: o servidor já tem o registro, então atualiza em vez de duplicar', async () => {
        porNaFila({ id: `offline_${UUID}`, type: 'CADERNO_SAVE', payload: { id: `offline_${UUID}`, produto: 'Couve' } });
        vi.mocked(cadernoService.addRegistro).mockRejectedValue(
            erro('duplicate key value violates unique constraint "caderno_campo_pkey"', { code: '23505', status: 409 })
        );

        await sincronizar();

        expect(cadernoService.updateRegistro).toHaveBeenCalledWith(UUID, { produto: 'Couve' });
        expect(fila()).toEqual([]);
    });

    it('item de versão antiga do app, sem UUID, usa o mesmo UUID em toda tentativa', async () => {
        porNaFila({ id: 'offline_1766_abc', type: 'CADERNO_SAVE', payload: { id: 'offline_1766_abc' } });
        vi.mocked(cadernoService.addRegistro)
            .mockRejectedValueOnce(erro('Failed to fetch'))
            .mockResolvedValue({} as any);

        await sincronizar();

        const ids = vi.mocked(cadernoService.addRegistro).mock.calls.map(([r]) => r.id);
        expect(ids).toHaveLength(2);
        expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
        expect(ids[1]).toBe(ids[0]);
    });

    it('edição feita durante o envio não é apagada da fila', async () => {
        porNaFila({ id: 'real-1', type: 'CADERNO_SAVE', revisao: 'r1', payload: { id: 'real-1', produto: 'v1' } });
        vi.mocked(cadernoService.updateRegistro).mockImplementationOnce(async () => {
            porNaFila({ id: 'real-1', type: 'CADERNO_SAVE', revisao: 'r2', payload: { id: 'real-1', produto: 'v2' } });
            return {} as any;
        });

        renderHook(() => useSyncEngine(EU));
        await waitFor(() => expect(cadernoService.updateRegistro).toHaveBeenCalledTimes(1));
        await act(async () => {});

        expect(fila()[0].payload.produto).toBe('v2');
    });

    it('não envia o registro de outra pessoa que usa o mesmo aparelho', async () => {
        porNaFila({ id: `offline_${UUID}`, type: 'CADERNO_SAVE', userId: 'user-b', payload: { id: `offline_${UUID}` } });

        await sincronizar();

        expect(cadernoService.addRegistro).not.toHaveBeenCalled();
        expect(fila()).toHaveLength(1);
    });

    it('recusa do servidor não trava os outros itens e, repetida, para de tentar', async () => {
        porNaFila({ id: `offline_${UUID}`, type: 'CADERNO_SAVE', timestamp: '1', payload: { id: `offline_${UUID}`, produto: 'ruim' } });
        porNaFila({ id: `offline_${UUID2}`, type: 'CADERNO_SAVE', timestamp: '2', payload: { id: `offline_${UUID2}`, produto: 'bom' } });
        vi.mocked(cadernoService.addRegistro).mockImplementation(async (r: any) => {
            if (r.produto === 'ruim') throw erro('Propriedade inválida', { code: 'P0001', status: 400 });
            return r;
        });

        const { result } = await sincronizar();
        expect(fila().map(i => i.payload.produto)).toEqual(['ruim']);

        for (let i = 0; i < MAX_RECUSAS + 2; i++) {
            await act(async () => { await result.current.syncPendingRecords(true); });
        }

        expect(fila()[0]).toMatchObject({ status: 'failed', retries: MAX_RECUSAS, error: 'Propriedade inválida' });
        expect(toast.warn).toHaveBeenCalledTimes(1);
    });

    it('erro de rede nunca desiste e, sem forçar, respeita a espera', async () => {
        porNaFila({ id: 'real-1', type: 'CADERNO_SAVE', payload: { id: 'real-1' } });
        vi.mocked(cadernoService.updateRegistro).mockRejectedValue(erro('Load failed'));

        const { result } = await sincronizar();
        for (let i = 0; i < MAX_RECUSAS + 2; i++) {
            await act(async () => { await result.current.syncPendingRecords(true); });
        }
        expect(fila()[0].status).toBe('pending');

        const antes = vi.mocked(cadernoService.updateRegistro).mock.calls.length;
        await act(async () => { await result.current.syncPendingRecords(); });
        expect(cadernoService.updateRegistro).toHaveBeenCalledTimes(antes);
    });

    it('sessão vencida para tudo e não conta tentativa', async () => {
        porNaFila({ id: 'real-1', type: 'CADERNO_SAVE', timestamp: '1', payload: { id: 'real-1' } });
        porNaFila({ id: 'real-2', type: 'CADERNO_SAVE', timestamp: '2', payload: { id: 'real-2' } });
        vi.mocked(cadernoService.updateRegistro).mockRejectedValue(erro('JWT expired', { status: 401 }));

        renderHook(() => useSyncEngine(EU));
        await waitFor(() => expect(toast.error).toHaveBeenCalled());

        expect(cadernoService.updateRegistro).toHaveBeenCalledTimes(1);
        expect(fila().map(i => i.retries)).toEqual([0, 0]);
    });

    it('plano novo: cria com a chave local e grava o conteúdo mais recente', async () => {
        porNaFila({ id: 'offline_123', type: 'PMODATA_SAVE', payload: { id: 'offline_123', nome_identificador: 'Sítio' } });
        vi.mocked(createPmo).mockResolvedValue({ success: true, pmoId: '77' });
        vi.mocked(updatePmo).mockResolvedValue({ success: true });

        await sincronizar();

        expect(createPmo).toHaveBeenCalledWith({ nome_identificador: 'Sítio', idempotency_key: 'offline_123' });
        expect(updatePmo).toHaveBeenCalledWith('77', { nome_identificador: 'Sítio' });
        expect(fila()).toEqual([]);
    });

    it('plano existente é atualizado', async () => {
        porNaFila({ id: '6', type: 'PMODATA_SAVE', payload: { id: '6', nome_identificador: 'Sítio' } });
        vi.mocked(updatePmo).mockResolvedValue({ success: true });

        await sincronizar();

        expect(updatePmo).toHaveBeenCalledWith('6', { nome_identificador: 'Sítio' });
        expect(createPmo).not.toHaveBeenCalled();
        expect(fila()).toEqual([]);
    });

    it('plano com a versão do servidor guardada: manda só o que mudou, e não o plano inteiro', async () => {
        const base = { secao_16_sac: { x: '1' } };
        porNaFila({ id: '6', type: 'PMODATA_SAVE', payload: { id: '6', nome_identificador: 'Sítio', base } });
        vi.mocked(salvarAlteracoes).mockResolvedValue({ success: true });

        await sincronizar();

        expect(salvarAlteracoes).toHaveBeenCalledWith('6', { nome_identificador: 'Sítio' }, base);
        expect(updatePmo).not.toHaveBeenCalled();
        expect(fila()).toEqual([]);
    });

    it('plano mudado dos dois lados: fica guardado e espera a pessoa, sem insistir', async () => {
        porNaFila({ id: '6', type: 'PMODATA_SAVE', payload: { id: '6', nome_identificador: 'Sítio', base: {} } });
        vi.mocked(salvarAlteracoes).mockResolvedValue({ success: false, error: MSG_CONFLITO, errorCode: CODIGO_CONFLITO, conflito: {} });

        await sincronizar();

        expect(fila()[0]).toMatchObject({ id: '6', status: 'failed', error: MSG_CONFLITO });
        expect(motivoLegivel(MSG_CONFLITO)).toBe(MSG_CONFLITO);
        expect(salvarAlteracoes).toHaveBeenCalledTimes(1);
    });

    it('traz os itens do armazenamento antigo e já envia', async () => {
        porNoAntigo({ id: 'offline_1', produto: 'Alface' });

        await sincronizar();

        expect(antigos()).toEqual([]);
        expect(cadernoService.addRegistro).toHaveBeenCalledWith(expect.objectContaining({ produto: 'Alface' }));
    });

    it('envia quando a internet volta', async () => {
        online(false);
        porNaFila({ id: 'real-1', type: 'CADERNO_SAVE', retries: 3, lastAttempt: new Date().toISOString(), payload: { id: 'real-1' } });
        renderHook(() => useSyncEngine(EU));
        await act(async () => {});

        online(true);
        await act(async () => { window.dispatchEvent(new Event('online')); });

        await waitFor(() => expect(fila()).toEqual([]));
    });
});
