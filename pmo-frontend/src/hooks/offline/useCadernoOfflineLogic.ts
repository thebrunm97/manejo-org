/**
 * @file useCadernoOfflineLogic.ts
 * @description Salva um registro do caderno: direto no servidor quando há
 * internet, na fila do aparelho quando não há (ou quando ela cai no meio).
 */

import { useCallback } from 'react';
import { useAuthCore } from '../../context/AuthCoreContext';
import { cadernoService } from '../../services/cadernoService';
import { CadernoEntry } from '../../types/CadernoTypes';
import type { TipoItemFila } from '../../utils/db';
import {
    classificarErro,
    comTrava,
    criarRegistroUmaVez,
    ehIdLocal,
    enfileirar,
    novoIdLocal,
    tirarVersaoAntigaDaFila,
    uuidDoIdLocal
} from '../../utils/filaOffline';

export interface SaveResult {
    success: boolean;
    error?: string;
    isOffline?: boolean;
}

type RegistroParaSalvar = Omit<CadernoEntry, 'id' | 'created_at'> & {
    id?: string;
    is_pmo_limpeza?: boolean;
    is_pmo_compostagem?: boolean;
};

const tipoNaFila = (payload: RegistroParaSalvar): TipoItemFila => {
    if (payload.is_pmo_limpeza) return 'LIMPEZA_SAVE';
    return payload.is_pmo_compostagem ? 'COMPOSTAGEM_SAVE' : 'CADERNO_SAVE';
};

export function useCadernoOfflineLogic() {
    const { user } = useAuthCore();
    const userId = user?.id;

    const saveRecord = useCallback(async (payload: RegistroParaSalvar): Promise<SaveResult> => {
        // O id é escolhido UMA vez, antes da primeira tentativa. Se a internet
        // cair depois de o servidor gravar e antes de ele responder, a fila
        // manda o mesmo id e o servidor reconhece: não vira registro em dobro.
        const idAntigo = !!payload.id && ehIdLocal(payload.id) && !uuidDoIdLocal(payload.id);
        const id = payload.id && !idAntigo ? payload.id : novoIdLocal();

        const guardarNoAparelho = async (): Promise<SaveResult> => {
            try {
                await enfileirar(tipoNaFila(payload), { ...payload, id }, userId);
                return { success: true, isOffline: true };
            } catch (err) {
                console.error('[CadernoOffline] Falha ao guardar no aparelho:', err);
                return { success: false, error: 'Não foi possível salvar nem online nem offline.' };
            }
        };

        if (!navigator.onLine) return guardarNoAparelho();

        try {
            await comTrava(id, async () => {
                const uuid = uuidDoIdLocal(id);
                if (uuid) {
                    const { id: _id, ...novo } = payload;
                    await criarRegistroUmaVez(uuid, novo);
                } else {
                    await cadernoService.updateRegistro(id, payload);
                }
                await tirarVersaoAntigaDaFila(id);
            });
            return { success: true, isOffline: false };
        } catch (error) {
            if (classificarErro(error) === 'rede') return guardarNoAparelho();

            console.error('[CadernoOffline] O servidor recusou o registro:', error);
            return { success: false, error: (error as Error)?.message || 'Erro ao salvar registro.' };
        }
    }, [userId]);

    return { saveRecord };
}
