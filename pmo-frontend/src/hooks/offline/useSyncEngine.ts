/**
 * @file useSyncEngine.ts
 * @description Envia ao servidor o que foi salvo sem internet.
 *
 * As regras de cada item (como enviar, como não duplicar, o que é erro de rede)
 * estão em utils/filaOffline.ts; aqui fica só o "quando" e os avisos.
 */

import { useEffect, useState, useCallback, useRef } from 'react';
import { toast } from 'react-toastify';
import { localDb, CADERNO_STORE, SYNC_QUEUE_STORE, type SyncQueueItem } from '../../utils/db';
import {
    avisarFila,
    classificarErro,
    comTrava,
    enviarItem,
    itensDaFila,
    EVENTO_FILA_ENVIADA,
    EVENTO_FILA_MUDOU
} from '../../utils/filaOffline';
import { CODIGO_CONFLITO } from '../../utils/planoPorSecao';

/** Depois de tantas recusas do servidor, o item para e espera a pessoa decidir. */
export const MAX_RECUSAS = 5;
const ESPERA_MAXIMA_MS = 60 * 60 * 1000;
const INTERVALO_MS = 2 * 60 * 1000;

type Resultado = 'enviado' | 'rede' | 'sessao' | 'recusado' | 'desistiu' | 'ignorado';

const emEspera = (item: SyncQueueItem) => {
    if (!item.retries || !item.lastAttempt) return false;
    const espera = Math.min(2 ** item.retries * 1000, ESPERA_MAXIMA_MS);
    return Date.now() - new Date(item.lastAttempt).getTime() < espera;
};

/** Itens gravados por uma versão antiga do app, em outro armazenamento. */
async function migrarArmazenamentoAntigo() {
    const antigos = (await localDb.getAll(CADERNO_STORE)) || [];
    for (const item of antigos) {
        await localDb.set({
            id: item.id,
            type: 'CADERNO_SAVE',
            payload: item,
            timestamp: new Date().toISOString(),
            retries: 0,
            status: 'pending'
        } satisfies SyncQueueItem, SYNC_QUEUE_STORE);
        await localDb.delete(item.id, CADERNO_STORE);
    }
}

async function processarItem(id: string): Promise<Resultado> {
    return comTrava(id, async () => {
        // Relê dentro da trava: outra aba pode ter acabado de enviar.
        const item: SyncQueueItem | undefined = await localDb.get(id, SYNC_QUEUE_STORE);
        if (!item || item.status === 'failed') return 'ignorado';

        try {
            await enviarItem(item);
            await localDb.trocarNaFila(id, item.revisao, null);
            return 'enviado';
        } catch (erro) {
            const tipo = classificarErro(erro);
            // Sessão vencida não é culpa do registro: não conta tentativa.
            if (tipo === 'sessao') return 'sessao';

            console.error('[SyncEngine] Item não enviado:', tipo, (erro as Error)?.message);
            const retries = (item.retries || 0) + 1;
            // Plano mudado dos dois lados: tentar de novo não resolve, a pessoa escolhe.
            const precisaEscolher = (erro as { code?: string })?.code === CODIGO_CONFLITO;
            const desistiu = precisaEscolher || (tipo !== 'rede' && retries >= MAX_RECUSAS);
            const atual: SyncQueueItem = (await localDb.get(id, SYNC_QUEUE_STORE)) ?? item;
            await localDb.trocarNaFila(id, item.revisao, {
                ...atual,
                retries,
                status: desistiu ? 'failed' : 'pending',
                lastAttempt: new Date().toISOString(),
                error: (erro as Error)?.message
            });
            if (desistiu) return 'desistiu';
            return tipo === 'rede' ? 'rede' : 'recusado';
        }
    });
}

export function useSyncEngine(userId?: string) {
    const isSyncingRef = useRef(false);
    const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'error'>('idle');

    /** `forcar` ignora a espera entre tentativas (voltou a internet, ou a pessoa pediu). */
    const syncPendingRecords = useCallback(async (forcar = false) => {
        if (!userId || !navigator.onLine || isSyncingRef.current) return;
        isSyncingRef.current = true;

        let toastId: ReturnType<typeof toast.info> | undefined;
        try {
            await migrarArmazenamentoAntigo();

            const naVez = (await itensDaFila(userId))
                .filter(item => item.status !== 'failed' && (forcar || !emEspera(item)));
            if (naVez.length === 0) {
                setSyncStatus('idle');
                return;
            }

            setSyncStatus('syncing');
            toastId = toast.info('Enviando o que ficou guardado no aparelho...', { autoClose: false });

            let enviados = 0;
            let desistiu = 0;
            let houveFalha = false;
            let sessaoVencida = false;

            for (const { id } of naVez) {
                const resultado = await processarItem(id);
                if (resultado === 'enviado') enviados++;
                if (resultado === 'desistiu') desistiu++;
                if (resultado === 'sessao') sessaoVencida = true;
                if (['rede', 'recusado', 'desistiu', 'sessao'].includes(resultado)) houveFalha = true;
                // Sem rede ou sem sessão, os próximos falhariam igual.
                if (resultado === 'rede' || resultado === 'sessao') break;
            }

            if (enviados > 0) {
                toast.success(enviados === 1 ? '1 registro sincronizado!' : `${enviados} registros sincronizados!`);
                avisarFila(EVENTO_FILA_ENVIADA);
            }
            if (sessaoVencida) {
                toast.error('Sessão expirada. Entre de novo para enviar seus registros.', {
                    toastId: 'auth-error-sync',
                    autoClose: 5000
                });
            }
            // Falha comum não vira aviso: o botão de pendentes já mostra, e a
            // próxima tentativa é sozinha. Só o que parou precisa da pessoa.
            if (desistiu > 0) {
                toast.warn('Um registro não foi aceito pelo servidor. Veja em "Esperando envio".');
            }
            setSyncStatus(houveFalha ? 'error' : 'idle');
            avisarFila(EVENTO_FILA_MUDOU);
        } catch (err) {
            console.error('[SyncEngine] Erro ao ler a fila offline:', err);
            setSyncStatus('error');
        } finally {
            if (toastId !== undefined) toast.dismiss(toastId);
            isSyncingRef.current = false;
        }
    }, [userId]);

    // Pede confirmação ao fechar a aba durante um envio.
    useEffect(() => {
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            if (isSyncingRef.current) {
                e.preventDefault();
                e.returnValue = '';
            }
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, []);

    // Ao abrir, ao voltar a internet, ao voltar para a aba e de 2 em 2 minutos.
    useEffect(() => {
        syncPendingRecords();

        const handleOnline = () => { syncPendingRecords(true); };
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') syncPendingRecords();
        };
        const periodicSync = setInterval(() => { syncPendingRecords(); }, INTERVALO_MS);

        window.addEventListener('online', handleOnline);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.removeEventListener('online', handleOnline);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            clearInterval(periodicSync);
        };
    }, [syncPendingRecords]);

    return {
        isSyncing: syncStatus === 'syncing',
        syncStatus,
        syncPendingRecords
    };
}
